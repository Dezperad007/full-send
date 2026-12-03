"use client";

import { explainTxError } from "@/features/app/lib/tx-errors";
import { interpretBridgeStatus, type StatusReply } from "@/features/app/lib/bridge-status";
import { useCallback, useEffect, useRef, useState } from "react";
import { useConfig } from "wagmi";
import { useAtomValue, useSetAtom } from "jotai";
import { executeBatches, planSignatures, type SignaturePlan, type UiMode } from "@/features/app/lib/executor";
import type { ChainBatch } from "@/features/app/lib/calls";
import { chainById } from "@/features/app/lib/chains";
import { historyAtom, smartWalletAtom } from "@/features/app/state/atoms";
import { uid } from "@/features/app/lib/format";
import type { Address, ExecLine, HistoryEntry } from "@/features/app/lib/types";
import { trackFromLine } from "@/features/app/lib/track-submitted";
import type { AppWagmiConfig } from "@/features/app/lib/wagmi-config";

export type RunPhase = "review" | "running" | "done";

/** Signature plan for the review screen (queries wallet_getCapabilities per chain). */
export function useSignaturePlan(batches: ChainBatch[] | null, isDemo: boolean) {
  const config = useConfig() as AppWagmiConfig;
  const smart = useAtomValue(smartWalletAtom);
  const [plan, setPlan] = useState<SignaturePlan | null>(null);
  const key = batches?.map((b) => `${b.chainId}:${b.calls.length}`).join("|") ?? "";

  useEffect(() => {
    if (!batches?.length) return;
    let live = true;
    if (isDemo) {
      // Demo simulates a smart wallet: one signature per chain
      Promise.resolve().then(() => {
        if (live)
          setPlan({
            total: batches.length,
            perChain: batches.map((b) => ({ chainId: b.chainId, calls: b.calls.length, signatures: 1, atomic: true, mode: "smart" as const, gasless: false })),
          });
      });
    } else {
      planSignatures(config, batches, smart).then((p) => live && setPlan(p));
    }
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- key captures batch shape
  }, [key, isDemo, config, smart]);

  return batches?.length ? plan : null;
}

export function useRunBatch(opts: { mode: "send" | "swap"; account: Address | undefined; isDemo: boolean }) {
  const config = useConfig() as AppWagmiConfig;
  const smart = useAtomValue(smartWalletAtom);
  const setHistory = useSetAtom(historyAtom);
  const [phase, setPhase] = useState<RunPhase>("review");
  const [lines, setLines] = useState<ExecLine[]>([]);
  const [modes, setModes] = useState<Record<number, UiMode>>({});
  const [ok, setOk] = useState(false);
  const [confirmations, setConfirmations] = useState<number | null>(null);
  const linesRef = useRef<ExecLine[]>([]);

  const run = useCallback(
    async (batches: ChainBatch[], summary: string) => {
      const initial: ExecLine[] = batches.flatMap((b) =>
        b.calls.map((c) => ({
          id: c.id,
          label: c.label,
          chain: chainById(b.chainId)?.key ?? "base",
          status: "queued" as const,
          to: c.recipient,
          valueUsd: c.valueUsd,
          bridge: c.bridge,
          kind: c.kind,
          trade: c.trade,
        })),
      );
      linesRef.current = initial;
      setLines(initial);
      setPhase("running");
      const update = (id: string, patch: Partial<ExecLine>) => {
        linesRef.current = linesRef.current.map((l) => (l.id === id ? { ...l, ...patch } : l));
        setLines(linesRef.current);
        const line = linesRef.current.find((l) => l.id === id);
        if (line?.hash && !opts.isDemo) trackFromLine(opts.account, line, opts.mode);
      };

      let result: { batched: boolean; ok: boolean; confirmations?: number; note?: string } = { batched: false, ok: false };
      if (opts.isDemo) {
        // Simulated run — nothing is signed or broadcast in demo mode.
        for (const b of batches) {
          setModes((m) => ({ ...m, [b.chainId]: "atomic" }));
          b.calls.forEach((c) => update(c.id, { status: "signing" }));
          await new Promise((r) => setTimeout(r, 700));
          b.calls.forEach((c) => update(c.id, { status: "pending" }));
          await new Promise((r) => setTimeout(r, 900));
          b.calls.forEach((c) => update(c.id, { status: "success" }));
        }
        result = { batched: true, ok: true, confirmations: batches.length };
      } else {
        result = await executeBatches(config, batches, {
          haltOnError: opts.mode === "swap",
          onMode: (chainId, mode) => setModes((m) => ({ ...m, [chainId]: mode })),
          onUpdate: (u) => update(u.callId, { status: u.status, hash: u.hash, error: u.error, errorHint: u.error ? explainTxError(u.error).fix : undefined }),
        }, smart);
      }

      {
        const final = linesRef.current;
        const entry: HistoryEntry = {
          id: uid(),
          timestamp: Date.now(),
          mode: opts.mode,
          account: opts.account ?? "0x0000000000000000000000000000000000000000",
          lines: final,
          totalUsd: final.filter((l) => l.status === "success").reduce((s, l) => s + l.valueUsd, 0),
          summary,
          batched: result.batched,
          confirmations: result.confirmations,
          demo: opts.isDemo || undefined,
        };
        setHistory((h) => [entry, ...h].slice(0, 500));
      }
      if (result.note) console.warn("[full-send] batching fell back:", result.note);
      setConfirmations(result.confirmations ?? null);
      setOk(result.ok);
      setPhase("done");

      // Track cross-chain legs until the destination side lands
      if (!opts.isDemo) {
        const toTrack = linesRef.current.filter((l) => l.bridge && l.hash && l.status === "success");
        toTrack.forEach((l) => update(l.id, { bridgeStatus: "PENDING" }));
        const deadline = Date.now() + 30 * 60_000;
        const pending = new Set(toTrack.map((l) => l.id));
        while (pending.size && Date.now() < deadline) {
          await new Promise((r) => setTimeout(r, 8_000));
          await Promise.all(
            [...pending].map(async (id) => {
              const l = linesRef.current.find((x) => x.id === id);
              if (!l?.bridge || !l.hash) return pending.delete(id);
              const p = new URLSearchParams({ txHash: l.hash, fromChain: String(l.bridge.fromChainId), toChain: String(l.bridge.toChainId) });
              if (l.bridge.bridge) p.set("bridge", l.bridge.bridge);
              const r = (await fetch(`/api/swap/status?${p}`).then((x) => x.json()).catch(() => null)) as StatusReply;
              const fin = interpretBridgeStatus(r, l.bridge.toChainId);
              if (fin) {
                update(id, { bridgeStatus: fin.status, receivingTx: fin.receivingTx });
                pending.delete(id);
              }
            }),
          );
        }
        // Gave up watching: don't leave the receipt saying "bridging…" forever.
        pending.forEach((id) => update(id, { bridgeStatus: "UNKNOWN" }));
        if (toTrack.length) {
          setHistory((h) => h.map((e, i) => (i === 0 ? { ...e, lines: linesRef.current } : e)));
        }
      }
    },
    [config, opts.account, opts.isDemo, opts.mode, setHistory, smart],
  );

  const reset = useCallback(() => {
    setPhase("review");
    setLines([]);
    setModes({});
    setOk(false);
    setConfirmations(null);
  }, []);

  return { phase, lines, modes, ok, confirmations, run, reset };
}
