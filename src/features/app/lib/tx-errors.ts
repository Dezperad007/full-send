/**
 * v3.58: plain-English explanations for failed or cancelled transactions.
 * Pure — unit tested. Input is any wallet / RPC / route error (or an already-short message);
 * output is a short message plus a suggested fix. Never includes raw calldata or addresses.
 */
export type TxErrorKind =
  | "rejected" | "gas" | "balance" | "slippage" | "allowance" | "expired" | "nonce"
  | "chain" | "unsupported" | "no-route" | "reverted" | "network" | "pending" | "unknown";

export type TxExplanation = { kind: TxErrorKind; message: string; fix: string };

const RULES: { kind: TxErrorKind; re: RegExp; message: string; fix: string }[] = [
  { kind: "rejected", re: /user (rejected|denied|cancel)|rejected the request|request rejected|denied transaction|\b4001\b|cancelled in wallet|user abort/i,
    message: "Cancelled in your wallet — nothing was sent.", fix: "Tap review again when you're ready and approve it in your wallet." },
  { kind: "gas", re: /insufficient funds for (gas|intrinsic)|gas required exceeds|intrinsic gas too low|not enough native token for gas|insufficient funds for transfer|max fee per gas less than block base fee|fee cap/i,
    message: "Not enough of the network's gas coin to pay the fee.", fix: "Add a little ETH (or that network's gas coin) to this wallet, or send a smaller amount, then retry." },
  { kind: "slippage", re: /slippage|too little received|insufficient output|min(imum)? ?(return|out)|return amount is not enough|price (moved|impact)|amountOutMin|INSUFFICIENT_OUTPUT_AMOUNT|K\b.*invariant/i,
    message: "The price moved more than your slippage limit, so the trade was stopped.", fix: "Get a fresh quote, try a smaller amount, or raise slippage slightly (thin coins move fast)." },
  { kind: "allowance", re: /allowance|transfer amount exceeds allowance|ERC20: insufficient allowance|approve|TRANSFER_FROM_FAILED|STF\b|permit/i,
    message: "The app wasn't allowed to move this coin yet (approval missing or too small).", fix: "Review again — the approval step comes first. If you rejected it, approve it this time." },
  { kind: "balance", re: /exceeds balance|insufficient balance|transfer amount exceeds balance|ERC20: transfer amount|not enough (balance|funds)|burn amount exceeds/i,
    message: "Not enough of this coin in the wallet for that amount.", fix: "Refresh balances and lower the amount (leave a little for fees)." },
  { kind: "expired", re: /expired|deadline|quote (is )?(stale|too old)|Transaction too old|EXPIRED/i,
    message: "The quote expired before it was signed.", fix: "Get a fresh quote and sign within a minute." },
  { kind: "nonce", re: /nonce (too low|too high|has already been used)|replacement (transaction )?underpriced|already known|known transaction/i,
    message: "Your wallet has another transaction in the way (nonce clash).", fix: "Wait for pending transactions to finish (or speed up/cancel them in your wallet), then retry." },
  { kind: "chain", re: /chain mismatch|switch(ing)? (the )?(chain|network)|wrong network|does not match the target chain|unrecognized chain|chain ?id/i,
    message: "Your wallet is on a different network.", fix: "Switch your wallet to the network shown in the review, then retry." },
  { kind: "unsupported", re: /unsupported chain|chain (is )?not supported|aren't available on|not available on this network|method not supported|wallet_sendCalls.*not supported|does not support/i,
    message: "That network or action isn't supported by this wallet or route.", fix: "Try another network, or a different wallet." },
  { kind: "no-route", re: /no (available )?(quotes|routes?)|none of the available routes|could not find (token|route)|route(s)? not found|too thin to route/i,
    message: "No safe route was found for this trade.", fix: "Try a smaller or larger amount, another network, or a more liquid coin." },
  { kind: "pending", re: /not confirmed yet|submitted — not confirmed|timed? ?out waiting|transaction receipt.*not found/i,
    message: "Sent, but not confirmed yet.", fix: "Check your wallet activity before retrying so you don't pay twice." },
  { kind: "network", re: /fetch failed|network ?error|failed to fetch|timeout|ECONNRESET|503|502|rate limit|429|service unavailable/i,
    message: "A network or service hiccup interrupted this — nothing was sent.", fix: "Wait a few seconds and retry." },
  { kind: "reverted", re: /revert|execution reverted|bundle reverted|didn't go through|call exception|out of gas/i,
    message: "The network rejected the transaction, so nothing changed (you may still pay the gas fee).", fix: "Get a fresh quote and retry; if it keeps failing, try a smaller amount." },
];

/** Classify an error (Error, viem error, string) into a short message + suggested fix. */
export function explainTxError(e: unknown): TxExplanation {
  const any = e as { shortMessage?: string; message?: string; details?: string; code?: number } | null;
  const raw = typeof e === "string" ? e : [any?.shortMessage, any?.details, any?.message, any?.code === 4001 ? "4001" : ""].filter(Boolean).join(" | ");
  for (const r of RULES) if (r.re.test(raw)) return { kind: r.kind, message: r.message, fix: r.fix };
  const first = (raw || "Something went wrong").split("\n")[0].slice(0, 160);
  return { kind: "unknown", message: first, fix: "Nothing was changed unless your wallet shows a confirmed transaction. Retry, or try a smaller amount." };
}

/** One-line "message — fix" for toasts and notices. */
export function explainLine(e: unknown): string {
  const x = explainTxError(e);
  return `${x.message} ${x.fix}`;
}
