import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { privateConfig } from "@/config/private-config";
import { chainById } from "@/features/app/lib/chains";
import {MAX_SCHEDULE_SECONDS, NEVER, nextRun, spendPermissionDomain, spendPermissionTypes, validatePermission} from "@/features/app/lib/schedule";
import { scheduleCreateSchema } from "@/features/app/lib/schedule-schema";
import { autopayPublicClient, executorChainAllowed, executorChainIds } from "@/lib/server/autopay-chain";
import { guard } from "@/lib/server/guard";
import { getStore, MAX_SCHEDULES_PER_OWNER, publicRow } from "@/lib/server/schedule-store";
import { spenderAddress } from "@/lib/server/schedule-runner";
import { sessionAddress } from "@/lib/server/session";
import { isReservedWallet, validateAutoSendCreate } from "@/features/app/lib/auto-send";
import { privyFastConfigured, livePrivyWallet } from "@/lib/server/privy-wallet";
import { verifyAutoSendPlan } from "@/lib/server/plan-auth";

export const dynamic = "force-dynamic";


async function auth(req: Request) {
  const owner = await sessionAddress(req, privateConfig.sessionSecret);
  if (!owner) return { ok: false, error: NextResponse.json({ error: "Sign in with your wallet to manage schedules" }, { status: 401 }) } as const;
  const store = await getStore();
  if (!store) return { ok: false, error: NextResponse.json({ error: "Schedules aren't configured on this deployment — reminders are kept on this device" }, { status: 503 }) } as const;
  return { ok: true, owner, store } as const;
}

export async function GET(req: Request) {
  const blocked = await guard(req, "schedules", 60);
  if (blocked) return blocked;
  const a = await auth(req);
  if (!a.ok) return a.error;
  const rows = await a.store.list(a.owner);
  return NextResponse.json(
    { schedules: rows.filter((r) => r.status !== "revoked").map(publicRow), spender: spenderAddress(), executor: privateConfig.scheduleExecutorEnabled && !!spenderAddress(), chainIds: executorChainIds() },
    { headers: { "cache-control": "no-store" } },
  );
}

export async function POST(req: Request) {
  const blocked = await guard(req, "schedules-create", 10);
  if (blocked) return blocked;
  const a = await auth(req);
  if (!a.ok) return a.error;
  const p = scheduleCreateSchema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: "Invalid schedule" }, { status: 400 });
  const s = p.data;
  const now = Date.now();
  const nowSec = Math.floor(now / 1000);
  // Test chains (84532) are only ever accepted for Auto-pay on a deployment that explicitly allows them.
  if (!chainById(s.chainId) && !(s.mode === "permission" && executorChainAllowed(s.chainId))) return NextResponse.json({ error: "Unsupported chain" }, { status: 400 });
  if (s.expiresAt <= nowSec || s.expiresAt > nowSec + MAX_SCHEDULE_SECONDS) return NextResponse.json({ error: "Expiry must be within a year" }, { status: 400 });
  if (s.recipient.toLowerCase() === a.owner) return NextResponse.json({ error: "Can't schedule a send to yourself" }, { status: 400 });
  if (s.mode === "delegated") {
    if (isReservedWallet(a.owner) || isReservedWallet(s.recipient)) return NextResponse.json({ error: "This wallet can't be used for Auto-send" }, { status: 400 });
    if (!privyFastConfigured()) return NextResponse.json({ error: "Auto-send isn't enabled on this deployment yet. Save it as a reminder instead." }, { status: 503 });
    const maxRuns = s.maxRuns ?? s.cadence.count ?? (s.cadence.freq === "once" ? 1 : null);
    const err = validateAutoSendCreate({ amount: s.amount, totalCap: s.totalCap ?? "", maxRuns, expiresAt: s.expiresAt, recipient: s.recipient, token: s.token, chainId: s.chainId, delegated: true }, nowSec);
    if (err) return NextResponse.json({ error: err }, { status: 400 });
    if (!s.planAuth) return NextResponse.json({ error: "Approve this Auto-send plan in your wallet first" }, { status: 400 });
    const walletId = await livePrivyWallet().lookupWalletId(a.owner);
    if (!walletId) return NextResponse.json({ error: "Auto-send needs a Full Send wallet created when you sign in" }, { status: 400 });
    const signed = await verifyAutoSendPlan({
      owner: a.owner, chainId: s.chainId, token: s.token, recipient: s.recipient, amount: s.amount,
      totalCap: s.totalCap ?? "", maxRuns: maxRuns ?? 0, expiresAt: s.expiresAt, proof: s.planAuth,
    });
    if (!signed.ok) return NextResponse.json({ error: signed.error }, { status: 401 });
  }
  const firstRun = nextRun(s.cadence, now);
  if (firstRun === NEVER || firstRun > s.expiresAt * 1000) return NextResponse.json({ error: "The first run must be in the future and before the end date" }, { status: 400 });
  const existing = await a.store.list(a.owner);
  if (existing.filter((r) => r.status === "active").length >= MAX_SCHEDULES_PER_OWNER) return NextResponse.json({ error: `Limit ${MAX_SCHEDULES_PER_OWNER} active schedules` }, { status: 400 });

  if (s.mode === "permission") {
    const spender = spenderAddress();
    if (!spender) return NextResponse.json({ error: "Auto-pay isn't enabled on this deployment" }, { status: 503 });
    const err = validatePermission(s, a.owner as `0x${string}`, spender, nowSec);
    if (err) return NextResponse.json({ error: err }, { status: 400 });
    if (!executorChainAllowed(s.chainId)) return NextResponse.json({ error: "Auto-pay isn't enabled on this chain" }, { status: 400 });
    const client = autopayPublicClient(s.chainId);
    const d = s.permission!.data;
    const ok = await client
      ?.verifyTypedData({
        address: d.account as `0x${string}`,
        domain: spendPermissionDomain(s.chainId),
        types: spendPermissionTypes,
        primaryType: "SpendPermission",
        message: { ...d, account: d.account as `0x${string}`, spender: d.spender as `0x${string}`, token: d.token as `0x${string}`, allowance: BigInt(d.allowance), salt: BigInt(d.salt), extraData: d.extraData as `0x${string}` },
        signature: s.permission!.signature as `0x${string}`,
      })
      .catch(() => false);
    if (!ok) return NextResponse.json({ error: "Spend permission signature invalid" }, { status: 400 });
  }

  const id = randomUUID();
  await a.store.insert({
    id, owner: a.owner, mode: s.mode, label: s.label, chainId: s.chainId, token: s.token.toLowerCase(),
    tokenSymbol: s.tokenSymbol, decimals: s.decimals, amount: s.amount, recipient: s.recipient.toLowerCase(),
    recipientLabel: s.recipientLabel, cadence: s.cadence, permission: s.mode === "permission" ? s.permission : null,
    groupId: s.groupId ?? null, groupLabel: s.groupLabel ?? null,
    maxRuns: s.mode === "delegated" ? (s.maxRuns ?? s.cadence.count ?? (s.cadence.freq === "once" ? 1 : null)) : (s.cadence.freq === "once" ? 1 : (s.cadence.count ?? null)),
    totalCap: s.mode === "delegated" ? s.totalCap ?? null : null,
    spent: "0",
    delegated: s.mode === "delegated",
    expiresAt: s.expiresAt, nextRunAt: firstRun,
  });
  return NextResponse.json({ ok: true, id }, { status: 201 });
}
