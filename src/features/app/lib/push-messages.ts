/** Push message shapes. Pure + shared by the server (builds) and tests. Payloads never carry amounts, names or addresses. */
export type PushKind =
  | "due" | "ahead" | "result" | "received" | "test" | "landed" | "failed" | "stuck" | "big"
  | "dca" | "autosend" | "confirmed" | "earn" | "waiting";

export type NotifyIcon = "dca" | "autosend" | "reminder" | "received" | "bridge" | "problem" | "success" | "app";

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
  icon?: string;
  image?: string;
};

const REVIEW = { action: "review", title: "Review" } as const;
const SNOOZE = { action: "snooze", title: "Snooze 1h" } as const;

export const NOTIFY_ICON: Record<NotifyIcon, string> = {
  dca: "/icons/notify-dca.png",
  autosend: "/icons/notify-autosend.png",
  reminder: "/icons/notify-reminder.png",
  received: "/icons/notify-received.png",
  bridge: "/icons/notify-bridge.png",
  problem: "/icons/notify-problem.png",
  success: "/icons/notify-success.png",
  app: "/icons/icon-192.png",
};

export const NOTIFY_HERO = {
  dcaDone: "/icons/notify-hero-dca-done.png",
  cap: "/icons/notify-hero-cap.png",
  problem: "/icons/notify-hero-problem.png",
} as const;

const withArt = (m: Omit<PushMessage, "icon"> & { icon: NotifyIcon; image?: string }): PushMessage => ({
  ...m,
  icon: NOTIFY_ICON[m.icon] ?? NOTIFY_ICON.app,
});

