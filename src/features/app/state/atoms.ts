"use client";

import { atom } from "jotai";
import { atomWithStorage } from "jotai/utils";
import type { SmartExec } from "@/features/app/lib/smart-exec";
import {
  SSR_ENVIRONMENT,
  type HostEnvironment,
} from "@/features/app/lib/environment";
import type {
  AddressBookEntry,
  HistoryEntry,
  ResolvedRecipient,
  TransferLine,
} from "@/features/app/lib/types";
import type { ChainKey } from "@/features/app/lib/chains";
import type { PickedToken } from "@/features/app/components/token-picker";
import type { StockPick } from "@/features/app/components/stock-picker";
import type { Cadence } from "@/features/app/lib/schedule";
import type { LocalSchedule } from "@/features/app/lib/schedule-local";

export const environmentAtom = atom<HostEnvironment>(SSR_ENVIRONMENT);
export const environmentReadyAtom = atom(false);

/** Demo mode: read-only sample wallet so anyone can explore the UI. Never signs. */
export const demoModeAtom = atom(false);

/** assetId → amount string */
export const selectionAtom = atom<Record<string, string>>({});

export type Screen =
  | { name: "home" }
  | { name: "send"; prefill?: TransferLine[]; note?: string; schedule?: Cadence | null; fromSchedule?: string; /** Quick send from Contacts: who, without amounts. */ recipients?: ResolvedRecipient[] }
  | { name: "swap"; prefill?: SwapPrefill; note?: string }
  | { name: "trade" }
  | { name: "dca" };

export type SwapPrefill = {
  amounts: Record<string, string>;
  toSymbol?: string;
  toChain?: ChainKey | "same";
  /** Exact target picked on the Trade page / token search (address-pinned, so look-alike symbols can't swap in). */
  toToken?: PickedToken;
  /** Tokenized stock picked on the Trade page. */
  stock?: StockPick;
  /** Solana-only coin picked on the Trade page: bought from the Solana wallet. */
  toMint?: { mint: string; symbol: string };
};

export const screenAtom = atom<Screen>({ name: "home" });
/** Contacts ticked in the Contacts panel (ids) — drives the pinned "Send to N" bar. */
export const contactSelectionAtom = atom<string[]>([]);
export const tabAtom = atom<"portfolio" | "history" | "contacts" | "scheduled">("portfolio");
/** Device-local recurring reminders (never auto-executed). */
export const schedulesAtom = atomWithStorage<LocalSchedule[]>("sendit:schedules", []);
export const chainFilterAtom = atom<import("@/features/app/lib/radar").ChainFilter>("all");
/** Permit2 for regular (EOA) wallets: "once" = approve Permit2 once per token, "exact" = exact approve each time, "off" = classic. */
export const permit2ModeAtom = atomWithStorage<"once" | "exact" | "off">("sendit:permit2:v2", "exact");
export const hideDustAtom = atomWithStorage("sendit:hideDust:v2", false);
/** Show tokens that look like airdropped spam (hidden by default, never deleted). */
export const showSpamAtom = atomWithStorage("sendit:showSpam", false);
/** Include the other wallets verified on your Farcaster account (view-only). */
export const includeLinkedAtom = atomWithStorage("sendit:includeLinked", true);
/** Read-only "watch" view from ?watch=0x… or ?fid=123 — nothing can be signed. */
export const watchAtom = atom<{ address?: `0x${string}`; fid?: number } | null>(null);
/** First-run guide dismissed. */
export const guideSeenAtom = atomWithStorage("sendit:guideSeen", false);

export const addressBookAtom = atomWithStorage<AddressBookEntry[]>(
  "sendit_address_book",
  [],
);
export const historyAtom = atomWithStorage<HistoryEntry[]>(
  "sendit:history:v2",
  [],
);

// ── Privy / smart wallet ─────────────────────────────────────────────
export type PrivyAuth = {
  ready: boolean;
  authenticated: boolean;
  /** Opens Privy's modal. `methods` narrows the options shown. */
  login: (methods?: ("email" | "sms" | "google" | "twitter" | "apple" | "farcaster" | "passkey" | "wallet")[]) => void;
  logout: () => Promise<void>;
  /** e.g. "email: a@b.com" / "google: name" / "wallet" */
  identity: string | null;
  /** True once Privy has an embedded (or linked) wallet for the user. */
  hasWallet: boolean;
  /** v3.38: the user's Privy access token (the server verifies it and opens their synced data — no wallet signature). */
  getToken: () => Promise<string | null>;
};
/** null = Privy not active (no app id, or inside Farcaster / Coinbase Wallet). */
export const privyAuthAtom = atom<PrivyAuth | null>(null);
export const smartWalletAtom = atom<SmartExec | null>(null);
export const onboardingOpenAtom = atom(false);
/** Onboarding step lives in an atom so it survives the provider-tree swap when Privy finishes loading. */
export const onboardingStepAtom = atom<"welcome" | "choose" | "ready">("welcome");
/** Privy boot state: "off" (not used here), "pending" (will load on idle / first tap), "on" (mounted or loading). */
export const privyBootAtom = atom<"off" | "pending" | "on">("off");
export const onboardedAtom = atomWithStorage("sendit:onboarded", false);

/** True only when the Privy stack is mounted AND NEXT_PUBLIC_SOLANA_ENABLED=1 (Solana hooks need PrivyProvider). */
export const solanaReadyAtom = atom(false);
/** The active Solana wallet (Privy/Phantom or the Farcaster host wallet). Signing always shows the wallet's own prompt. */
export type SolSigner = { address: string; kind: "privy" | "farcaster"; signAndSend: (wireBase64: string) => Promise<string> };
export const solanaSignerAtom = atom<SolSigner | null>(null);
export const crewsAtom = atomWithStorage<import("@/features/app/lib/crews").Crew[]>("sendit:crews", []);

/** Privy fiat on-ramp (card / Apple Pay), published by PrivyBridge only when enabled in the Privy dashboard. */
export type FundWalletFn = (address: string, asset: "USDC" | "native-currency") => Promise<void>;
export const fundWalletAtom = atom<FundWalletFn | null>(null);
/** Fund sheet: card / Apple Pay (when available) + free Receive fallback. */
export const fundSheetAtom = atom(false);

/** v3.38: lets small inline hints ask SyncManager to sign in (one wallet signature) for a wallet that has no silent route. */
export const syncActionsAtom = atom<{ enable: () => Promise<boolean> } | null>(null);

/** v3.35 account sync: "off" (no wallet / demo), "needs-signin" (no silent route and not signed yet), "syncing", "synced", "error". */
export type SyncState = { state: "off" | "needs-signin" | "syncing" | "synced" | "error"; at?: number; error?: string };
export const syncStateAtom = atom<SyncState>({ state: "off" });
