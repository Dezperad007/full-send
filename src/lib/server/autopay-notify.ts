import type { RunReport } from "@/lib/server/schedule-runner";

/** One message per wallet for this cron tick. Deliberately generic: no amounts, addresses or names in a lock-screen push. */
export function autopayMessages(report: RunReport[]): Map<string, { title: string; body: string; url: string }> {
  const per = new Map<string, { ok: number; failed: number; revoked: number }>();
  for (const r of report) {
    if (!r.owner || !r.event) continue;
    const c = per.get(r.owner) ?? { ok: 0, failed: 0, revoked: 0 };
    if (r.event.status === "executed") c.ok++;
    else if (r.event.status === "revoked") c.revoked++;
    else c.failed++;
    per.set(r.owner, c);
  }
  const out = new Map<string, { title: string; body: string; url: string }>();
  for (const [o, c] of per) {
    const parts: string[] = [];
    if (c.ok) parts.push(`${c.ok} Auto-pay payment${c.ok === 1 ? "" : "s"} sent`);
    if (c.failed) parts.push(`${c.failed} couldn't run — nothing was lost, open Full Send to review`);
    if (c.revoked) parts.push(`${c.revoked} stopped because the permission was revoked`);
    out.set(o, { title: c.failed || c.revoked ? "Full Send · Auto-pay needs a look" : "Full Send · Auto-pay sent", body: parts.join(" · ") + ".", url: "/?tab=scheduled" });
  }
  return out;
}
