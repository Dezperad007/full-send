import Link from "next/link";
import type { Metadata } from "next";
import { formatUnits } from "viem";
import { privateConfig } from "@/config/private-config";
import { miniappUrl, publicConfig } from "@/config/public-config";
import { chainById } from "@/features/app/lib/chains";
import { verifyLink } from "@/lib/server/links";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ token: string }> };

function describe(token: string) {
  const r = verifyLink(privateConfig.linkSecret, token);
  if (!r.ok) return { ok: false as const, reason: r.reason };
  const p = r.payload;
  return {
    ok: true as const,
    p,
    amount: formatUnits(BigInt(p.amt), p.dec),
    chain: chainById(p.chainId)?.name ?? `chain ${p.chainId}`,
    launch: `${miniappUrl}/?pay=${encodeURIComponent(token)}`,
  };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { token } = await params;
  const d = describe(token);
  const title = d.ok ? `${d.p.k === "split" ? "Split" : "Payment request"}: ${d.amount} ${d.p.sym}` : publicConfig.name;
  const path = d.ok ? `/api/share/image/request?t=${encodeURIComponent(token)}` : "/api/share/image/og";
  const image = `${miniappUrl}${path}`;
  const og = `${publicConfig.homeUrl}${path}${path.includes("?") ? "&" : "?"}ar=og`;
  const embed = {
    version: "next",
    imageUrl: image,
    button: {
      title: d.ok ? "Review & pay" : publicConfig.shareButtonTitle,
      action: { type: "launch_miniapp", name: publicConfig.name, url: d.ok ? d.launch : miniappUrl, splashImageUrl: publicConfig.splashImageUrl, splashBackgroundColor: publicConfig.splashBackgroundColor },
    },
  };
  return {
    title,
    description: "Signed Full Send payment link — opens a prefilled send you review before signing.",
    robots: { index: false },
    openGraph: { type: "website", siteName: publicConfig.name, title, images: [{ url: og, width: 1200, height: 630, alt: title, type: "image/png" }] },
    twitter: { card: "summary_large_image", title, images: [{ url: og, alt: title }] },
    other: { "fc:miniapp": JSON.stringify(embed), "fc:frame": JSON.stringify({ ...embed, button: { ...embed.button, action: { ...embed.button.action, type: "launch_frame" } } }) },
  };
}

export default async function RequestLinkPage({ params }: Props) {
  const { token } = await params;
  const d = describe(token);
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 p-6 text-[var(--si-text,#e6f1ff)]">
      <p className="text-[11px] uppercase tracking-[0.3em] text-[var(--si-accent,#7FDCFF)]"><Link href="/" aria-label="Full Send home" className="hover:underline">Full Send</Link> · signed link</p>
      {d.ok ? (
        <>
          <h1 className="text-2xl font-semibold">
            {d.p.k === "split" ? `Your share (1 of ${d.p.n})` : "Payment request"}: {d.amount} {d.p.sym}
          </h1>
          <dl className="space-y-1 text-sm">
            <div><dt className="inline text-[var(--si-muted,#8aa)]">Pay to: </dt><dd className="inline break-all font-mono">{d.p.to}</dd></div>
            <div><dt className="inline text-[var(--si-muted,#8aa)]">Network: </dt><dd className="inline">{d.chain}</dd></div>
            {d.p.memo && <div><dt className="inline text-[var(--si-muted,#8aa)]">Note: </dt><dd className="inline">{d.p.memo}</dd></div>}
            <div><dt className="inline text-[var(--si-muted,#8aa)]">Expires: </dt><dd className="inline">{new Date(d.p.exp * 1000).toUTCString()}</dd></div>
          </dl>
          <p className="text-xs text-[var(--si-muted,#8aa)]">The payee signed this request with the receiving wallet. Opening it only fills in a send — you review and sign it yourself. Only pay people you know.</p>
          <a href={d.launch} className="si-btn inline-block border border-[var(--si-accent,#7FDCFF)] px-4 py-3 text-center font-semibold">Review in Full Send</a>
        </>
      ) : (
        <>
          <h1 className="text-2xl font-semibold">This link can&apos;t be used</h1>
          <p className="text-sm">{{ malformed: "It's incomplete or broken.", tampered: "It was modified after it was created. Don't pay it.", expired: "It has expired. Ask for a new one.", disabled: "Payment links aren't enabled on this deployment." }[d.reason]}</p>
          <a href={publicConfig.homeUrl} className="underline">Open Full Send</a>
        </>
      )}
    </main>
  );
}
