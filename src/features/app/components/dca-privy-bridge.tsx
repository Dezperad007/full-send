"use client";

import { DcaPanel } from "@/features/app/components/dca-panel";
import { useDcaPrivy } from "@/features/app/components/dca-privy";
import type { WalletAssets } from "@/features/app/hooks/use-wallet-assets";

export function DcaPrivyBridge({ w }: { w: WalletAssets }) {
  const privy = useDcaPrivy();
  return <DcaPanel w={w} privy={privy} />;
}
