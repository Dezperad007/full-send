/** v3.64 push message shapes. Pure + shared by the server (builds) and tests. Payloads never carry amounts, names or addresses. */
export type PushKind = "due" | "ahead" | "result" | "received" | "test";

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
