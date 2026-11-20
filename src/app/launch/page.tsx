import type { Metadata } from "next";
import Link from "next/link";
import { miniappUrl, publicConfig } from "@/config/public-config";
import { CHAINS } from "@/features/app/lib/chains";
import { embedButton, launchQuery, launchText, parseLaunch } from "@/features/app/lib/launch";
import { REF_CODE } from "@/features/app/lib/referral-ref";
import { ReferralCapture } from "@/features/app/components/invite";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

async function read(sp: Props["searchParams"]) {
  const raw = await sp;
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(raw)) if (typeof v === "string") q.set(k, v);
  const card = parseLaunch(q);
  const ref = typeof raw.ref === "string" && REF_CODE.test(raw.ref) ? raw.ref : null;
  return { card, qs: launchQuery(card, card.usd !== null, card.nx != null), ref };
}

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const { card, qs, ref } = await read(searchParams);
  const image = `${miniappUrl}/api/share/image/launch?${qs}`;
  const title = launchText(card, card.usd !== null);
  const og = `${publicConfig.homeUrl}/api/share/image/launch?${qs}&ar=og`;
  const embed = {
    version: "next",
    imageUrl: image,
    button: { title: embedButton(card.k), action: { type: "launch_miniapp", name: publicConfig.name, url: ref ? `${miniappUrl}?ref=${ref}` : miniappUrl, splashImageUrl: publicConfig.splashImageUrl, splashBackgroundColor: publicConfig.splashBackgroundColor } },
  };
  return {
    title,
    description: publicConfig.description,
    robots: { index: false },
    openGraph: { type: "website", siteName: publicConfig.name, title, images: [{ url: og, width: 1200, height: 630, alt: title, type: "image/png" }] },
    twitter: { card: "summary_large_image", title, images: [{ url: og, alt: title }] },
    other: { "fc:miniapp": JSON.stringify(embed), "fc:frame": JSON.stringify({ ...embed, button: { ...embed.button, action: { ...embed.button.action, type: "launch_frame" } } }) },
  };
}

export default async function LaunchPage({ searchParams }: Props) {
  const { card, ref } = await read(searchParams);
  const home = ref ? `/?ref=${ref}` : "/";
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 p-6 text-[var(--si-text,#e6f1ff)]">
      <ReferralCapture />
      <p className="text-[11px] uppercase tracking-[0.3em] text-[var(--si-accent,#7FDCFF)]"><Link href={home} aria-label="Full Send home" className="hover:underline">Full Send</Link> · launch</p>
      <h1 className="text-2xl font-semibold">{launchText(card, card.usd !== null)}</h1>
      {card.chains.length > 0 && <p className="text-sm opacity-70">{card.chains.map((c) => CHAINS[c].name).join(" · ")}</p>}
      <Link href={home} className="rounded-xl bg-[linear-gradient(135deg,#BFE0FF,#4C8DFF_40%,#1B3F9A_70%,#7FB7FF)] px-4 py-3 text-center font-semibold text-white shadow-[0_0_24px_rgba(76,141,255,.5)]">{embedButton(card.k)}</Link>
    </main>
  );
}
