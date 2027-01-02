/** Strip amounts and addresses from a stored plan error so Active plans stay plain. */
export function plainPlanError(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw
    .replace(/0x[a-fA-F0-9]{6,}/g, "")
    .replace(/\b\d{1,3}(?:,\d{3})+(?:\.\d+)?\b/g, "")
    .replace(/\b\d+\.\d+\b/g, "")
    .replace(/\b\d{4,}\b/g, "")
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([,.;:])/g, "$1")
    .trim();
  return (cleaned || "The last run didn't go through.").slice(0, 160);
}

export function fmtPlanNext(ms: number): string | null {
  if (!Number.isFinite(ms) || ms <= 0 || ms >= Number.MAX_SAFE_INTEGER) return null;
  return new Date(ms).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}
