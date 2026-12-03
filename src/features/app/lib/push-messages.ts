/** v3.64 push message shapes. Pure + shared by the server (builds) and tests. Payloads never carry amounts, names or addresses. */
export type PushKind = "due" | "ahead" | "result" | "received" | "test" | "landed" | "failed" | "stuck" | "big";

export type PushMessage = {
  title: string;
  body: string;
  url: string;
  kind: PushKind;
  /** Same tag = the newest replaces the older one on the lock screen, so a busy day never stacks. */
  tag: string;
  /** Notification action buttons the service worker shows where supported. */
  actions: Array<{ action: "review" | "snooze"; title: string }>;
  /** Signed, per-device token for the Snooze button (set by the server when it knows the endpoint). */
  snooze?: string;
};

const REVIEW = { action: "review", title: "Review" } as const;
const SNOOZE = { action: "snooze", title: "Snooze 1h" } as const;

export const PUSH_COPY = {
  due: (n: number): PushMessage => ({
    kind: "due", tag: "fs-due", url: "/?tab=scheduled",
    title: "Full Send · payment due",
    body: n === 1 ? "A scheduled payment is ready. Tap to review, then approve it in your wallet." : `${n} scheduled payments are ready. Tap to review, then approve them in your wallet.`,
    actions: [REVIEW, SNOOZE],
  }),
  ahead: (n: number): PushMessage => ({
    kind: "ahead", tag: "fs-ahead", url: "/?tab=scheduled",
    title: "Full Send · coming up",
    body: n === 1 ? "A scheduled payment is due in about an hour. You'll approve it in your wallet." : `${n} scheduled payments are due in about an hour. You'll approve them in your wallet.`,
    actions: [REVIEW],
  }),
  snoozed: (): PushMessage => ({
    kind: "due", tag: "fs-due", url: "/?tab=scheduled",
    title: "Full Send · still waiting",
    body: "Your snoozed payment reminder is back. Tap to review it.", actions: [REVIEW],
  }),
  received: (body: string): PushMessage => ({
    kind: "received", tag: "fs-received", url: "/?tab=history",
    title: "Full Send · funds received", body, actions: [REVIEW],
  }),
  result: (title: string, body: string): PushMessage => ({
    kind: "result", tag: "fs-result", url: "/?tab=scheduled", title, body, actions: [REVIEW],
  }),
  landed: (chain: string, symbol: string | null): PushMessage => ({
    kind: "landed", tag: "fs-landed", url: "/?tab=history",
    title: "Full Send · bridge landed",
    body: symbol ? `Your ${symbol} arrived on ${chain}. Open History to review.` : `Your transfer arrived on ${chain}. Open History to review.`,
    actions: [REVIEW],
  }),
  failed: (kind: "send" | "swap" | "bridge", detail: "failed" | "refunded"): PushMessage => ({
    kind: "failed", tag: "fs-failed", url: "/?tab=history",
    title: detail === "refunded" ? "Full Send · bridge refunded" : kind === "bridge" ? "Full Send · bridge didn't complete" : kind === "swap" ? "Full Send · swap didn't go through" : "Full Send · send didn't go through",
    body: detail === "refunded"
      ? "The bridge came back. Nothing was lost — open History for the details."
      : "It didn't complete. Open History for the plain-English details, then retry if you want.",
    actions: [REVIEW],
  }),
  stuck: (kind: "send" | "swap" | "bridge"): PushMessage => ({
    kind: "stuck", tag: "fs-stuck", url: "/?tab=history",
    title: kind === "bridge" ? "Full Send · bridge still pending" : kind === "swap" ? "Full Send · swap still pending" : "Full Send · send still pending",
    body: "This is taking longer than usual. Open History to check on it.",
    actions: [REVIEW],
  }),
  big: (n: number): PushMessage => ({
    kind: "big", tag: "fs-big", url: "/?tab=history",
    title: "Full Send · big payment",
    body: n === 1 ? "A larger payment just arrived. Open History to review." : `${n} larger payments just arrived. Open History to review.`,
    actions: [REVIEW],
  }),
  test: (): PushMessage => ({
    kind: "test", tag: "fs-test", url: "/", title: "Full Send · alerts are on",
    body: "You'll get a nudge here when a scheduled payment is due. Nothing is ever sent without your review.", actions: [REVIEW],
  }),
} as const;

/** What the service worker receives. `renotify` stays on so a replacement still buzzes once. */
export function toPayload(m: PushMessage, extra?: { snooze?: string }): string {
  const { snooze: _s, ...rest } = m; void _s;
  return JSON.stringify({ ...rest, ...(extra?.snooze ? { snooze: extra.snooze } : {}), v: 2 });
}

/** Only same-origin app paths may be opened from a notification. */
export const safePushUrl = (u: unknown): string => (typeof u === "string" && /^\/(?!\/)[^\s]*$/.test(u) ? u : "/");

/** One lock-screen slot per transaction: later updates (stuck → landed/failed) replace the earlier one. */
export const txPushTag = (hash: string) => `fs-tx-${hash.replace(/^0x/i, "").slice(0, 18)}`;

export function withTxTag(m: PushMessage, hash: string): PushMessage {
  return { ...m, tag: txPushTag(hash) };
}

/** Token symbols allowed in a notification (no addresses or free text). */
export const safeTokenSymbol = (s: unknown): string | null => {
  if (typeof s !== "string") return null;
  const t = s.trim().toUpperCase().slice(0, 12);
  return /^[A-Z][A-Z0-9.-]{0,11}$/.test(t) ? t : null;
};
