/**
 * Interprets a /api/swap/status (LI.FI /v1/status) reply for one cross-chain leg.
 * DONE is only "arrived" when LI.FI says COMPLETED on the expected destination chain;
 * REFUNDED / PARTIAL are surfaced instead of being shown as a clean arrival.
 */
export type BridgeStatus = "PENDING" | "DONE" | "PARTIAL" | "REFUNDED" | "FAILED" | "NOT_FOUND" | "UNKNOWN";
export type StatusReply = { status?: string; substatus?: string | null; receivingTx?: string | null; receivingChainId?: number | null } | null;

/** Returns a final status, or null while the leg is still in flight. */
export function interpretBridgeStatus(r: StatusReply, toChainId: number): { status: BridgeStatus; receivingTx?: string } | null {
  if (!r?.status) return null;
  if (r.status === "FAILED") return { status: "FAILED" };
  if (r.status !== "DONE") return null;
  const tx = r.receivingTx && /^0x[0-9a-fA-F]{64}$|^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(r.receivingTx) ? r.receivingTx : undefined;
  if (r.substatus === "REFUNDED") return { status: "REFUNDED", receivingTx: tx };
  if (r.substatus === "PARTIAL") return { status: "PARTIAL", receivingTx: tx };
  // A completion reported on another chain is not our leg landing — keep it out of "arrived".
  if (r.receivingChainId && r.receivingChainId !== toChainId) return { status: "UNKNOWN" };
  return { status: "DONE", receivingTx: tx };
}
