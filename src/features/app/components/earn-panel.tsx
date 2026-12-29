"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { PiggyBank, Share2 } from "lucide-react";
import { erc20Abi, erc4626Abi, formatUnits, parseEventLogs, parseUnits, type TransactionReceipt } from "viem";
import { useAccount, useConfig, usePublicClient, useReadContracts } from "wagmi";
import { useConfirm } from "@/features/app/components/confirm-dialog";
import { Btn, Notice, Panel } from "@/features/app/components/ui";
import { ShareSheet } from "@/features/app/components/share-sheet";
import { explainLine } from "@/features/app/lib/tx-errors";
import { historyAtom, smartWalletAtom } from "@/features/app/state/atoms";
import { applyFlow, costBasis, earnLogsUrl, earnedView, parseEarnLogs, scanEarnFlows, type Basis, type Flow } from "@/features/app/lib/earn";
import {
  YIELD_OPTIONS,
  buildEarnCalls,
  earnSignatureCopy,
  fmtEarnAmount,
  fmtTvlUsd,
  optionByAddress,
  startBlockFor,
  type YieldOptionView,
} from "@/features/app/lib/earn-options";
import { chooseRoute, executeBatches, getChainCaps } from "@/features/app/lib/executor";
import type { ChainBatch } from "@/features/app/lib/calls";
import type { AppWagmiConfig } from "@/features/app/lib/wagmi-config";
import { trackSubmitted } from "@/features/app/lib/track-submitted";

/* v3.26: the old "si-earn:" ledger summed raw deposits/withdrawals per device and is ignored (it caused phantom Earned).
 * Primary source is the onchain Deposit/Withdraw history; this per-device cost-basis ledger (built from each tx receipt's
 * own events) only fills the gap while the explorer is still indexing a fresh tx. */
const ledgerKey = (a: string, v: string) => `si-earn2:${v.toLowerCase()}:${a.toLowerCase()}`;
const readLedger = (k: string): Basis | null => {
  try { const j = JSON.parse(localStorage.getItem(k) ?? "") as { p: string; s: string }; return { principal: BigInt(j.p), shares: BigInt(j.s) }; } catch { return null; }
};
const writeLedger = (k: string, b: Basis) => { try { localStorage.setItem(k, JSON.stringify({ p: b.principal.toString(), s: b.shares.toString() })); } catch { /* storage full/blocked */ } };
const toFlows = (rows: Array<Record<string, unknown>>): Flow[] => rows.map((r) => ({ kind: r.kind === "withdraw" ? "withdraw" : "deposit", assets: BigInt(String(r.assets)), shares: BigInt(String(r.shares)), block: Number(r.block), index: Number(r.index) }));

/** Onchain history for this wallet + vault: our API first (public RPC logs), then the same RPC scan straight from the browser. */
async function loadHistory(vault: string, owner: string): Promise<Basis | null> {
  try {
    const r = await fetch(`/api/earn/history?address=${owner}&vault=${vault}`, { cache: "no-store" });
    if (r.ok) { const j = (await r.json()) as { flows?: Array<Record<string, unknown>> }; if (Array.isArray(j.flows)) return costBasis(toFlows(j.flows)); }
  } catch { /* fall through */ }
  try {
    const from = startBlockFor(vault);
    const s = await scanEarnFlows({ vault, owner, fromBlock: from, parallel: 10, budgetMs: 25_000 });
    if (s) return costBasis(s.flows);
    const get = async (kind: Flow["kind"]) => { const r = await fetch(earnLogsUrl(vault, owner, kind, from), { cache: "no-store" }); return r.ok ? parseEarnLogs(await r.json(), kind, owner) : null; };
    const [d, w] = await Promise.all([get("deposit"), get("withdraw")]);
    return d && w ? costBasis([...d, ...w]) : null;
  } catch { return null; }
}

function fallbackFromVault(j: { enabled?: boolean; name?: string; address?: string; chainId?: number; apyPct?: number | null; tvlUsd?: number | null; asset?: { address?: string; symbol?: string; decimals?: number }; provider?: string }): YieldOptionView[] | null {
  if (!j?.enabled || !j.address) return null;
  const def = optionByAddress(j.address) ?? YIELD_OPTIONS[0];
  if (!def) return null;
  return [{ ...def, name: j.name || def.name, apyPct: j.apyPct ?? null, tvlUsd: j.tvlUsd ?? null }];
}

