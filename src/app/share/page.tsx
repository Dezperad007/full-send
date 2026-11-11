import { redirect } from "next/navigation";
import { shareTarget } from "@/features/app/lib/cast-share";

export const dynamic = "force-dynamic";

/** Farcaster share extension (manifest castShareUrl): a cast shared to Full Send opens a tip to its author. */
export default async function SharePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  redirect(shareTarget(await searchParams));
}
