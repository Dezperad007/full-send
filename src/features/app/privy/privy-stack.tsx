"use client";

import { useEffect, useMemo, useRef, type ReactNode } from "react";
import { useSetAtom } from "jotai";
import { PrivyProvider, useActiveWallet, useCreateWallet, useFundWallet, usePrivy, useWallets } from "@privy-io/react-auth";
import { usePrivyMethods } from "@/features/app/privy/use-privy-methods";
import { SmartWalletsProvider, useSmartWallets } from "@privy-io/react-auth/smart-wallets";
import { WagmiProvider, createConfig } from "@privy-io/wagmi";
import { toSolanaWalletConnectors } from "@privy-io/react-auth/solana";
import { type Address, type Transport } from "viem";
import { base } from "viem/chains";
import { publicConfig } from "@/config/public-config";
import { clientEnv } from "@/config/client-env";
import { clientTransport } from "@/features/app/lib/rpc";
import { ALL_CHAINS, VIEM_CHAINS } from "@/features/app/lib/chains";
import type { AppWagmiConfig } from "@/features/app/lib/wagmi-config";
import { fundWalletAtom, privyAuthAtom, smartWalletAtom, type PrivyAuth } from "@/features/app/state/atoms";
import type { SmartExec } from "@/features/app/lib/smart-exec";
import { smartAccountSuffixPlugin, withSmartAccountSuffix } from "@/features/app/privy/smart-suffix";

/** Public WalletConnect Cloud project id configured in the Privy dashboard (auth.privy.io app config). Not a secret. */
const PRIVY_DASHBOARD_WC_PROJECT_ID = "16e2d7693ebda38efde126d9b2cf223e";

function privyWagmiConfig(): AppWagmiConfig {
  const transports = Object.fromEntries(
    ALL_CHAINS.map((c) => [c.id, clientTransport(c.key)]),
  ) as Record<number, Transport>;
  return createConfig({ chains: VIEM_CHAINS, transports, ssr: true }) as unknown as AppWagmiConfig;
}

function isPrivyEmbeddedType(t: string | undefined): boolean {
  return t === "privy" || t === "privy-v2";
}

/** Publishes Privy auth + the user's smart wallet into app state (jotai). */
function PrivyBridge() {
  const { ready, authenticated, login, logout, user, getAccessToken } = usePrivy();
  const { wallets } = useWallets();
  const { wallet: activeWallet, setActiveWallet } = useActiveWallet();
  const { createWallet } = useCreateWallet();
  const { client, getClientForChain } = useSmartWallets();
  const setAuth = useSetAtom(privyAuthAtom);
  const setSmart = useSetAtom(smartWalletAtom);

  const identity = user
    ? user.email?.address
      ? `email · ${user.email.address}`
      : user.google?.email
        ? `google · ${user.google.email}`
        : user.apple?.email
          ? `apple · ${user.apple.email}`
          : user.farcaster?.username
            ? `farcaster · @${user.farcaster.username}`
            : user.wallet
              ? "wallet"
              : null
    : null;

  useEffect(() => {
    const auth: PrivyAuth = {
      ready,
      authenticated,
      identity,
      hasWallet: wallets.length > 0 || Boolean(user?.wallet),
      login: (methods) => login(methods ? { loginMethods: methods } : undefined),
      logout,
      getToken: () => getAccessToken().catch(() => null),
    };
    setAuth(auth);
  }, [ready, authenticated, identity, wallets.length, user?.wallet, login, logout, getAccessToken, setAuth]);

  const smartAddress = user?.smartWallet?.address as Address | undefined;
  const smartKind = user?.smartWallet?.smartWalletType ?? "smart";
  useEffect(() => {
    // Only embedded-wallet users get a smart account; external wallets keep their own batching (EIP-5792).
    if (!authenticated || !client || !smartAddress) {
      setSmart(null);
      return;
    }
    const exec: SmartExec = {
      address: smartAddress,
      kind: String(smartKind),
      sendCalls: async (chainId, calls) => {
        const c = await getClientForChain({ id: chainId });
        if (!c) throw new Error(`Smart wallet not enabled on chain ${chainId} — add it in the Privy dashboard`);
        // One UserOperation = one signature. Privy shows its own confirmation UI too.
        // Base Builder Code (ERC-8021): Privy's smart-wallet client only takes the suffix from the PrivyProvider plugin below (a caller-supplied
        // dataSuffix is ignored) and puts it at the end of the UserOperation callData. The plugin is scoped: Base only, only during this send.
        return withSmartAccountSuffix(chainId, () => c.sendTransaction({
          calls: calls.map((x) => ({ to: x.to, data: x.data ?? "0x", value: x.value ?? 0n })),
        }));
      },
    };
    setSmart(exec);
  }, [authenticated, client, smartAddress, smartKind, getClientForChain, setSmart]);

  // Card / Apple Pay on-ramp via Privy. Defaults to Base; the user picks the amount in Privy's own UI.
  const { fundWallet } = useFundWallet();
  const { fiat } = usePrivyMethods();
  const setFund = useSetAtom(fundWalletAtom);
  useEffect(() => {
    setFund(() => (fiat
      ? async (address: string, asset: "USDC" | "native-currency") => {
          await fundWallet({ address, options: { chain: base, asset, amount: asset === "USDC" ? "25" : "0.01" } });
        }
      : null));
  }, [fiat, fundWallet, setFund]);

  // Existing sessions signed in with an external wallet never hit createOnLogin.
  // Create the Full Send wallet on demand. createWallet is a no-op UI by default.
  const creating = useRef(false);
  useEffect(() => {
    if (!ready || !authenticated) { creating.current = false; return; }
    const hasEmbedded = wallets.some((w) => isPrivyEmbeddedType(w.walletClientType))
      || user?.linkedAccounts.some((a) => a.type === "wallet" && isPrivyEmbeddedType((a as { walletClientType?: string }).walletClientType));
    if (hasEmbedded || creating.current) return;
    creating.current = true;
    void createWallet().catch(() => { creating.current = false; });
  }, [ready, authenticated, wallets, user?.linkedAccounts, createWallet]);

  // Keep the external wallet active so Home still shows the coins the user signed in with.
  useEffect(() => {
    if (!authenticated) return;
    const loginIsExternal = Boolean(user?.wallet && !isPrivyEmbeddedType(user.wallet.walletClientType));
    if (!loginIsExternal) return;
    const external = wallets.find((w) => w.type === "ethereum" && !isPrivyEmbeddedType(w.walletClientType));
    if (external && activeWallet?.type === "ethereum" && isPrivyEmbeddedType(activeWallet.walletClientType)) setActiveWallet(external);
  }, [authenticated, user?.wallet, wallets, activeWallet, setActiveWallet]);

  useEffect(() => () => {
    setAuth(null);
    setSmart(null);
    setFund(null);
  }, [setAuth, setSmart, setFund]);

  return null;
}