export const PUSH_COPY = {
  due: (n: number): PushMessage => withArt({
    kind: "due", tag: "fs-due", url: "/?tab=scheduled", icon: "reminder",
    title: "Full Send · payment due",
    body: n === 1 ? "A scheduled payment is ready. Tap to review, then approve it in your wallet." : `${n} scheduled payments are ready. Tap to review, then approve them in your wallet.`,
    actions: [REVIEW, SNOOZE],
  }),
  ahead: (n: number): PushMessage => withArt({
    kind: "ahead", tag: "fs-ahead", url: "/?tab=scheduled", icon: "reminder",
    title: "Full Send · coming up",
    body: n === 1 ? "A scheduled payment is due in about an hour. You'll approve it in your wallet." : `${n} scheduled payments are due in about an hour. You'll approve them in your wallet.`,
    actions: [REVIEW],
  }),
  snoozed: (): PushMessage => withArt({
    kind: "due", tag: "fs-due", url: "/?tab=scheduled", icon: "reminder",
    title: "Full Send · still waiting",
    body: "Your snoozed payment reminder is back. Tap to review it.", actions: [REVIEW],
  }),
  waiting: (): PushMessage => withArt({
    kind: "waiting", tag: "fs-waiting", url: "/?tab=scheduled", icon: "reminder",
    title: "Full Send · still waiting",
    body: "A scheduled payment is still waiting for your review. Tap to open Plans.", actions: [REVIEW],
  }),
  received: (n = 1): PushMessage => withArt({
    kind: "received", tag: "fs-received", url: "/?tab=history", icon: "received",
    title: "Full Send · funds received",
    body: n === 1 ? "Funds arrived in your wallet. Open Full Send to review." : "Several payments arrived in your wallet. Open Full Send to review.",
    actions: [REVIEW],
  }),
  result: (title: string, body: string): PushMessage => withArt({
    kind: "result", tag: "fs-result", url: "/?tab=scheduled", icon: "autosend", title, body, actions: [REVIEW],
  }),
  landed: (chain: string, symbol: string | null): PushMessage => withArt({
    kind: "landed", tag: "fs-landed", url: "/?tab=history", icon: "bridge",
    title: "Full Send · bridge landed",
    body: symbol ? `Your ${symbol} arrived on ${chain}. Open History to review.` : `Your transfer arrived on ${chain}. Open History to review.`,
    actions: [REVIEW],
  }),
  failed: (kind: "send" | "swap" | "bridge", detail: "failed" | "refunded"): PushMessage => withArt({
    kind: "failed", tag: "fs-failed", url: "/?tab=history", icon: "problem", image: NOTIFY_HERO.problem,
    title: detail === "refunded" ? "Full Send · bridge refunded" : kind === "bridge" ? "Full Send · bridge didn't complete" : kind === "swap" ? "Full Send · swap didn't go through" : "Full Send · send didn't go through",
    body: detail === "refunded"
      ? "The bridge came back. Nothing was lost — open History for the details."
      : "It didn't complete. Open History for the plain-English details, then retry if you want.",
    actions: [REVIEW],
  }),
  stuck: (kind: "send" | "swap" | "bridge"): PushMessage => withArt({
    kind: "stuck", tag: "fs-stuck", url: "/?tab=history", icon: "problem", image: NOTIFY_HERO.problem,
    title: kind === "bridge" ? "Full Send · bridge still pending" : kind === "swap" ? "Full Send · swap still pending" : "Full Send · send still pending",
    body: "This is taking longer than usual. Open History to check on it.",
    actions: [REVIEW],
  }),
  confirmed: (kind: "send" | "swap" | "bridge"): PushMessage => withArt({
    kind: "confirmed", tag: "fs-confirmed", url: "/?tab=history", icon: "success",
    title: kind === "bridge" ? "Full Send · bridge confirmed" : kind === "swap" ? "Full Send · swap confirmed" : "Full Send · send confirmed",
    body: "It went through. Open History if you want the details.",
    actions: [REVIEW],
  }),
  earn: (mode: "deposit" | "withdraw"): PushMessage => withArt({
    kind: "earn", tag: "fs-earn", url: "/?tab=history", icon: "success",
    title: mode === "withdraw" ? "Full Send · Earn withdraw confirmed" : "Full Send · Earn deposit confirmed",
    body: "Open History if you want the details.",
    actions: [REVIEW],
  }),
  big: (n: number): PushMessage => withArt({
    kind: "big", tag: "fs-big", url: "/?tab=history", icon: "received",
    title: "Full Send · big payment",
    body: n === 1 ? "A larger payment just arrived. Open History to review." : `${n} larger payments just arrived. Open History to review.`,
    actions: [REVIEW],
  }),
  test: (): PushMessage => withArt({
    kind: "test", tag: "fs-test", url: "/", icon: "app", title: "Full Send · alerts are on",
    body: "You'll get a nudge here when a scheduled payment is due. Nothing is ever sent without your review.", actions: [REVIEW],
  }),
  dcaFailed: (): PushMessage => withArt({
    kind: "dca", tag: "fs-dca", url: "/?go=dca", icon: "problem", image: NOTIFY_HERO.problem,
    title: "Full Send · DCA buy failed",
    body: "A planned buy didn't go through. Open Auto DCA to review.", actions: [REVIEW],
  }),
  dcaDigest: (): PushMessage => withArt({
    kind: "dca", tag: "fs-dca-digest", url: "/?go=dca", icon: "dca",
    title: "Full Send · DCA update",
    body: "Your DCA plan made new buys. Open Auto DCA to review.", actions: [REVIEW],
  }),
  dcaFinished: (): PushMessage => withArt({
    kind: "dca", tag: "fs-dca-done", url: "/?go=dca", icon: "success", image: NOTIFY_HERO.dcaDone,
    title: "Full Send · DCA plan finished",
    body: "This plan has completed its buys. Open Auto DCA to review.", actions: [REVIEW],
  }),
  dcaCap: (): PushMessage => withArt({
    kind: "dca", tag: "fs-dca-cap", url: "/?go=dca", icon: "problem", image: NOTIFY_HERO.cap,
    title: "Full Send · DCA cap reached",
    body: "This plan hit its spending cap and stopped. Open Auto DCA to review.", actions: [REVIEW],
  }),
  dcaExpired: (): PushMessage => withArt({
    kind: "dca", tag: "fs-dca-exp", url: "/?go=dca", icon: "dca",
    title: "Full Send · DCA plan expired",
    body: "This plan reached its end date. Open Auto DCA to review.", actions: [REVIEW],
  }),
  dcaPaused: (): PushMessage => withArt({
    kind: "dca", tag: "fs-dca-pause", url: "/?go=dca", icon: "dca",
    title: "Full Send · DCA paused",
    body: "This plan is paused. Open Auto DCA when you want to resume.", actions: [REVIEW],
  }),
  dcaRevoked: (): PushMessage => withArt({
    kind: "dca", tag: "fs-dca-rev", url: "/?go=dca", icon: "problem",
    title: "Full Send · DCA permission revoked",
    body: "Fast DCA can no longer place buys. Open Auto DCA to review.", actions: [REVIEW],
  }),
  cowFilled: (): PushMessage => withArt({
    kind: "dca", tag: "fs-cow-digest", url: "/?go=dca", icon: "dca",
    title: "Full Send · DCA update",
    body: "Your DCA plan made new buys. Open Auto DCA to review.", actions: [REVIEW],
  }),
  cowCompleted: (): PushMessage => withArt({
    kind: "dca", tag: "fs-cow-done", url: "/?go=dca", icon: "success", image: NOTIFY_HERO.dcaDone,
    title: "Full Send · DCA plan finished",
    body: "This plan has completed its buys. Open Auto DCA to review.", actions: [REVIEW],
  }),
  cowCancelled: (): PushMessage => withArt({
    kind: "dca", tag: "fs-cow-cancel", url: "/?go=dca", icon: "dca",
    title: "Full Send · DCA cancelled",
    body: "This plan was cancelled. Open Auto DCA to review.", actions: [REVIEW],
  }),
  cowExpired: (): PushMessage => withArt({
    kind: "dca", tag: "fs-cow-exp", url: "/?go=dca", icon: "dca",
    title: "Full Send · DCA plan expired",
    body: "This plan reached its end date. Open Auto DCA to review.", actions: [REVIEW],
  }),
  autoSendExecuted: (): PushMessage => withArt({
    kind: "autosend", tag: "fs-as-ok", url: "/?tab=scheduled", icon: "autosend",
    title: "Full Send · Auto-send ran",
    body: "A scheduled payment was sent. Open Plans to review.", actions: [REVIEW],
  }),
  autoSendFailed: (): PushMessage => withArt({
    kind: "autosend", tag: "fs-as-fail", url: "/?tab=scheduled", icon: "problem", image: NOTIFY_HERO.problem,
    title: "Full Send · Auto-send failed",
    body: "A scheduled payment couldn't run. Nothing extra was sent. Open Plans to review.", actions: [REVIEW],
  }),
  autoSendCap: (): PushMessage => withArt({
    kind: "autosend", tag: "fs-as-cap", url: "/?tab=scheduled", icon: "problem", image: NOTIFY_HERO.cap,
    title: "Full Send · Auto-send cap reached",
    body: "This schedule hit its spending cap and stopped. Open Plans to review.", actions: [REVIEW],
  }),
  autoSendMax: (): PushMessage => withArt({
    kind: "autosend", tag: "fs-as-max", url: "/?tab=scheduled", icon: "success",
    title: "Full Send · Auto-send finished",
    body: "This schedule reached its max sends. Open Plans to review.", actions: [REVIEW],
  }),
  autoSendExpired: (): PushMessage => withArt({
    kind: "autosend", tag: "fs-as-exp", url: "/?tab=scheduled", icon: "autosend",
    title: "Full Send · Auto-send expired",
    body: "This schedule reached its end date. Open Plans to review.", actions: [REVIEW],
  }),
  autoSendStopped: (): PushMessage => withArt({
    kind: "autosend", tag: "fs-as-stop", url: "/?tab=scheduled", icon: "problem",
    title: "Full Send · Auto-send stopped",
    body: "Automatic sends are off for this schedule. Open Plans to review.", actions: [REVIEW],
  }),
} as const;