/** Fetches the curated Earn options; renders nothing when the catalog can't be loaded. */
export function EarnPanel() {
  const [opts, setOpts] = useState<YieldOptionView[] | null>(null);
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const r = await fetch("/api/earn/options");
        if (r.ok) {
          const j = (await r.json()) as { options?: YieldOptionView[] };
          if (live && Array.isArray(j.options) && j.options.length) { setOpts(j.options); return; }
        }
      } catch { /* fall through to the original single-vault route so Earn stays available */ }
      try {
        const r = await fetch("/api/earn/vault");
        const j = r.ok ? await r.json() : null;
        if (live) setOpts(fallbackFromVault(j) ?? []);
      } catch { if (live) setOpts([]); }
    })();
    return () => { live = false; };
  }, []);
  if (!opts || opts.length === 0) return null;
  return <EarnBody options={opts} />;
}

function earnedHint(view: { kind: string }, kind: YieldOptionView["kind"]): string {
  if (kind === "aave-v3-supply") return "Aave yield is already in your balance, so earned can’t be withdrawn on its own. Use All, or type an amount.";
  if (view.kind === "zero") return "Nothing earned to withdraw yet.";
  if (view.kind === "unknown") return "Earned isn’t available until this vault’s deposit history can be verified.";
  return "Nothing earned to withdraw yet.";
}

