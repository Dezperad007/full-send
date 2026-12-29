"use client";

import { useEffect, useState } from "react";
import { REF_CODE } from "@/features/app/lib/referral-ref";
import { sessionToken } from "@/features/app/lib/schedule-api";

const mem = new Map<string, string>();
const key = (a: string) => `sendit:myref:${a.toLowerCase()}`;

function readCache(address: string): string | null {
  const hit = mem.get(address.toLowerCase());
  if (hit) return hit;
  try {
    const c = sessionStorage.getItem(key(address));
    if (c && REF_CODE.test(c)) { mem.set(address.toLowerCase(), c); return c; }
  } catch { /* private mode */ }
  return null;
}

/** The signed-in wallet's own referral code (for outbound shares). Never displayed. */
export function useMyReferralCode(address?: string | null): string | null {
  const [code, setCode] = useState<string | null>(() => (address ? readCache(address) : null));
  useEffect(() => {
    if (!address) { setCode(null); return; }
    const cached = readCache(address);
    if (cached) { setCode(cached); return; }
    let live = true;
    fetch("/api/referrals", { method: "POST", headers: { "content-type": "application/json", ...(sessionToken(address) ? { authorization: `Bearer ${sessionToken(address)}` } : {}) }, body: JSON.stringify({}) })
      .then((r) => r.ok ? r.json() as Promise<{ code?: string }> : null)
      .then((j) => {
        const c = j?.code && REF_CODE.test(j.code) ? j.code : null;
        if (!c || !live) return;
        mem.set(address.toLowerCase(), c);
        try { sessionStorage.setItem(key(address), c); } catch { /* */ }
        setCode(c);
      })
      .catch(() => undefined);
    return () => { live = false; };
  }, [address]);
  return code;
}
