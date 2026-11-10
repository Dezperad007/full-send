import { NextResponse } from "next/server";
import { guard } from "@/lib/server/guard";
import {
  commandRequestSchema,
  intentSchema,
  groundIntent,
  localParse,
  looksScheduled,
  normalizeScheduleJson,
  UNSCHEDULED_WARNING,
  type CommandResponse,
  type Intent,
} from "@/features/app/lib/intent";
import { AiUnavailableError, extractJson, grokText } from "@/lib/server/xai";
import { enforceChainCaps, SEND_CHAINS, SWAP_CHAINS } from "@/features/app/lib/chain-caps";

export const dynamic = "force-dynamic";

const SYSTEM = `You convert a user's natural-language crypto command into a JSON intent for the Full Send wallet app.
Supported chains for sends: ${SEND_CHAINS.map((c) => c.key).join(", ")}. Swaps and cross-chain moves only on: ${SWAP_CHAINS.map((c) => c.key).join(", ")} (via a bridge aggregator). Never put any other chain in a swap, and never use one as a cross-chain "toChain". You NEVER execute anything; the user reviews and confirms every transaction.
Return ONLY a JSON object with this exact shape:
{"action":"send"|"swap"|"unknown",
 "transfers":[{"token":"SYMBOL","chain":"<source chain key>"|null,"amount":{"type":"exact"|"usd"|"percent"|"all","value":number?},"recipient":"0x… | name.eth | @farcasterhandle | contact name","toChain":"<chain the recipient receives on>"|null,"toToken":"SYMBOL"|null}],
 "swaps":[{"token":"SYMBOL","chain":"<source chain>"|null,"amount":{...},"toToken":"SYMBOL","toChain":"<destination chain>"|null}],
 "swapDust":{"maxUsd":number,"toToken":"SYMBOL","chain":...|null}|null,
 "schedule":{"freq":"once"|"daily"|"weekly"|"biweekly"|"monthly"|"custom","weekday":0-6 (0=Sunday)|null,"dayOfMonth":1-31|null,"hour":0-23,"minute":0-59,"every":number|null,"unit":"day"|"week"|null,"startAt":"YYYY-MM-DDTHH:mm" in the user's local time (no zone suffix)|null,"count":number|null}|null,
 "summary":"one short sentence restating exactly what will be prepared",
 "warnings":["short warnings, e.g. ambiguous chain, amount exceeds balance, unknown token"]}
Rules:
- "split X between A and B" => one transfer per recipient with X divided equally.
- "X each to A, B" => one transfer per recipient with amount X.
- "$20" or "20 dollars" => amount.type "usd". "half" => percent 50. "all/max" => type "all".
- "send 10 USDC from base to alice on arbitrum" => chain "base", toChain "arbitrum". toChain null means same chain.
- "consolidate everything into USDC on base" => swaps for every non-dust holding with amount type "all", toToken "USDC", toChain "base".
- If a chain is not stated, pick the chain where the user holds the most value of that token, otherwise null.
- Recipients: keep exactly as written (keep @ for Farcaster handles, keep .eth names). Never invent addresses.
- Use the portfolio to warn if the user lacks the token or the amount looks larger than their balance.
- Scheduled sends ("every friday at 9am", "every other monday", "every 10 days", "monthly on the 31st", "on Dec 1 at 5pm" = once, "for 4 weeks" = count) => action "send" plus "schedule". Times are the user's local time; use "localNow" from the input as the reference for "today", "tomorrow", "friday", "Dec 1" (never a past date), and never add a time zone. "tomorrow at 5pm", "tonight", "on friday" = once with startAt. Multiple recipients share one schedule. Otherwise schedule null. Scheduling only creates a draft the user approves.
- If the command is not a send or swap, action "unknown" with a helpful warning.`;

export async function POST(req: Request) {
  const blocked = await guard(req, "ai-command", 20);
  if (blocked) return blocked;
  const parsed = commandRequestSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }
  const { command, portfolio, contacts } = parsed.data;
  const tz = parsed.data.tz ?? "UTC";
  const now = Date.now();
  const localNow = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", weekday: "long", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(now));
  // A send that reads like "later" but has no usable schedule would otherwise become a send-NOW draft.
  const flag = (intent: Intent): Intent => {
    const past = intent.schedule?.freq === "once" && (intent.schedule.startAt ?? 0) <= now;
    if (intent.action === "send" && (past || (!intent.schedule && looksScheduled(command)))) {
      intent.warnings = [...intent.warnings, past ? "That date/time has already passed — pick a future time before saving the schedule." : UNSCHEDULED_WARNING].slice(0, 5);
    }
    return enforceChainCaps(intent);
  };

  try {
    const text = await grokText({
      system: SYSTEM,
      user: JSON.stringify({ command, localNow, timeZone: tz, portfolio: portfolio.slice(0, 60), contacts }),
      json: true,
    });
    const intent = groundIntent(intentSchema.parse(normalizeScheduleJson(extractJson(text), tz)), command, contacts);
    return NextResponse.json({ intent: flag(intent), source: "grok" } satisfies CommandResponse);
  } catch (e) {
    const intent = localParse(command, { tz, now });
    if (!(e instanceof AiUnavailableError)) {
      intent.warnings = [...intent.warnings, "Grok was unavailable — used the offline parser."].slice(0, 5);
    }
    return NextResponse.json({ intent: flag(intent), source: "local" } satisfies CommandResponse);
  }
}
