"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useSetAtom } from "jotai";
import { useSignMessage } from "wagmi";
import { toast } from "sonner";
import { Btn, Panel } from "@/features/app/components/ui";
import { chainById } from "@/features/app/lib/chains";
import { isRequestable } from "@/features/app/lib/risk";
import { fromBaseUnits, toBaseUnits, uid } from "@/features/app/lib/format";
import { linkMessage, sanitizeMemo, type LinkPayload } from "@/features/app/lib/links";
import type { Address, TokenAsset, TransferLine } from "@/features/app/lib/types";
import { screenAtom } from "@/features/app/state/atoms";
import dynamic from "next/dynamic";

const ShareSheet = dynamic(() => import("@/features/app/components/share-sheet").then((m) => m.ShareSheet), { ssr: false }); // v3.63: only when opened
import { parseCastShare, pickTipAsset, tipLine } from "@/features/app/lib/cast-share";

type Opt = { key: string; chainId: number; token: Address | null; sym: string; dec: number };
const BASE_USDC: Opt = { key: "8453:0x833589fcd6edb6e08f4c7c32d4f71b54bda02913", chainId: 8453, token: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", sym: "USDC", dec: 6 };

/** Pure: builds the unsigned payload (exported for tests). */
export function buildLinkPayload(i: { kind: "request" | "split"; to: Address; opt: Opt; amount: string; people: number; memo: string; days: number; now?: number }): LinkPayload | string {
  const total = toBaseUnits(i.amount, i.opt.dec);
  if (!total || total <= BigInt(0)) return "Enter an amount";
  const n = i.kind === "split" ? Math.floor(i.people) : null;
  if (n !== null && (n < 2 || n > 50)) return "Split between 2–50 people";
  const each = n ? total / BigInt(n) : total;
  if (each <= BigInt(0)) return "Amount too small to split";
  const iat = Math.floor((i.now ?? Date.now()) / 1000);
  return { v: 1, k: i.kind, to: i.to, chainId: i.opt.chainId, token: i.opt.token, sym: i.opt.sym, dec: i.opt.dec, amt: each.toString(), n, memo: sanitizeMemo(i.memo), iat, exp: iat + Math.min(30, Math.max(1, i.days)) * 86400 };
}

export function RequestComposer({ account, assets, isDemo }: { account: Address; assets: TokenAsset[]; isDemo: boolean }) {
  const opts = useMemo(() => {
    const m = new Map<string, Opt>([[BASE_USDC.key, BASE_USDC]]);
    for (const a of assets) {
      const key = `${a.chainId}:${(a.contractAddress ?? "native").toLowerCase()}`;
      // Only priced, risk-free coins: never ask to be paid in spam, impostor or look-alike tokens.
      if (!isRequestable(a)) continue;
      if (!m.has(key) && /^[A-Za-z0-9.$_-]{1,16}$/.test(a.symbol)) m.set(key, { key, chainId: a.chainId, token: a.contractAddress, sym: a.symbol, dec: a.decimals });
    }
    return [...m.values()];
  }, [assets]);
  const [kind, setKind] = useState<"request" | "split">("request");
  const [optKey, setOptKey] = useState(BASE_USDC.key);
  const [amount, setAmount] = useState("");
  const [people, setPeople] = useState(2);
  const [memo, setMemo] = useState("");
  const [busy, setBusy] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  const { signMessageAsync } = useSignMessage();
  const [sharing, setSharing] = useState(false);
  const opt = opts.find((o) => o.key === optKey) ?? BASE_USDC;
  const draft = buildLinkPayload({ kind, to: account, opt, amount, people, memo, days: 7 });
  const memoChanged = memo.trim() !== "" && sanitizeMemo(memo) !== memo.trim();

  const create = async () => {
    if (typeof draft === "string") return;
    setBusy(true);
    try {
      const signature = await signMessageAsync({ message: linkMessage(draft) });
      const r = await fetch("/api/links", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ payload: draft, signature }) });
      const b = (await r.json().catch(() => ({}))) as { url?: string; error?: string };
      if (!r.ok || !b.url) throw new Error(b.error ?? "Couldn't create link");
      setUrl(b.url);
    } catch (e) {
      toast.error(e instanceof Error ? e.message.split("\n")[0] : "Couldn't create link");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel title={<span>Ask to be paid</span>}>
      <div className="space-y-3 p-4 text-sm">
        <p className="text-[11px] text-[var(--si-muted)]">Make a link anyone can open to pay you. They review and approve the payment in their own wallet — you never touch their money.</p>
        <div role="radiogroup" aria-label="Link type" className="grid grid-cols-2 gap-2">
          {(["request", "split"] as const).map((k) => (
            <button key={k} role="radio" aria-checked={kind === k} onClick={() => { setKind(k); setUrl(null); }} className={`si-input p-2 ${kind === k ? "border-[var(--si-accent)] text-[var(--si-accent)]" : ""}`}>
              {k === "request" ? "Request an amount" : "Split a bill"}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-[1fr_auto] gap-2">
          <label className="block"><span className="si-label mb-1 block">{kind === "split" ? "Total bill" : "Amount"}</span>
            <input inputMode="decimal" value={amount} onChange={(e) => { setAmount(e.target.value.replace(/[^0-9.]/g, "")); setUrl(null); }} placeholder={kind === "split" ? "Total, e.g. 90" : "Amount, e.g. 25"} className="si-input si-num w-full p-2" />
          </label>
          <label className="block"><span className="si-label mb-1 block">Paid in</span>
            <select value={optKey} onChange={(e) => { setOptKey(e.target.value); setUrl(null); }} className="si-input w-full p-2">
              {opts.map((o) => <option key={o.key} value={o.key}>{o.sym} · {chainById(o.chainId)?.name ?? o.chainId}</option>)}
            </select>
          </label>
        </div>
        {kind === "split" && (
          <label className="flex items-center justify-between gap-2"><span className="text-[var(--si-muted)]">People (including you)</span>
            <input type="number" min={2} max={50} value={people} onChange={(e) => { setPeople(Number(e.target.value)); setUrl(null); }} className="si-input si-num w-20 p-2 text-right" />
          </label>
        )}
        <label className="block"><span className="si-label mb-1 block">Note</span>
          <input value={memo} maxLength={80} onChange={(e) => { setMemo(e.target.value); setUrl(null); }} placeholder="What's it for? (optional)" className="si-input w-full p-2" />
        </label>
        {memoChanged && <p className="text-[11px] text-[var(--si-amber)]">Links and hidden characters are removed from notes.</p>}
        {typeof draft === "string" && amount !== "" && <p className="text-[11px] text-[var(--si-amber)]" role="alert">{draft}</p>}
        {typeof draft !== "string" && (
          <p className="text-[11px] text-[var(--si-muted)]">
            Each payer sends <b className="si-num text-[var(--si-text)]">{fromBaseUnits(BigInt(draft.amt), draft.dec)} {draft.sym}</b> to your wallet · expires in 7 days.
            {draft.n && " Send the same link to everyone."} Payers need {draft.sym} on {chainById(draft.chainId)?.name ?? "that network"}.
          </p>
        )}
        {url ? (
          <div className="space-y-2">
            <p className="text-[11px] font-bold text-[var(--si-ok)]">Link ready. Share it — you&apos;ll see the money in your wallet once someone pays.</p>
            <input readOnly value={url} aria-label="Payment link" onFocus={(e) => e.currentTarget.select()} className="si-input si-num w-full p-2 text-[11px]" />
            <div className="grid grid-cols-2 gap-2">
              <Btn variant="outline" onClick={() => navigator.clipboard.writeText(url).then(() => toast.success("Link copied — paste it in any chat"), () => toast.error("Copy failed"))}>Copy</Btn>
              <Btn variant="outline" onClick={() => setSharing(true)}>Share</Btn>
            </div>
              {sharing && url && <ShareSheet target={{ kind: "link", title: kind === "split" ? "Split request" : "Payment request", text: kind === "split" ? "Splitting this one. Your share is ready — tap to review and pay with Full Send." : "Sent you a payment request. Tap to review the details before you pay — Full Send.", url }} onClose={() => setSharing(false)} />}
            <Btn variant="ghost" size="sm" className="w-full" onClick={() => { setUrl(null); setAmount(""); setMemo(""); }}>Make another link</Btn>
          </div>
        ) : (
          <Btn className="w-full" disabled={isDemo || busy || typeof draft === "string"} loading={busy} onClick={create}>
            {isDemo ? "Connect a wallet to create links" : typeof draft === "string" ? draft : "Create link (free, 1 wallet tap)"}
          </Btn>
        )}
        <p className="text-[10px] text-[var(--si-muted)]">The wallet tap only proves the link pays you. It doesn&apos;t move any money and has no fee. Links expire after 7 days.</p>
      </div>
    </Panel>
  );
}

/** Opens ?pay=<token> links: verifies server-side, then prefills (never sends) a reviewed transfer. */
export function usePayLink(account: Address | undefined, assets: TokenAsset[], ready: boolean) {
  const setScreen = useSetAtom(screenAtom);
  const done = useRef(false);
  useEffect(() => {
    if (done.current || !account || !ready || typeof window === "undefined") return;
    const t = new URLSearchParams(window.location.search).get("pay");
    if (!t) return;
    done.current = true;
    const clean = () => { const u = new URL(window.location.href); u.searchParams.delete("pay"); window.history.replaceState(null, "", u.toString()); };
    fetch(`/api/links/verify?t=${encodeURIComponent(t)}`)
      .then(async (r) => {
        const b = (await r.json().catch(() => ({}))) as { payload?: LinkPayload; error?: string };
        if (!r.ok || !b.payload) throw new Error(b.error ?? "Invalid payment link");
        const line = payLinkLine(b.payload, account, assets);
        if (typeof line === "string") throw new Error(line);
        const p = b.payload;
        setScreen({ name: "send", prefill: [line], note: `${p.k === "split" ? `Split (your share, 1 of ${p.n})` : "Payment request"} signed by ${p.to.slice(0, 6)}…${p.to.slice(-4)}${p.memo ? ` — "${p.memo}"` : ""}. Check the recipient before you confirm.` });
      })
      .catch((e: unknown) => toast.error(e instanceof Error ? e.message : "Invalid payment link"))
      .finally(clean);
  }, [account, assets, ready, setScreen]);
}

/** ?tip=<fid>&cast=<hash> (from /share): prefill a Send to the cast author's primary verified wallet. Never sends. */
export function useCastTip(account: Address | undefined, assets: TokenAsset[], ready: boolean) {
  const setScreen = useSetAtom(screenAtom);
  const done = useRef(false);
  useEffect(() => {
    if (done.current || !account || !ready || typeof window === "undefined") return;
    const sp = new URLSearchParams(window.location.search);
    if (!sp.get("tip")) return;
    done.current = true;
    const clean = () => { const u = new URL(window.location.href); u.searchParams.delete("tip"); u.searchParams.delete("cast"); window.history.replaceState(null, "", u.toString()); };
    const p = parseCastShare(sp);
    if (!p) { clean(); return; }
    fetch(`/api/fc/addresses?fid=${p.castFid}`)
      .then(async (r) => {
        const b = (await r.json().catch(() => ({}))) as { evm?: Address[] };
        const to = b.evm?.[0];
        if (!to) throw new Error("That cast's author has no verified wallet yet");
        if (to.toLowerCase() === account.toLowerCase()) throw new Error("That's your own cast");
        const asset = pickTipAsset(assets);
        if (!asset) throw new Error("Add funds first, then tip from the shared cast");
        setScreen({ name: "send", prefill: [tipLine(p.castFid, to, asset, `tip:${uid()}`)], note: `Tip for a shared cast by FID ${p.castFid}. Set an amount, check the recipient, then confirm.` });
      })
      .catch((e: unknown) => toast.error(e instanceof Error ? e.message : "Couldn't open that cast"))
      .finally(clean);
  }, [account, assets, ready, setScreen]);
}

export function payLinkLine(p: LinkPayload, account: Address, assets: TokenAsset[]): TransferLine | string {
  if (p.to.toLowerCase() === account.toLowerCase()) return "That's your own request — share it with the people who owe you.";
  const a = assets.find((x) => x.chainId === p.chainId && (p.token ? x.contractAddress?.toLowerCase() === p.token.toLowerCase() : x.isNative));
  if (!a) return `You don't hold ${p.sym} on ${chainById(p.chainId)?.name ?? "that chain"} — swap or bridge first.`;
  const to = p.to as Address;
  return { id: `pay:${uid()}`, asset: a, amount: fromBaseUnits(BigInt(p.amt), p.dec), recipient: { input: to, address: to, label: `${to.slice(0, 6)}…${to.slice(-4)}`, source: "address" } };
}
