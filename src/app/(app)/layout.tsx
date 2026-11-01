import { ProvidersAndInitialization } from "@/features/app/providers-and-initialization";
import type { ReactNode } from "react";

/** Wallet/Privy providers live only under the app route group, so /terms, /privacy, /launch and /r stay lightweight. */
export default function AppLayout({ children }: { children: ReactNode }) {
  return <ProvidersAndInitialization>{children}</ProvidersAndInitialization>;
}