const solanaConnectors = clientEnv.solanaEnabled ? toSolanaWalletConnectors({ shouldAutoConnect: false }) : undefined;

export function PrivyStack({ children, queryProvider }: { children: ReactNode; queryProvider: (c: ReactNode) => ReactNode }) {
  const wagmiConfig = useMemo(privyWagmiConfig, []);
  return (
    <PrivyProvider
      appId={clientEnv.privyAppId}
      clientId={clientEnv.privyClientId || undefined}
      config={{
        loginMethods: ["email", "sms", "google", "twitter", "apple", "farcaster", "passkey", "wallet"],
        appearance: {
          theme: "dark",
          accentColor: "#7FDCFF",
          logo: `${publicConfig.homeUrl}/icons/icon-512.png?v=339`,
          landingHeader: "Full Send",
          loginMessage: "One tap. Every chain. Full Send.",
          showWalletLoginFirst: false,
          walletList: [
            "detected_ethereum_wallets", "coinbase_wallet", "base_account", "metamask", "rainbow",
            ...(clientEnv.solanaEnabled ? (["phantom", "detected_solana_wallets"] as const) : []),
            "wallet_connect",
          ],
          walletChainType: clientEnv.solanaEnabled ? "ethereum-and-solana" : "ethereum-only",
        },
        embeddedWallets: {
          ethereum: { createOnLogin: "all-users" },
          ...(clientEnv.solanaEnabled ? { solana: { createOnLogin: "users-without-wallets" as const } } : {}),
          // Keep Privy's confirm modal: the user always sees and approves what they sign.
          showWalletUIs: true,
        },
        externalWallets: {
          coinbaseWallet: { config: { preference: { options: "all" } } },
          ...(solanaConnectors ? { solana: { connectors: solanaConnectors } } : {}),
        },
        // v3.63: same public WalletConnect id the Privy dashboard serves for this app. Without it Privy first fetches the
        // ~187KB wallet list with its built-in default id, then again once the dashboard config arrives (2 fetches per load).
        walletConnectCloudProjectId: clientEnv.walletConnectProjectId || PRIVY_DASHBOARD_WC_PROJECT_ID,
        defaultChain: base,
        supportedChains: [...VIEM_CHAINS],
        // Base Builder Code for smart-wallet UserOperations (embedded-EOA / wagmi sends are attributed in executor.ts via attributeData).
        plugins: [smartAccountSuffixPlugin],
      }}
    >
      <SmartWalletsProvider>
        {queryProvider(
          <WagmiProvider config={wagmiConfig as never}>
            <PrivyBridge />
            {children}
          </WagmiProvider>,
        )}
      </SmartWalletsProvider>
    </PrivyProvider>
  );
}
