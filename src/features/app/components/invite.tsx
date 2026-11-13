"use client";

import { Gift } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Btn } from "@/features/app/components/ui";
import { useShareResult } from "@/features/app/hooks/use-share-result";
import { REF_CODE, storeRef } from "@/features/app/lib/referral-ref";


/** Records an inbound ?ref= once per device (attribution only). */
export function captureReferral() {
  const u = new URL(window.location.href);
  const code = u.searchParams.get("ref");
  if (!code || !REF_CODE.test(code)) return;
  u.searchParams.delete("ref");
  window.history.replaceState(null, "", u.toString());
  if (!storeRef(code)) return; // first touch per device; carried to the server on the next sign-in (v3.46)
  fetch("/api/referrals/click", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code }) }).catch(() => undefined);
}

export function InviteButton({ address }: { address: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const share = useShareResult();
  useEffect(() => setUrl(null), [address]);
  const go = async () => {
    setBusy(true);
    try {
      let link = url;
      if (!link) {
        const r = await fetch("/api/referrals", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ address }) });
        const j = (await r.json().catch(() => ({}))) as { url?: string; error?: string };
        if (!r.ok || !j.url) throw new Error(j.error ?? "Invite links unavailable");
        link = j.url;
        setUrl(link);
      }
      share("Paying a few people, sweeping dust, or crossing chains? Full Send does it in one review and one signature. Here’s my invite:", link);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Invite failed");
    } finally {
      setBusy(false);
    }
  };
  return <Btn className="w-full" variant="ghost" loading={busy} onClick={go}><Gift className="size-4" /> Invite friends</Btn>;
}