/** What the service worker receives. `renotify` stays on so a replacement still buzzes once. */
export function toPayload(m: PushMessage, extra?: { snooze?: string }): string {
  const { snooze: _s, ...rest } = m; void _s;
  return JSON.stringify({ ...rest, ...(extra?.snooze ? { snooze: extra.snooze } : {}), v: 2 });
}

/** Only same-origin app paths may be opened from a notification. */
export const safePushUrl = (u: unknown): string => (typeof u === "string" && /^\/(?!\/)[^\s]*$/.test(u) ? u : "/");

/** Same-origin notification art only. */
export const safeNotifyAsset = (u: unknown, fallback: string): string =>
  typeof u === "string" && /^\/icons\/[A-Za-z0-9._-]+\.png$/.test(u) ? u : fallback;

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

const TOKEN_AMT = /\d[\d,.]*\s*(?:USDC|USDT|DAI|USDS|USDE|EURC|PYUSD|ETH|WETH|BTC|WBTC|CBBTC|SOL)\b/i;

/** True when a lock-screen string leaks an amount, dollar value, or address. */
export function notificationHasSensitiveText(s: string): boolean {
  return /0x[0-9a-fA-F]{6,}/.test(s) || /\$\s*\d/.test(s) || TOKEN_AMT.test(s);
}

export function allPushCopySamples(): PushMessage[] {
  return [
    PUSH_COPY.due(1), PUSH_COPY.due(3), PUSH_COPY.ahead(1), PUSH_COPY.ahead(2), PUSH_COPY.snoozed(), PUSH_COPY.waiting(),
    PUSH_COPY.received(1), PUSH_COPY.received(2), PUSH_COPY.result("Full Send · Auto-pay sent", "A scheduled payment was sent."),
    PUSH_COPY.landed("Base", "USDC"), PUSH_COPY.landed("Base", null), PUSH_COPY.failed("send", "failed"), PUSH_COPY.failed("swap", "failed"),
    PUSH_COPY.failed("bridge", "failed"), PUSH_COPY.failed("bridge", "refunded"), PUSH_COPY.stuck("send"), PUSH_COPY.stuck("swap"),
    PUSH_COPY.stuck("bridge"), PUSH_COPY.confirmed("send"), PUSH_COPY.confirmed("swap"), PUSH_COPY.confirmed("bridge"),
    PUSH_COPY.earn("deposit"), PUSH_COPY.earn("withdraw"), PUSH_COPY.big(1), PUSH_COPY.big(2), PUSH_COPY.test(),
    PUSH_COPY.dcaFailed(), PUSH_COPY.dcaDigest(), PUSH_COPY.dcaFinished(), PUSH_COPY.dcaCap(), PUSH_COPY.dcaExpired(),
    PUSH_COPY.dcaPaused(), PUSH_COPY.dcaRevoked(), PUSH_COPY.cowFilled(), PUSH_COPY.cowCompleted(), PUSH_COPY.cowCancelled(),
    PUSH_COPY.cowExpired(), PUSH_COPY.autoSendExecuted(), PUSH_COPY.autoSendFailed(), PUSH_COPY.autoSendCap(),
    PUSH_COPY.autoSendMax(), PUSH_COPY.autoSendExpired(), PUSH_COPY.autoSendStopped(),
  ];
}
