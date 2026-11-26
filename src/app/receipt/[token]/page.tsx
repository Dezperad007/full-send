import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { privateConfig } from "@/config/private-config";
import { publicConfig } from "@/config/public-config";
import { verifyReceipt } from "@/lib/server/receipts";
import { getWalletDataStore } from "@/lib/server/wallet-data-store";
import { publicReceipt } from "@/features/app/lib/receipts";
import type { AddressBookEntry, HistoryEntry } from "@/features/app/lib/types";
import { CHAINS, txUrl } from "@/features/app/lib/chains";
import { fmtUsd } from "@/features/app/lib/format";

export const dynamic = "force-dynamic";
export const robots = { index: false, follow: false };

type Props = { params: Promise<{ token: string }> };

async function load(token: string) {
  const chk = verifyReceipt(privateConfig.linkSecret, token);
  if (!chk.ok) return null;
  const store = await getWalletDataStore();
  if (!store) return null;
  const hit = await store.get(chk.payload.o, "history", chk.payload.id);
  if (!hit?.data || (hit.data as { demo?: boolean }).demo) return null;
  let book: AddressBookEntry[] = [];
  if (chk.payload.names) {
    const all = await store.pull(chk.payload.o, 0);
    book = all.filter((r) => r.kind === "contact" && r.data).map((r) => r.data as unknown as AddressBookEntry);
  }
  return { payload: chk.payload, view: publicReceipt(hit.data as unknown as HistoryEntry, chk.payload.names, book) };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { token } = await params;
  const data = await load(token);
  const title = data ? `Receipt · ${fmtUsd(data.view.totalUsd)}` : "Receipt";
  const desc = data ? `${data.view.mode === "send" ? "Sent" : "Swapped"} ${fmtUsd(data.view.totalUsd)} on Full Send` : "Full Send receipt";
  const img = `${publicConfig.homeUrl}/api/share/image/receipt?t=${encodeURIComponent(token)}&ar=og`;
  return {
    title, description: desc, robots: { index: false, follow: false },
    openGraph: { title, description: desc, images: [{ url: img, width: 1200, height: 630 }], type: "website" },
    twitter: { card: "summary_large_image", title, description: desc, images: [img] },
  };
}

export default async function ReceiptPage({ params }: Props) {
  const { token } = await params;
  const data = await load(token);
  if (!data) notFound();
  const { view } = data;
  return (
    <main className="mx-auto max-w-lg px-4 py-10 text-[var(--si-text)]">
      <p className="si-tele text-[var(--si-dim)]">FULL SEND · RECEIPT</p>
      <h1 className="si-display si-metal mt-2 text-3xl font-black">{view.mode === "send" ? "Sent" : "Swapped"} {fmtUsd(view.totalUsd)}</h1>
      <p className="mt-1 text-sm text-[var(--si-muted)]">{new Date(view.timestamp).toLocaleString()} · {view.batched ? "batched" : "sequential"} · {view.lines.length} line{view.lines.length === 1 ? "" : "s"}</p>
      <p className="mt-3 text-sm">{view.summary}</p>
      <ul className="mt-6 space-y-2">
        {view.lines.map((l, i) => (
          <li key={i} className="rounded-lg border border-[var(--si-line)] bg-[rgba(4,10,24,.35)] p-3 text-sm">
            <p className="font-semibold text-white">{l.label}</p>
            <p className="mt-1 text-[11px] text-[var(--si-dim)]">{CHAINS[l.chain as keyof typeof CHAINS]?.name ?? l.chain} · {l.status}{l.hash ? <> · <a className="text-[var(--si-cyan)] underline" href={txUrl(l.chain as never, l.hash)} target="_blank" rel="noreferrer">tx</a></> : null}</p>
            {l.status === "error" && (l as { error?: string }).error && <p className="mt-1 text-[11px] text-[var(--si-red)]">{(l as { error?: string }).error} {(l as { errorHint?: string }).errorHint ?? ""}</p>}
          </li>
        ))}
      </ul>
      <p className="mt-8 text-[11px] text-[var(--si-dim)]">Onchain data only{data.payload.names ? " (contact names included by the sender)" : ""}. Open <a className="underline" href={publicConfig.homeUrl}>Full Send</a> to send or swap yourself.</p>
    </main>
  );
}
