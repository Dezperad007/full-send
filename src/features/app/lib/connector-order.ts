/** Connect-modal ordering: inside Farcaster the Farcaster wallet is first; elsewhere it is hidden (it can't work). */
export function orderConnectors<T extends { id: string; type?: string }>(connectors: readonly T[], o: { fcHost: boolean; announced: boolean }): T[] {
  const rest = connectors.filter((c) => c.id !== "farcaster" && c.id !== "farcasterMiniApp" && !(o.announced && c.id === "injected"));
  if (!o.fcHost) return rest;
  const fc = connectors.filter((c) => c.id === "farcaster" || c.id === "farcasterMiniApp");
  return [...fc, ...rest];
}
