"use client";

import { useCallback, useEffect, useState } from "react";
import { PiggyBank } from "lucide-react";
import { encodeFunctionData, erc20Abi, erc4626Abi, formatUnits, parseEventLogs, parseUnits, type TransactionReceipt } from "viem";
import { useAccount, usePublicClient, useReadContracts, useSendTransaction, useSwitchChain } from "wagmi";
import { useConfirm } from "@/features/app/components/confirm-dialog";
import { Btn, Notice, Panel } from "@/features/app/components/ui";
import { errMsg } from "@/features/app/lib/format";
import { applyFlow, costBasis, earnLogsUrl, earnedView, parseEarnLogs, PIN_START_BLOCK, DEFAULT_VAULT_PIN, scanEarnFlows, type Basis, type EarnStatus, type EarnVault, type Flow } from "@/features/app/lib/earn";

/* v3.26: the old "si-earn:" ledger summed raw deposits/withdrawals per device and is ignored (it caused phantom Earned).
 * Primary source is the onchain Deposit/Withdraw history; this per-device cost-basis ledger (built from each tx receipt's
 * own events) only fills the gap while the explorer is still indexing a fresh tx. */
const ledgerKey = (a: string, v: string) => `si-earn2:${v.toLowerCase()}:${a.toLowerCase()}`;
const readLedger = (k: string): Basis | null => {
  try { const j = JSON.parse(localStorage.getItem(k) ?? "") as { p: string; s: string }; return { principal: BigInt(j.p), shares: BigInt(j.s) }; } catch { return null; }
};
const writeLedger = (k: string, b: Basis) => { try { localStorage.setItem(k, JSON.stringify({ p: b.principal.toString(), s: b.shares.toString() })); } catch { /* storage full/blocked */ } };
const toFlows = (rows: Array<Record<string, unknown>>): Flow[] => rows.map((r) => ({ kind: r.kind === "withdraw" ? "withdraw" : "deposit", assets: BigInt(String(r.assets)), shares: BigInt(String(r.shares)), block: Number(r.block), index: Number(r.index) }));

/** Onchain history for this wallet: our API first (public RPC logs), then the same RPC scan straight from the browser. */
async function loadHistory(vault: string, owner: string): Promise<Basis | null> {
  try {
    const r = await fetch(`/api/earn/history?address=${owner}`, { cache: "no-store" });
    if (r.ok) { const j = (await r.json()) as { flows?: Array<Record<string, unknown>> }; if (Array.isArray(j.flows)) return costBasis(toFlows(j.flows)); }
  } catch { /* fall through */ }
  try {
    const from = vault.toLowerCase() === DEFAULT_VAULT_PIN.address ? PIN_START_BLOCK : 0;
    const s = await scanEarnFlows({ vault, owner, fromBlock: from, parallel: 4 });
    if (s) return costBasis(s.flows);
    const get = async (kind: Flow["kind"]) => { const r = await fetch(earnLogsUrl(vault, owner, kind, from), { cache: "no-store" }); return r.ok ? parseEarnLogs(await r.json(), kind, owner) : null; };
    const [d, w] = await Promise.all([get("deposit"), get("withdraw")]);
    return d && w ? costBasis([...d, ...w]) : null;
  } catch { return null; }
}

/** Fetches the configured Privy Earn vault; renders nothing when Earn isn't set up. */
export function EarnPanel() {
  const [v, setV] = useState<EarnStatus | null>(null);
  useEffect(() => {
    let live = true;
    fetch("/api/earn/vault").then((r) => (r.ok ? r.json() : null)).then((j: EarnStatus | null) => live && setV(j)).catch(() => live && setV(null));
    return () => { live = false; };
  }, []);
  if (!v || !v.enabled) return null;
  return <EarnBody v={v} />;
}