function EarnBody({ options }: { options: YieldOptionView[] }) {
  const { address } = useAccount();
  const config = useConfig() as AppWagmiConfig;
  const smart = useAtomValue(smartWalletAtom);
  const confirm = useConfirm();
  const setHistory = useSetAtom(historyAtom);
  const [selId, setSelId] = useState(options[0]!.id);
  const v = options.find((o) => o.id === selId) ?? options[0]!;
  const pc = usePublicClient({ chainId: v.chainId });
  const [mode, setMode] = useState<"deposit" | "withdraw" | null>(null);
  const [amt, setAmt] = useState("");
  const [wd, setWd] = useState<"all" | "earned" | "amount" | "wallet">("amount");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "ok" | "error" | "info"; text: string } | null>(null);
  const [sharing, setSharing] = useState(false);
  const [lastEarn, setLastEarn] = useState<string | null>(null);
  const [ack, setAck] = useState<Record<string, boolean>>({});
  const amtRef = useRef<HTMLInputElement>(null);
  const me = address ?? "0x0000000000000000000000000000000000000000";
  const spender = (v.kind === "aave-v3-supply" ? v.pool : v.address) as `0x${string}`;

  const posReads = useReadContracts({
    allowFailure: true,
    query: { enabled: !!address, refetchInterval: 30_000 },
    contracts: options.map((o) => ({ chainId: o.chainId, address: o.address, abi: erc20Abi, functionName: "balanceOf" as const, args: [me] })),
  });
  const sharesById = useMemo(() => {
    const m: Record<string, bigint> = {};
    options.forEach((o, i) => { m[o.id] = (posReads.data?.[i]?.result as bigint | undefined) ?? BigInt(0); });
    return m;
  }, [options, posReads.data]);
  const convertContracts = options
    .map((o, i) => ({ o, shares: (posReads.data?.[i]?.result as bigint | undefined) ?? BigInt(0) }))
    .filter(({ o, shares }) => o.kind === "erc4626" && shares > BigInt(0))
    .map(({ o, shares }) => ({ chainId: o.chainId, address: o.address, abi: erc4626Abi, functionName: "convertToAssets" as const, args: [shares] }));
  const conv = useReadContracts({
    allowFailure: true,
    query: { enabled: convertContracts.length > 0 },
    contracts: convertContracts,
  });
  const assetsById = useMemo(() => {
    const m: Record<string, bigint> = {};
    let k = 0;
    options.forEach((o, i) => {
      const shares = (posReads.data?.[i]?.result as bigint | undefined) ?? BigInt(0);
      if (o.kind === "aave-v3-supply") m[o.id] = shares;
      else if (shares > BigInt(0)) m[o.id] = (conv.data?.[k++]?.result as bigint | undefined) ?? BigInt(0);
      else m[o.id] = BigInt(0);
    });
    return m;
  }, [options, posReads.data, conv.data]);

  const walletReads = useReadContracts({
    allowFailure: true,
    query: { enabled: !!address, refetchInterval: 30_000 },
    contracts: [
      { chainId: v.chainId, address: v.asset.address, abi: erc20Abi, functionName: "balanceOf", args: [me] },
      { chainId: v.chainId, address: v.asset.address, abi: erc20Abi, functionName: "allowance", args: [me, spender] },
    ],
  });
  const walletKnown = walletReads.data?.[0]?.status === "success";
  const wallet = walletKnown ? ((walletReads.data?.[0]?.result as bigint | undefined) ?? BigInt(0)) : BigInt(0);
  const allowance = (walletReads.data?.[1]?.result as bigint | undefined) ?? BigInt(0);
  const shares = sharesById[v.id] ?? BigInt(0);
  const inVault = assetsById[v.id] ?? BigInt(0);

  const key = ledgerKey(me, v.address);
  const [local, setLocal] = useState<Basis | null>(null);
  const [chain, setChain] = useState<Basis | null>(null);
  useEffect(() => { if (address) setLocal(readLedger(key)); }, [address, key]);
  const refreshHistory = useCallback(async () => {
    if (address && v.kind === "erc4626") setChain(await loadHistory(v.address, address));
    else setChain(null);
  }, [address, v.address, v.kind]);
  useEffect(() => {
    setChain(null);
    void refreshHistory();
    const id = setInterval(() => { if (document.visibilityState === "visible") void refreshHistory(); }, 90_000);
    return () => clearInterval(id);
  }, [refreshHistory]);
  const fmt = (x: bigint, decimals = v.asset.decimals) => Number(formatUnits(x, decimals)).toLocaleString(undefined, { maximumFractionDigits: 4 });
  const basis = chain && chain.shares === shares ? chain : local && local.shares === shares ? local : chain;
  const selIdx = options.findIndex((o) => o.id === v.id);
  const sharesKnown = posReads.data?.[selIdx]?.status === "success";
  const convIdx = options.slice(0, Math.max(selIdx, 0)).filter((o, i) => o.kind === "erc4626" && ((posReads.data?.[i]?.result as bigint | undefined) ?? BigInt(0)) > BigInt(0)).length;
  const convStatus = v.kind === "erc4626" && shares > BigInt(0) ? conv.data?.[convIdx]?.status : "success";
  const view = v.kind !== "erc4626"
    ? { kind: "in-balance" as const }
    : !sharesKnown || (shares > BigInt(0) && convStatus !== "success")
      ? { kind: "unknown" as const }
      : earnedView(shares, inVault, basis);

  function record(rc: TransactionReceipt) {
    if (v.kind !== "erc4626") return;
    const evs = parseEventLogs({ abi: erc4626Abi, logs: rc.logs.filter((l) => l.address.toLowerCase() === v.address.toLowerCase()) });
    let b = readLedger(key) ?? { principal: BigInt(0), shares: BigInt(0) };
    for (const e of evs) {
      if (e.eventName === "Deposit" && e.args.receiver.toLowerCase() === me.toLowerCase()) b = applyFlow(b, { kind: "deposit", assets: e.args.assets, shares: e.args.shares });
      if (e.eventName === "Withdraw" && e.args.owner.toLowerCase() === me.toLowerCase()) b = applyFlow(b, { kind: "withdraw", assets: e.args.assets, shares: e.args.shares });
    }
    writeLedger(key, b); setLocal(b);
  }

  async function go() {
    const act = mode ?? "deposit";
    if (!address) return;
    setMsg(null);
    const earnedAmt = view.kind === "ok" ? view.earned : BigInt(0);
    const all = act === "withdraw" && wd === "all";
    let x: bigint;
    if (all) {
      x = inVault;
    } else if (act === "withdraw" && wd === "earned") {
      if (view.kind !== "ok" || earnedAmt <= BigInt(0)) return setMsg({ tone: "error", text: earnedHint(view, v.kind) });
      x = earnedAmt;
    } else if (act === "deposit" && wd === "wallet") {
      x = wallet;
    } else {
      try { x = parseUnits(amt || "0", v.asset.decimals); } catch { return setMsg({ tone: "error", text: "Enter a valid amount." }); }
    }
    const built = buildEarnCalls({ option: v, mode: act, amount: x, owner: address, allowance, shares, inVault, all });
    if (!built.ok) return setMsg({ tone: "error", text: built.error });
    const batch: ChainBatch = { chain: "base", chainId: v.chainId, calls: built.calls };
    const caps = await getChainCaps(config, v.chainId);
    const route = chooseRoute({ smart: !!smart, caps, calls: built.calls, multicall: false });
    const needsApprove = built.calls.some((c) => c.kind === "approve");
    const shown = fmtEarnAmount(x, v.asset.decimals);
    const title = act === "deposit"
      ? `Deposit ${shown} ${v.asset.symbol}?`
      : all
        ? `Withdraw all ${shown} ${v.asset.symbol}?`
        : wd === "earned"
          ? `Withdraw earned ${shown} ${v.asset.symbol}?`
          : `Withdraw ${shown} ${v.asset.symbol}?`;
    const extra = act === "withdraw" && all
      ? " This takes out the whole position, so nothing is left behind as dust."
      : act === "withdraw" && wd === "earned"
        ? " This takes out only the earned yield, leaving your original deposit in the vault."
        : "";
    const ok = await confirm({
      title,
      body: `${v.protocol} · ${v.name}. ${earnSignatureCopy(route.signatures, act, needsApprove)}${extra} Network fees may apply. Yield is not guaranteed and you could lose funds.`,
      confirm: "Review in wallet",
    });
    if (!ok) return;
    setBusy(true);
    const hashes: `0x${string}`[] = [];
    let lastErr = "";
    try {
      const result = await executeBatches(config, [batch], {
        haltOnError: true,
        onUpdate: (u) => {
          if (u.hash) hashes.push(u.hash);
          if (u.status === "error" && u.error) lastErr = u.error;
        },
      }, smart);
      if (hashes.length) {
        trackSubmitted(address, { hash: hashes[hashes.length - 1]!, kind: act === "withdraw" ? "earn_withdraw" : "earn_deposit", chainId: 8453 });
      }
      if (hashes.length) {
        // v3.58: Earn deposits/withdrawals go into History (and the activity CSV) like sends and swaps.
        const usd = Number(formatUnits(x, v.asset.decimals)) * (/USD|DAI/i.test(v.asset.symbol) ? 1 : 0);
        const amtStr = formatUnits(all && v.kind === "aave-v3-supply" ? inVault : x, v.asset.decimals);
        setHistory((h) => [{
          id: `earn-${hashes[hashes.length - 1]}`, timestamp: Date.now(), mode: "earn" as const, account: address,
          lines: [{ id: `earn-${hashes[hashes.length - 1]}`, label: `${act === "deposit" ? "Earn deposit" : "Earn withdraw"} ${amtStr} ${v.asset.symbol} · ${v.protocol}`, chain: "base" as const,
            status: result.ok ? "success" as const : "pending" as const, hash: hashes[hashes.length - 1], valueUsd: usd, kind: act,
            trade: act === "deposit" ? { inSymbol: v.asset.symbol, inAmount: amtStr } : { inSymbol: `${v.protocol} position`, inAmount: amtStr, outSymbol: v.asset.symbol, outAmount: amtStr } }],
          totalUsd: usd, summary: `${act === "deposit" ? "Deposited" : "Withdrew"} ${amtStr} ${v.asset.symbol} (${v.name})`, batched: false, confirmations: hashes.length,
        }, ...h].slice(0, 500));
      }
      if (result.ok) {
        if (pc && hashes.length && v.kind === "erc4626") {
          try {
            const rc = await pc.waitForTransactionReceipt({ hash: hashes[hashes.length - 1]!, timeout: 30_000 });
            record(rc);
          } catch { /* history will catch up */ }
        }
        if (act === "deposit") setLastEarn(v.asset.symbol);
        setMsg({ tone: "ok", text: act === "deposit" ? "Deposited. It starts earning right away." : "Withdrawn to your wallet." });
        setAmt(""); setWd("amount"); setSharing(false);
        setMode(act);
        void posReads.refetch(); void conv.refetch(); void walletReads.refetch(); setTimeout(() => void refreshHistory(), 8_000);
      } else if (hashes.length) {
        setMsg({ tone: "info", text: "Sent. Still waiting for the network to confirm, so balances may take a minute to update." });
        void posReads.refetch(); void walletReads.refetch(); setTimeout(() => void refreshHistory(), 15_000);
      } else setMsg({ tone: "error", text: explainLine(lastErr || "user rejected") });
    } catch (e) {
      setMsg({ tone: "error", text: explainLine(e) });
    } finally { setBusy(false); }
  }

  const understood = !!ack[v.id];
  const act = mode ?? "deposit";
  const earnedAmt = view.kind === "ok" ? view.earned : BigInt(0);
  const earnedReady = view.kind === "ok" && earnedAmt > BigInt(0);
  const earnedReason = !earnedReady ? earnedHint(view, v.kind) : undefined;
  function fillAll() {
    setWd("all");
    setAmt(fmtEarnAmount(inVault, v.asset.decimals));
  }
  function fillEarned() {
    if (!earnedReady) return;
    setWd("earned");
    setAmt(fmtEarnAmount(earnedAmt, v.asset.decimals));
  }
  function fillMaxDeposit() {
    setWd("wallet");
    setAmt(fmtEarnAmount(wallet, v.asset.decimals));
  }
  useEffect(() => {
    if (address && understood) amtRef.current?.scrollIntoView({ block: "center", inline: "nearest", behavior: "smooth" });
  }, [address, understood, selId, act]);
  function select(id: string) {
    if (id === selId) return;
    setSelId(id);
    setAmt("");
    setWd("amount");
    setMsg(null);
    setSharing(false);
    setMode("deposit");
  }

  const bestApy = options.reduce((m, o) => (o.apyPct !== null && (m === null || o.apyPct > m) ? o.apyPct : m), null as number | null);

  return (
    <Panel title={<span className="flex items-center gap-2"><PiggyBank className="size-4" aria-hidden /> Earn</span>} action={<span className="si-tele">{bestApy === null ? "APY —" : `UP TO ${bestApy.toFixed(2)}% APY`}</span>}>
      <div className="space-y-5 px-4 py-4" data-testid="earn-panel">
        <p className="text-xs text-[var(--si-muted)]">Pick a yield source on Base. You review and confirm every deposit or withdrawal in your wallet — nothing is sent automatically.</p>
        <div className="space-y-2.5" role="listbox" aria-label="Yield options">
          {options.map((o) => {
            const selected = o.id === v.id;
            const pos = assetsById[o.id] ?? BigInt(0);
            return (
              <button
                key={o.id}
                type="button"
                role="option"
                aria-selected={selected}
                onClick={() => select(o.id)}
                className={`si-input w-full p-3 text-left transition ${selected ? "si-glow-box border-[var(--si-line-strong)]" : ""}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-medium truncate">{o.name}</div>
                    <div className="si-tele mt-0.5">{o.protocol} · {o.asset.symbol} · TVL {fmtTvlUsd(o.tvlUsd)}</div>
                  </div>
                  <div className="si-num text-sm text-[var(--si-accent)] whitespace-nowrap">{o.apyPct === null ? "APY —" : `${o.apyPct.toFixed(2)}%`}</div>
                </div>
                {address && pos > BigInt(0) && (
                  <div className="mt-1 text-xs text-[var(--si-ok)]">Your position {fmt(pos, o.asset.decimals)} {o.asset.symbol}</div>
                )}
              </button>
            );
          })}
        </div>

        {address ? (
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div className="si-input px-3.5 py-3"><div className="si-tele">IN VAULT</div><div className="si-num">{fmt(inVault)} {v.asset.symbol}</div></div>
            <div className="si-input px-3.5 py-3" data-testid="earn-earned"><div className="si-tele">EARNED</div>
              {view.kind === "ok"
                ? <div className="si-num text-[var(--si-ok)]">+{fmt(view.earned)} {v.asset.symbol}</div>
                : view.kind === "zero"
                  ? <div className="si-num text-[var(--si-muted)]">0 {v.asset.symbol}</div>
                  : view.kind === "in-balance"
                    ? <div className="si-num text-[var(--si-muted)]" title="Aave aTokens grow in place, so yield is already in your balance">In balance</div>
                    : <div className="si-num text-[var(--si-muted)]" title="Can't verify this position's deposit history yet">—</div>}
            </div>
          </div>
        ) : <p className="text-sm text-[var(--si-muted)]">Connect a wallet to deposit.</p>}

        <details className="text-xs leading-relaxed text-[var(--si-muted)]" open={!understood}>
          <summary className="cursor-pointer py-0.5">Risks — please read</summary>
          <p className="mt-2 leading-relaxed">{v.risk} This isn’t financial advice.</p>
          {!understood && <Btn size="sm" variant="outline" className="mt-3" onClick={() => setAck((a) => ({ ...a, [v.id]: true }))}>I understand</Btn>}
        </details>
        {address && understood && (
          <div className="relative z-10 space-y-3.5" data-testid="earn-amount-row" style={{ pointerEvents: "auto", scrollMarginBottom: "9rem" }}>
            <div className="flex gap-2">
              <Btn size="sm" variant={act === "deposit" ? "primary" : "outline"} onClick={() => setMode("deposit")}>Deposit</Btn>
              <Btn size="sm" variant={act === "withdraw" ? "primary" : "outline"} onClick={() => setMode("withdraw")}>Withdraw</Btn>
            </div>
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <input
                ref={amtRef}
                type="text"
                inputMode="decimal"
                autoComplete="off"
                aria-label="Amount"
                data-testid="earn-amount"
                value={amt}
                onChange={(e) => { setWd("amount"); setAmt(e.target.value.replace(/[^0-9.]/g, "")); }}
                placeholder={`Amount in ${v.asset.symbol}`}
                className="si-input si-num relative z-10 min-w-0 flex-1 px-3 py-2.5"
                style={{ pointerEvents: "auto" }}
              />
              {act === "deposit" ? (
                <Btn size="sm" variant="outline" data-testid="earn-max" onClick={fillMaxDeposit}>Max</Btn>
              ) : (
                <>
                  <Btn size="sm" variant={wd === "earned" ? "primary" : "outline"} data-testid="earn-earned-chip" reason={earnedReason} onClick={fillEarned}>Earned</Btn>
                  <Btn size="sm" variant={wd === "all" ? "primary" : "outline"} data-testid="earn-all" onClick={fillAll}>All</Btn>
                </>
              )}
            </div>
            <p className="mt-0.5 text-[12px] uppercase leading-relaxed tracking-wide text-[var(--si-muted)]">{act === "deposit" ? `Wallet ${walletKnown ? fmt(wallet) : "…"} ${v.asset.symbol}` : `Available ${fmt(inVault)} ${v.asset.symbol}`}</p>
            {act === "deposit" && walletKnown && wallet === BigInt(0) && (
              <p className="text-[11px] text-[var(--si-muted)]">No {v.asset.symbol} in this wallet on Base yet. You can still enter an amount after you top up.</p>
            )}
            <div className="flex min-w-0 flex-wrap gap-2">
              <Btn loading={busy} className="min-w-0" onClick={() => void go()}>{act === "deposit" ? "Review deposit" : "Review withdrawal"}</Btn>
              <Btn variant="ghost" disabled={busy} onClick={() => { setAmt(""); setWd("amount"); }}>Clear</Btn>
            </div>
          </div>
        )}
        {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
        {msg?.tone === "ok" && lastEarn && (
          <Btn size="sm" variant="cyan" onClick={() => setSharing(true)}><Share2 className="size-3.5" aria-hidden /> Share</Btn>
        )}
        {sharing && lastEarn && <ShareSheet target={{ kind: "earn", asset: lastEarn }} onClose={() => setSharing(false)} />}
        <p className="pt-1 text-[11px] leading-relaxed text-[var(--si-muted)]">{v.kind === "aave-v3-supply"
          ? "Aave balances grow in place, so interest is already included in “In vault.”"
          : "“Earned” is the vault value minus what you put in, from this wallet’s onchain deposits and withdrawals. Shows “—” when that history can’t be verified."}</p>
      </div>
    </Panel>
  );
}
