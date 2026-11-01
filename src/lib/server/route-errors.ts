/** LI.FI error text → short, plain message (never echo long upstream payloads). */
export function friendlyRouteError(msg: string | undefined, status: number): string {
  const m = (msg ?? "").toLowerCase();
  if (m.includes("no available quotes") || m.includes("no route")) return "No route for this amount right now. Try a bigger amount or another coin";
  if (m.includes("invalid") || m.includes("deny list")) return "That coin can't be swapped here";
  if (m.includes("rate limit") || status === 429) return "Quote service is busy. Try again in a moment";
  return msg ? msg.replace(/[^\w .,:'()%$-]/g, "").slice(0, 120) : `No route found (${status})`;
}
