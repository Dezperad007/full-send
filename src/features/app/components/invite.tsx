"use client";

import { Gift } from "lucide-react";
import { useEffect, useState } from "react";
import { Btn } from "@/features/app/components/ui";
import { ShareSheet } from "@/features/app/components/share-sheet";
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

/** Runs once on every public page (home, /launch, receipts) so a shared ?ref= is not dropped. */
export function ReferralCapture() {
  useEffect(() => { captureReferral(); }, []);
  return null;
}

export function InviteButton({ address }: { address: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Btn className="w-full" variant="ghost" onClick={() => setOpen(true)}><Gift className="size-4" /> Invite friends</Btn>
      {open && <ShareSheet key={address} target={{ kind: "invite" }} onClose={() => setOpen(false)} />}
    </>
  );
}
