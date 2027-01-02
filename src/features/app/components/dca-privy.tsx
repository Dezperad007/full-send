"use client";

import { useCreateWallet, useHeadlessDelegatedActions, usePrivy, useSendTransaction, useWallets, type WalletWithMetadata } from "@privy-io/react-auth";

function isPrivyEmbeddedType(t: string | undefined): boolean {
  return t === "privy" || t === "privy-v2";
}

export function useDcaPrivy() {
  const { user, authenticated } = usePrivy();
  const { wallets } = useWallets();
  const { createWallet } = useCreateWallet();
  const { sendTransaction } = useSendTransaction();
  const { delegateWallet, revokeWallets } = useHeadlessDelegatedActions();
  const embedded = wallets.find((w) => isPrivyEmbeddedType(w.walletClientType));
  const embeddedMeta = user?.linkedAccounts.find((a): a is WalletWithMetadata => a.type === "wallet" && isPrivyEmbeddedType(a.walletClientType));
  const delegated = !!embeddedMeta?.delegated;
  const loginIsExternal = Boolean(user?.wallet && !isPrivyEmbeddedType(user.wallet.walletClientType));
  return {
    authenticated,
    embeddedAddress: embedded?.address ?? embeddedMeta?.address ?? null,
    loginIsExternal,
    delegated,
    creatingWallet: authenticated && !embedded && !embeddedMeta,
    ensureWallet: async () => {
      if (embedded || embeddedMeta) return (embedded?.address ?? embeddedMeta?.address)!;
      const created = await createWallet();
      return created.address;
    },
    sendFromEmbedded: async (tx: { chainId: number; to: `0x${string}`; data: `0x${string}`; value?: bigint }) => {
      const address = embedded?.address ?? embeddedMeta?.address;
      if (!address) throw new Error("Full Send wallet is not ready yet");
      const sent = await sendTransaction(
        { chainId: tx.chainId, to: tx.to, data: tx.data, value: tx.value ?? 0n },
        { address },
      );
      return sent.hash;
    },
    grant: async () => {
      const address = embedded?.address ?? embeddedMeta?.address;
      if (!address) throw new Error("Fast DCA needs your Full Send wallet");
      await delegateWallet({ address, chainType: "ethereum" });
    },
    revoke: async () => { await revokeWallets(); },
  };
}
