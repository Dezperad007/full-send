import { formatUnits, parseUnits } from "viem";

export function fmtUsd(n: number, opts: { compact?: boolean } = {}): string {
  if (!Number.isFinite(n)) return "$0.00";
  if (opts.compact && Math.abs(n) >= 10_000) {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
      notation: "compact",
      maximumFractionDigits: 2,
    }).format(n);
  }
  if (n > 0 && n < 0.01) return "<$0.01";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 2,
  }).format(n);
}

export function fmtAmount(n: number): string {
  if (!Number.isFinite(n) || n === 0) return "0";
  const a = Math.abs(n);
  if (a < 0.000001) return n.toExponential(2);
  if (a < 1) return n.toLocaleString("en-US", { maximumSignificantDigits: 4 });
  if (a < 10_000) return n.toLocaleString("en-US", { maximumFractionDigits: 4 });
  return n.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

export function shortAddr(a: string, n = 4): string {
  return a.length > 2 * n + 2 ? `${a.slice(0, n + 2)}…${a.slice(-n)}` : a;
}

/** Clamp a user-typed decimal string to the token's decimals. */
export function clampDecimals(value: string, decimals: number): string {
  const v = value.trim().replace(/,/g, "");
  const dot = v.indexOf(".");
  if (dot === -1) return v;
  if (decimals === 0) return v.slice(0, dot);
  return `${v.slice(0, dot) || "0"}.${v.slice(dot + 1).replace(/\./g, "").slice(0, decimals)}`;
}

/** Safe parse to base units; returns null for invalid / non-positive. */
export function toBaseUnits(value: string, decimals: number): bigint | null {
  const clamped = clampDecimals(value, decimals);
  if (!/^\d*\.?\d*$/.test(clamped) || clamped === "" || clamped === ".") return null;
  try {
    const v = parseUnits(clamped, decimals);
    return v > 0n ? v : null;
  } catch {
    return null;
  }
}

export function fromBaseUnits(raw: bigint | string, decimals: number): string {
  return formatUnits(typeof raw === "string" ? BigInt(raw) : raw, decimals);
}

export function isValidAmountInput(v: string): boolean {
  return /^\d*\.?\d*$/.test(v);
}

export function uid(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function errMsg(e: unknown, fallback = "Something went wrong"): string {
  if (!e) return fallback;
  const anyE = e as { shortMessage?: string; message?: string };
  const m = anyE.shortMessage ?? anyE.message ?? fallback;
  if (/user (rejected|denied)|rejected the request|request rejected|4001/i.test(m)) return "Rejected in wallet";
  if (/insufficient funds|exceeds balance|gas required exceeds/i.test(m)) return "Not enough native token for gas";
  if (/chain mismatch|switch(ing)? chain|unrecognized chain/i.test(m)) return "Wallet is on a different network — switch and retry";
  return m.split("\n")[0].slice(0, 160);
}
