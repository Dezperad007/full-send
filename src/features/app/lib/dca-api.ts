"use client";

import { api } from "@/features/app/lib/schedule-api";

export type DcaPlanDto = {
  id: string;
  owner: string;
  engine: "cow" | "privy";
  label: string;
  chainId: number;
  sellToken: string;
  sellSymbol: string;
  sellDecimals: number;
  buyToken: string;
  buySymbol: string;
  buyDecimals: number;
  amount: string;
  freq: string;
  maxRuns: number;
  runs: number;
  spent: string;
  capAmount: string;
  slippageBps: number;
  minBuyAmount: string;
  status: string;
  expiresAt: number;
  nextRunAt: number;
  lastTx: string | null;
  lastError: string | null;
  delegated: boolean;
  cowSalt: string | null;
  cowShed: string | null;
  cowOrderHash: string | null;
  cowSetupTx: string | null;
  history?: { id: string; status: string; tx: string | null; error: string | null; at: number }[];
};

export type DcaStatus = { ok: true; cow: boolean; fast: boolean; db: boolean; missing: string[]; message: string };

export async function fetchDcaStatus(): Promise<DcaStatus> {
  const r = await fetch("/api/dca/status", { cache: "no-store" });
  if (!r.ok) throw new Error("Couldn't load DCA status");
  return r.json();
}

export function listDca(address: string) {
  return api<{ plans: DcaPlanDto[]; fast: boolean }>(address, "/api/dca");
}

export function createDca(address: string, body: unknown) {
  return api<{ plan: DcaPlanDto }>(address, "/api/dca", { method: "POST", body: JSON.stringify(body) });
}

export function patchDca(address: string, id: string, action: "pause" | "resume" | "cancel" | "revoke") {
  return api<{ plan: DcaPlanDto }>(address, `/api/dca/${id}`, { method: "PATCH", body: JSON.stringify({ action }) });
}
