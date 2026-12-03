/** v3.66 usage helpers (pure). Daily buckets are America/New_York. Payloads never carry addresses or IPs. */
export const USAGE_TZ = "America/New_York";
export const USAGE_METRICS = [
  "pwa_install",
  "app_open_standalone",
  "first_send",
  "sends_success",
  "bridges_landed",
  "signins_daily_unique",
] as const;
export type UsageMetric = (typeof USAGE_METRICS)[number];
export const CLIENT_USAGE_METRICS = ["pwa_install", "app_open_standalone"] as const;
export type ClientUsageMetric = (typeof CLIENT_USAGE_METRICS)[number];

const LIFETIME_DAY = "1970-01-01";
export const usageLifetimeDay = () => LIFETIME_DAY;

/** Calendar date in America/New_York as YYYY-MM-DD. */
export function usageDay(now = Date.now(), tz = USAGE_TZ): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(now));
  } catch {
    return new Date(now).toISOString().slice(0, 10);
  }
}

export function isClientMetric(m: string): m is ClientUsageMetric {
  return (CLIENT_USAGE_METRICS as readonly string[]).includes(m);
}
export function isUsageMetric(m: string): m is UsageMetric {
  return (USAGE_METRICS as readonly string[]).includes(m);
}

export type UsageSuccess = { kind: "send" | "bridge"; txHash: string };

/** Pull successful (non-demo) send/swap/bridge legs out of synced history records. */
export function successesFromHistory(records: Array<{ kind: string; data: Record<string, unknown> | null }>): UsageSuccess[] {
  const out: UsageSuccess[] = [];
  for (const r of records) {
    if (r.kind !== "history" || !r.data || r.data.demo === true || r.data.demo === "true") continue;
    const lines = Array.isArray(r.data.lines) ? r.data.lines : [];
    for (const raw of lines) {
      if (!raw || typeof raw !== "object") continue;
      const l = raw as Record<string, unknown>;
      const hash = typeof l.hash === "string" ? l.hash : "";
      if (!hash || l.status !== "success") continue;
      const lineKind = typeof l.kind === "string" ? l.kind : "";
      const isBridge = lineKind === "bridge" || !!l.bridge || l.bridgeStatus === "DONE";
      if (lineKind === "approve" || lineKind === "fee") continue;
      if (isBridge && l.bridgeStatus && l.bridgeStatus !== "DONE") continue;
      out.push({ kind: isBridge && l.bridgeStatus === "DONE" ? "bridge" : "send", txHash: hash });
    }
  }
  return out;
}
