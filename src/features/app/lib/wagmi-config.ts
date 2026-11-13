import { clientEnv } from "@/config/client-env";
import { farcasterMiniApp } from "@/features/app/lib/farcaster-connector";
import { createConfig, type CreateConnectorFn } from "wagmi";
import { coinbaseWallet, injected, walletConnect } from "wagmi/connectors";
import type { Transport } from "viem";
import { ALL_CHAINS, VIEM_CHAINS } from "@/features/app/lib/chains";
import { clientTransport } from "@/features/app/lib/rpc";

const wcProjectId = clientEnv.walletConnectProjectId;

function transports(): Record<number, Transport> {
  return Object.fromEntries(
    ALL_CHAINS.map((c) => [c.id, clientTransport(c.key)]),
  );
}

/**
 * wagmi drops any EIP-6963 wallet whose rdns matches a configured connector. The Coinbase SDK connector
 * claims "com.coinbase.wallet", which hid the Coinbase extension behind the SDK row. Clearing rdns
 * lets every announced extension get its own row and icon.
 */
function ownRow(fn: CreateConnectorFn): CreateConnectorFn {
  return ((cfg: Parameters<CreateConnectorFn>[0]) => ({ ...fn(cfg), rdns: undefined })) as CreateConnectorFn;
}

export function createWagmiConfig(appUrl: string) {
  const connectors: CreateConnectorFn[] = [
    farcasterMiniApp(),
    injected({ shimDisconnect: true }),
    ownRow(coinbaseWallet({
      appName: "Full Send",
      appLogoUrl: `${appUrl}/app-logo-v2.png`,
      // "all" = Smart Wallet (passkeys) + Coinbase Wallet extension/mobile
      preference: "all",
    })),
  ];
  if (wcProjectId) {
    connectors.push(
      walletConnect({
        projectId: wcProjectId,
        showQrModal: true,
        metadata: {
          name: "Full Send",
          description: "One tap. Every chain. Full Send.",
          url: appUrl,
          icons: [`${appUrl}/app-logo-v2.png`],
        },
      }),
    );
  }

  return createConfig({
    chains: VIEM_CHAINS,
    connectors,
    ssr: true,
    transports: transports(),
  });
}

export type AppWagmiConfig = ReturnType<typeof createWagmiConfig>;

declare module "wagmi" {
  interface Register {
    config: AppWagmiConfig;
  }
}