function EarnBody({ v }: { v: EarnVault }) {
  const { address, chainId } = useAccount();
  const pc = usePublicClient({ chainId: v.chainId });
  const { sendTransactionAsync } = useSendTransaction();
  const { switchChainAsync } = useSwitchChain();
  const confirm = useConfirm();
  const [mode, setMode] = useState<"deposit" | "withdraw" | null>(null);
  const [amt, setAmt] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "ok" | "error" | "info"; text: string } | null>(null);
  const [ack, setAck] = useState(false);
  const me = address ?? "0x0000000000000000000000000000000000000000";
  const reads = useReadContracts({
    allowFailure: true,
    query: { enabled: !!address, refetchInterval: 30_000 },
    contracts: [
      { chainId: v.chainId, address: v.address, abi: erc4626Abi, functionName: "balanceOf", args: [me] },
      { chainId: v.chainId, address: v.asset.address, abi: erc20Abi, functionName: "balanceOf", args: [me] },
      { chainId: v.chainId, address: v.asset.address, abi: erc20Abi, functionName: "allowance", args: [me, v.address] },
    ],
  });
  const shares = (reads.data?.[0]?.result as bigint | undefined) ?? BigInt(0);
  const wallet = (reads.data?.[1]?.result as bigint | undefined) ?? BigInt(0);
  const allowance = (reads.data?.[2]?.result as bigint | undefined) ?? BigInt(0);
  const conv = useReadContracts({ query: { enabled: shares > BigInt(0) }, contracts: [{ chainId: v.chainId, address: v.address, abi: erc4626Abi, functionName: "convertToAssets", args: [shares] }] });
  const inVault = (conv.data?.[0]?.result as bigint | undefined) ?? BigInt(0);
  const key = ledgerKey(me, v.address);
  const [local, setLocal] = useState<Basis | null>(null);
  const [chain, setChain] = useState<Basis | null>(null);
  useEffect(() => { if (address) setLocal(readLedger(key)); }, [address, key]);
  const refreshHistory = useCallback(async () => { if (address) setChain(await loadHistory(v.address, address)); }, [address, v.address]);
  useEffect(() => {
    setChain(null);
    void refreshHistory();
    const id = setInterval(() => { if (document.visibilityState === "visible") void refreshHistory(); }, 90_000);
    return () => clearInterval(id);
  }, [refreshHistory]);
  const fmt = (x: bigint) => Number(formatUnits(x, v.asset.decimals)).toLocaleString(undefined, { maximumFractionDigits: 4 });
  // prefer the onchain basis; use this device's receipt ledger only when it explains the current shares and the chain one doesn't (indexer lag)
  const basis = chain && chain.shares === shares ? chain : local && local.shares === shares ? local : chain;
  const sharesKnown = reads.data?.[0]?.status === "success";
  const view = !sharesKnown ? { kind: "unknown" as const } : shares > BigInt(0) && conv.data?.[0]?.status !== "success" ? { kind: "unknown" as const } : earnedView(shares, inVault, basis);

  /** Records this tx's own Deposit/Withdraw event for this wallet into the local ledger. */
  function record(rc: TransactionReceipt) {
    const evs = parseEventLogs({ abi: erc4626Abi, logs: rc.logs.filter((l) => l.address.toLowerCase() === v.address.toLowerCase()) });
    let b = readLedger(key) ?? { principal: BigInt(0), shares: BigInt(0) };
    for (const e of evs) {
      if (e.eventName === "Deposit" && e.args.receiver.toLowerCase() === me.toLowerCase()) b = applyFlow(b, { kind: "deposit", assets: e.args.assets, shares: e.args.shares });
      if (e.eventName === "Withdraw" && e.args.owner.toLowerCase() === me.toLowerCase()) b = applyFlow(b, { kind: "withdraw", assets: e.args.assets, shares: e.args.shares });
    }
    writeLedger(key, b); setLocal(b);
  }

  async function send(to: `0x${string}`, data: `0x${string}`) {
    const hash = await sendTransactionAsync({ to, data, chainId: v.chainId });
    if (!pc) return null;
    try { return await pc.waitForTransactionReceipt({ hash, timeout: 90_000 }); }
    catch { throw Object.assign(new Error("sent"), { sentHash: hash }); } // tx was broadcast: never claim "nothing was moved"
  }

  async function go() {
    if (!address || !mode) return;
    setMsg(null);
    let x: bigint;
    try { x = parseUnits(amt || "0", v.asset.decimals); } catch { return setMsg({ tone: "error", text: "Enter a valid amount." }); }
    if (x <= BigInt(0)) return setMsg({ tone: "error", text: "Enter an amount above 0." });
    const max = mode === "deposit" ? wallet : inVault;
    if (x > max) return setMsg({ tone: "error", text: `You only have ${fmt(max)} ${v.asset.symbol} ${mode === "deposit" ? "in your wallet" : "in the vault"}.` });
    const steps = mode === "deposit" ? (allowance < x ? 2 : 1) : 1;
    const ok = await confirm({
      title: mode === "deposit" ? `Deposit ${amt} ${v.asset.symbol}?` : `Withdraw ${amt} ${v.asset.symbol}?`,
      body: `${v.name}. Your wallet will ask you to sign ${steps} transaction${steps > 1 ? "s" : ""}${steps > 1 ? " (allow, then deposit)" : ""}. Network fees may apply. Yield is not guaranteed and you could lose funds.`,
      confirm: "Review in wallet",
    });
    if (!ok) return;
    setBusy(true);
    try {
      if (chainId !== v.chainId) await switchChainAsync({ chainId: v.chainId });
      if (mode === "deposit") {
        if (allowance < x) {
          setMsg({ tone: "info", text: "Step 1 of 2: allow the vault to use your " + v.asset.symbol + "." });
          await send(v.asset.address, encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [v.address, x] }));
          setMsg({ tone: "info", text: "Step 2 of 2: deposit." });
        }
        const rc = await send(v.address, encodeFunctionData({ abi: erc4626Abi, functionName: "deposit", args: [x, address] }));
        if (rc) record(rc);
      } else {
        const all = x === inVault;
        const rc = await send(v.address, all
          ? encodeFunctionData({ abi: erc4626Abi, functionName: "redeem", args: [shares, address, address] })
          : encodeFunctionData({ abi: erc4626Abi, functionName: "withdraw", args: [x, address, address] }));
        if (rc) record(rc);
      }
      setMsg({ tone: "ok", text: mode === "deposit" ? "Deposited. It starts earning right away." : "Withdrawn to your wallet." });
      setAmt(""); setMode(null);
      void reads.refetch(); void conv.refetch(); setTimeout(() => void refreshHistory(), 8_000);
    } catch (e) {
      if ((e as { sentHash?: string }).sentHash) {
        setMsg({ tone: "info", text: "Sent. Still waiting for the network to confirm, so balances may take a minute to update." });
        void reads.refetch(); setTimeout(() => void refreshHistory(), 15_000);
      } else setMsg({ tone: "error", text: errMsg(e, "Cancelled — nothing was moved.") });
    } finally { setBusy(false); }
  }

  return (
    <Panel title={<span className="flex items-center gap-2"><PiggyBank className="size-4" aria-hidden /> Earn</span>} action={<span className="si-tele">{v.apyPct === null ? "APY —" : `${v.apyPct.toFixed(2)}% APY`}</span>}>
      <div className="space-y-3" data-testid="earn-panel">
        <p className="text-sm">{v.name} · {v.asset.symbol}{v.tvlUsd !== null && <span className="text-[var(--si-muted)]"> · TVL ${Math.round(v.tvlUsd).toLocaleString()}</span>}</p>
        {address ? (
          <div className="grid grid-cols-2 gap-2 text-sm">
            <div className="si-input p-2"><div className="si-tele">IN VAULT</div><div className="si-num">{fmt(inVault)} {v.asset.symbol}</div></div>
            <div className="si-input p-2" data-testid="earn-earned"><div className="si-tele">EARNED</div>{view.kind === "ok"
              ? <div className="si-num text-[var(--si-ok)]">+{fmt(view.earned)} {v.asset.symbol}</div>
              : view.kind === "zero"
                ? <div className="si-num text-[var(--si-muted)]">0 {v.asset.symbol}</div>
                : <div className="si-num text-[var(--si-muted)]" title="Can't verify this position's deposit history yet">—</div>}</div>
          </div>
        ) : <p className="text-sm text-[var(--si-muted)]">Connect a wallet to deposit.</p>}
        <details className="text-xs text-[var(--si-muted)]" open={!ack}>
          <summary className="cursor-pointer">Risks — please read</summary>
          <p className="mt-1">Yield comes from an independent third‑party protocol ({v.provider || "DeFi vault"}), not from Full Send or Privy. Rates change and are not guaranteed. Smart‑contract bugs, protocol failures or low liquidity can delay withdrawals or lose some or all of your deposit. This isn’t a bank account and isn’t insured. A share of the yield may go to the app as a fee. Not financial advice.</p>
          {!ack && <Btn size="sm" variant="outline" className="mt-2" onClick={() => setAck(true)}>I understand</Btn>}
        </details>
        {address && ack && (
          mode ? (
            <div className="space-y-2">
              <div className="flex gap-2">
                <input inputMode="decimal" aria-label="Amount" value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^0-9.]/g, ""))} placeholder={`Amount in ${v.asset.symbol}`} className="si-input si-num w-full p-2" />
                <Btn size="sm" variant="outline" onClick={() => setAmt(formatUnits(mode === "deposit" ? wallet : inVault, v.asset.decimals))}>Max</Btn>
              </div>
              <p className="si-tele">{mode === "deposit" ? `WALLET ${fmt(wallet)} ${v.asset.symbol}` : `AVAILABLE ${fmt(inVault)} ${v.asset.symbol}`}</p>
              <div className="flex gap-2">
                <Btn loading={busy} onClick={() => void go()}>{mode === "deposit" ? "Review deposit" : "Review withdrawal"}</Btn>
                <Btn variant="ghost" disabled={busy} onClick={() => { setMode(null); setAmt(""); }}>Cancel</Btn>
              </div>
            </div>
          ) : (
            <div className="flex gap-2">
              <Btn size="sm" onClick={() => setMode("deposit")} disabled={wallet === BigInt(0)} reason={wallet === BigInt(0) ? `No ${v.asset.symbol} on this network yet` : undefined}>Deposit</Btn>
              <Btn size="sm" variant="outline" onClick={() => setMode("withdraw")} disabled={inVault === BigInt(0)}>Withdraw</Btn>
            </div>
          )
        )}
        {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
        <p className="text-[10px] text-[var(--si-muted)]">“Earned” is the vault value minus what you put in, from this wallet’s onchain deposits and withdrawals. Shows “—” when that history can’t be verified.</p>
      </div>
    </Panel>
  );
}
