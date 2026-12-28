"use client";

import { useHeadlessDelegatedActions, usePrivy, useWallets, type WalletWithMetadata } from "@privy-io/react-auth";

export function useDcaPrivy() {
  const { user, authenticated } = usePrivy();
  const { wallets } = useWallets();
  const { delegateWallet, revokeWallets } = useHeadlessDelegatedActions();
  const embedded = wallets.find((w) => w.walletClientType === "privy");
  const delegated = !!user?.linkedAccounts.find((a): a is WalletWithMetadata => a.type === "wallet" && !!a.delegated);
  return {
    authenticated,
    embeddedAddress: embedded?.address ?? null,
    delegated,
    grant: async () => {
      if (!embedded) throw new Error("Sign in with a Full Send embedded wallet to use Fast DCA");
      await delegateWallet({ address: embedded.address, chainType: "ethereum" });
    },
    revoke: async () => { await revokeWallets(); },
  };
}
