"use client";
import { PushDeviceRow } from "@/features/app/components/push-toggle";
import { useEffect, useState } from "react";
import { useAccount } from "wagmi";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, sessionToken } from "@/features/app/lib/schedule-api";
import { useAtomValue } from "jotai";
import { environmentAtom, syncActionsAtom } from "@/features/app/state/atoms";
import { Btn, Notice } from "@/features/app/components/ui";
import { DEFAULT_ALERTS, type AlertPrefs } from "@/features/app/lib/alerts";

function Toggle({ label, checked, disabled, onChange }: { label: string; checked: boolean; disabled?: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex min-w-0 items-start gap-2 text-xs leading-snug">
      <input type="checkbox" className="mt-0.5 shrink-0" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="min-w-0 break-words">{label}</span>
    </label>
  );
}

/** Opt-in toggles grouped for Payments, DCA, Auto-send, and Activity. */
export function AlertPrefsPanel() {
  const { address } = useAccount();
  const env = useAtomValue(environmentAtom);
  const actions = useAtomValue(syncActionsAtom);
  const qc = useQueryClient();
  const [big, setBig] = useState("");
  const q = useQuery({
    queryKey: ["alerts", address?.toLowerCase()],
    enabled: !!address && !!sessionToken(address),
    queryFn: () => api<{ prefs: AlertPrefs }>(address!, "/api/alerts"),
  });
  const save = useMutation({
    mutationFn: async (patch: Partial<AlertPrefs>) => {
      if (!address) throw new Error("Connect a wallet");
      if (!sessionToken(address) && !(await actions?.enable())) throw new Error("Sign in to your account first");
      const cur = q.data?.prefs ?? DEFAULT_ALERTS(address);
      const body = {
        received: patch.received ?? cur.received ?? false,
        due: patch.due ?? cur.due ?? true,
        tz: patch.tz ?? cur.tz ?? Intl.DateTimeFormat().resolvedOptions().timeZone ?? "America/New_York",
        quietStart: patch.quietStart !== undefined ? patch.quietStart : cur.quietStart ?? null,
        quietEnd: patch.quietEnd !== undefined ? patch.quietEnd : cur.quietEnd ?? null,
        minAmount: patch.minAmount ?? cur.minAmount ?? "1",
        fid: patch.fid !== undefined ? patch.fid : cur.fid ?? env.userFid ?? null,
        bridgeLanded: patch.bridgeLanded ?? cur.bridgeLanded ?? true,
        failedStuck: patch.failedStuck ?? cur.failedStuck ?? true,
        bigIncoming: patch.bigIncoming !== undefined ? patch.bigIncoming : cur.bigIncoming ?? null,
        dca: patch.dca ?? cur.dca ?? true,
        autoSend: patch.autoSend ?? cur.autoSend ?? true,
        txConfirmed: patch.txConfirmed ?? cur.txConfirmed ?? false,
        earnConfirmed: patch.earnConfirmed ?? cur.earnConfirmed ?? false,
      };
      return api<{ prefs: AlertPrefs }>(address, "/api/alerts", { method: "PUT", body: JSON.stringify(body) });
    },
    onSuccess: (d) => { qc.setQueryData(["alerts", address?.toLowerCase()], d); },
  });
  useEffect(() => { setBig(q.data?.prefs.bigIncoming ?? ""); }, [q.data?.prefs.bigIncoming]);
  useEffect(() => {
    const fid = env.userFid;
    if (!address || !fid || !sessionToken(address) || !q.data?.prefs) return;
    if (q.data.prefs.fid === fid) return;
    save.mutate({ fid });
    // Auto-save the mini-app FID once per signed-in session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [address, env.userFid, q.data?.prefs.fid]);
  if (!address) return null;
  const p = q.data?.prefs;
  const busy = save.isPending || !p;
  return (
    <section className="mt-3 min-w-0 max-w-full space-y-3 overflow-x-hidden rounded-[var(--si-radius-sm)] border-[length:var(--si-hair)] border-solid border-[var(--si-line)] p-3" aria-label="Alerts">
      <h3 className="si-label text-[var(--si-accent)]">Alerts</h3>
      <p className="text-[11px] leading-relaxed text-[var(--si-dim)]">Optional. Uses your timezone ({p?.tz ?? "detecting…"}). Quiet hours keep overnight noise out. Notifications never include amounts or addresses.</p>
      {!sessionToken(address) && <p className="text-[11px] text-[var(--si-amber)]">Sign in (same as sync) to change these.</p>}
      <PushDeviceRow account={address} />

      <div className="min-w-0 space-y-1.5">
        <p className="text-[10px] uppercase tracking-wider text-[var(--si-dim)]">Payments</p>
        <Toggle label="Notify me when I receive funds" checked={!!p?.received} disabled={busy} onChange={(v) => save.mutate({ received: v })} />
        <Toggle label="Notify me when a scheduled payment is due, including a heads-up and a 24-hour reminder" checked={p?.due !== false} disabled={busy} onChange={(v) => save.mutate({ due: v })} />
      </div>

      <div className="min-w-0 space-y-1.5">
        <p className="text-[10px] uppercase tracking-wider text-[var(--si-dim)]">DCA</p>
        <Toggle label="Notify me about DCA buys, finished plans, caps, pauses, and problems" checked={p?.dca !== false} disabled={busy} onChange={(v) => save.mutate({ dca: v })} />
      </div>

      <div className="min-w-0 space-y-1.5">
        <p className="text-[10px] uppercase tracking-wider text-[var(--si-dim)]">Auto-send</p>
        <Toggle label="Notify me when Auto-send runs, fails, hits a cap, or stops" checked={p?.autoSend !== false} disabled={busy} onChange={(v) => save.mutate({ autoSend: v })} />
      </div>

      <div className="min-w-0 space-y-1.5">
        <p className="text-[10px] uppercase tracking-wider text-[var(--si-dim)]">Activity</p>
        <Toggle label="Notify me when a bridge arrives" checked={p?.bridgeLanded !== false} disabled={busy} onChange={(v) => save.mutate({ bridgeLanded: v })} />
        <Toggle label="Notify me if a send, swap, or bridge fails or gets stuck" checked={p?.failedStuck !== false} disabled={busy} onChange={(v) => save.mutate({ failedStuck: v })} />
        <Toggle label="Notify me when a send, swap, or bridge is confirmed" checked={!!p?.txConfirmed} disabled={busy} onChange={(v) => save.mutate({ txConfirmed: v })} />
        <Toggle label="Notify me when an Earn deposit or withdraw is confirmed" checked={!!p?.earnConfirmed} disabled={busy} onChange={(v) => save.mutate({ earnConfirmed: v })} />
      </div>

      <label className="block min-w-0 text-[10px] uppercase text-[var(--si-dim)]">Big incoming payment (USD, optional)
        <span className="mt-0.5 flex min-w-0 flex-wrap gap-2">
          <input className="h-8 min-w-0 flex-1 si-input px-2 text-xs" inputMode="decimal" value={big} onChange={(e) => setBig(e.target.value)} placeholder="Off — e.g. 500" disabled={!p} />
          <Btn size="sm" disabled={save.isPending || !p} onClick={() => save.mutate({ bigIncoming: big.trim() || null })}>Save</Btn>
        </span>
        <span className="mt-0.5 block normal-case tracking-normal text-[11px] leading-relaxed text-[var(--si-dim)]">Leave blank to turn off. Above this amount, a received-funds alert uses a distinct notice. The lock screen still never shows the amount.</span>
      </label>
      <div className="grid min-w-0 grid-cols-2 gap-2">
        <label className="min-w-0 text-[10px] uppercase text-[var(--si-dim)]">Quiet from
          <select className="mt-0.5 h-8 w-full min-w-0 si-input px-1 text-xs" value={p?.quietStart ?? ""} disabled={!p} onChange={(e) => save.mutate({ quietStart: e.target.value === "" ? null : Number(e.target.value), quietEnd: e.target.value === "" ? null : (p?.quietEnd ?? 8) })}>
            <option value="">Off</option>
            {Array.from({ length: 24 }, (_, i) => <option key={i} value={i}>{String(i).padStart(2, "0")}:00</option>)}
          </select>
        </label>
        <label className="min-w-0 text-[10px] uppercase text-[var(--si-dim)]">Quiet until
          <select className="mt-0.5 h-8 w-full min-w-0 si-input px-1 text-xs" value={p?.quietEnd ?? ""} disabled={!p || p.quietStart == null} onChange={(e) => save.mutate({ quietEnd: e.target.value === "" ? null : Number(e.target.value) })}>
            <option value="">Off</option>
            {Array.from({ length: 24 }, (_, i) => <option key={i} value={i}>{String(i).padStart(2, "0")}:00</option>)}
          </select>
        </label>
      </div>
      {env.isMiniApp && (
        <p className="text-[11px] leading-relaxed text-[var(--si-dim)]">{p?.fid || env.userFid ? "Mini-app alerts are linked to this account." : "Open Full Send inside the mini app so alerts can be linked automatically."}</p>
      )}
      {save.error && <Notice tone="error">{save.error.message}</Notice>}
      {q.error && <Notice tone="error">{(q.error as Error).message}</Notice>}
    </section>
  );
}
