"use client";
import { PushDeviceRow } from "@/features/app/components/push-toggle";
import { useEffect, useState } from "react";
import { useAccount } from "wagmi";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, sessionToken } from "@/features/app/lib/schedule-api";
import { useAtomValue } from "jotai";
import { syncActionsAtom } from "@/features/app/state/atoms";
import { Btn, Notice } from "@/features/app/components/ui";
import type { AlertPrefs } from "@/features/app/lib/alerts";

/** Opt-in toggles for received-funds and due-plan alerts. Nothing is sent without a review unless Auto-pay is on (it's not). */
export function AlertPrefsPanel() {
  const { address } = useAccount();
  const actions = useAtomValue(syncActionsAtom);
  const qc = useQueryClient();
  const [fid, setFid] = useState("");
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
      const cur = q.data?.prefs;
      const body = {
        received: patch.received ?? cur?.received ?? false,
        due: patch.due ?? cur?.due ?? true,
        tz: patch.tz ?? cur?.tz ?? Intl.DateTimeFormat().resolvedOptions().timeZone ?? "America/New_York",
        quietStart: patch.quietStart !== undefined ? patch.quietStart : cur?.quietStart ?? null,
        quietEnd: patch.quietEnd !== undefined ? patch.quietEnd : cur?.quietEnd ?? null,
        minAmount: patch.minAmount ?? cur?.minAmount ?? "1",
        fid: patch.fid !== undefined ? patch.fid : cur?.fid ?? null,
        bridgeLanded: patch.bridgeLanded ?? cur?.bridgeLanded ?? true,
        failedStuck: patch.failedStuck ?? cur?.failedStuck ?? true,
        bigIncoming: patch.bigIncoming !== undefined ? patch.bigIncoming : cur?.bigIncoming ?? null,
      };
      return api<{ prefs: AlertPrefs }>(address, "/api/alerts", { method: "PUT", body: JSON.stringify(body) });
    },
    onSuccess: (d) => { qc.setQueryData(["alerts", address?.toLowerCase()], d); },
  });
  useEffect(() => { if (q.data?.prefs.fid) setFid(String(q.data.prefs.fid)); }, [q.data?.prefs.fid]);
  useEffect(() => { setBig(q.data?.prefs.bigIncoming ?? ""); }, [q.data?.prefs.bigIncoming]);
  if (!address) return null;
  const p = q.data?.prefs;
  return (
    <section className="mt-3 space-y-2 rounded-[var(--si-radius-sm)] border-[length:var(--si-hair)] border-solid border-[var(--si-line)] p-3" aria-label="Alerts">
      <h3 className="si-label text-[var(--si-accent)]">Alerts</h3>
      <p className="text-[11px] text-[var(--si-dim)]">Optional. Uses your timezone ({p?.tz ?? "detecting…"}). Quiet hours and a minimum amount keep dust and overnight noise out.</p>
      {!sessionToken(address) && <p className="text-[11px] text-[var(--si-amber)]">Sign in (same as sync) to change these.</p>}
      <PushDeviceRow account={address} />
      <label className="flex items-center gap-2 text-xs">
        <input type="checkbox" checked={!!p?.received} disabled={save.isPending || !p} onChange={(e) => save.mutate({ received: e.target.checked })} />
        Notify me when I receive funds (USDC / ETH family, above ${p?.minAmount ?? "1"})
      </label>
      <label className="flex items-center gap-2 text-xs">
        <input type="checkbox" checked={p?.due !== false} disabled={save.isPending || !p} onChange={(e) => save.mutate({ due: e.target.checked })} />
        Notify me when a scheduled payment is due (plus a heads-up about an hour before, and Auto-pay results)
      </label>
      <label className="flex items-center gap-2 text-xs">
        <input type="checkbox" checked={p?.bridgeLanded !== false} disabled={save.isPending || !p} onChange={(e) => save.mutate({ bridgeLanded: e.target.checked })} />
        Notify me when a bridge arrives
      </label>
      <label className="flex items-center gap-2 text-xs">
        <input type="checkbox" checked={p?.failedStuck !== false} disabled={save.isPending || !p} onChange={(e) => save.mutate({ failedStuck: e.target.checked })} />
        Notify me if a send, swap, or bridge fails or gets stuck
      </label>
      <label className="block text-[10px] uppercase text-[var(--si-dim)]">Big incoming payment (USD, optional)
        <span className="mt-0.5 flex gap-2">
          <input className="h-8 min-w-0 flex-1 si-input px-2 text-xs" inputMode="decimal" value={big} onChange={(e) => setBig(e.target.value)} placeholder="Off — e.g. 500" disabled={!p} />
          <Btn size="sm" disabled={save.isPending || !p} onClick={() => save.mutate({ bigIncoming: big.trim() || null })}>Save</Btn>
        </span>
        <span className="mt-0.5 block normal-case tracking-normal text-[11px] text-[var(--si-dim)]">Leave blank to turn off. Above this amount, a received-funds alert uses a distinct &ldquo;big payment&rdquo; notice. Uses live USD prices for ETH and BTC; stables count as $1.</span>
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="text-[10px] uppercase text-[var(--si-dim)]">Quiet from
          <select className="mt-0.5 h-8 w-full si-input px-1 text-xs" value={p?.quietStart ?? ""} disabled={!p} onChange={(e) => save.mutate({ quietStart: e.target.value === "" ? null : Number(e.target.value), quietEnd: e.target.value === "" ? null : (p?.quietEnd ?? 8) })}>
            <option value="">Off</option>
            {Array.from({ length: 24 }, (_, i) => <option key={i} value={i}>{String(i).padStart(2, "0")}:00</option>)}
          </select>
        </label>
        <label className="text-[10px] uppercase text-[var(--si-dim)]">Quiet until
          <select className="mt-0.5 h-8 w-full si-input px-1 text-xs" value={p?.quietEnd ?? ""} disabled={!p || p.quietStart == null} onChange={(e) => save.mutate({ quietEnd: e.target.value === "" ? null : Number(e.target.value) })}>
            <option value="">Off</option>
            {Array.from({ length: 24 }, (_, i) => <option key={i} value={i}>{String(i).padStart(2, "0")}:00</option>)}
          </select>
        </label>
      </div>
      <label className="block text-[10px] uppercase text-[var(--si-dim)]">Farcaster FID (optional mini-app notify)
        <span className="mt-0.5 flex gap-2">
          <input className="h-8 min-w-0 flex-1 si-input px-2 text-xs" inputMode="numeric" value={fid} onChange={(e) => setFid(e.target.value)} placeholder="e.g. 1234" />
          <Btn size="sm" disabled={save.isPending} onClick={() => save.mutate({ fid: fid.trim() ? Number(fid) : null })}>Save</Btn>
        </span>
      </label>
      {save.error && <Notice tone="error">{save.error.message}</Notice>}
      {q.error && <Notice tone="error">{(q.error as Error).message}</Notice>}
    </section>
  );
}
