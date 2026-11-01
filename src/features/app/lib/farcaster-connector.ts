"use client";
/**
 * Farcaster mini app wallet connector (same behavior as @farcaster/miniapp-wagmi-connector),
 * but the SDK is loaded lazily on first use so it stays out of the first-load bundle.
 */
import { ChainNotConfiguredError, createConnector } from "wagmi";
import { fromHex, getAddress, numberToHex, SwitchChainError, type EIP1193Provider } from "viem";
import { loadFcSdk } from "@/features/app/lib/fc-sdk";

type Listener = (...a: never[]) => void;
type Provider = EIP1193Provider & { on: (e: string, l: Listener) => void; removeListener: (e: string, l: Listener) => void };

export function farcasterMiniApp() {
  let accountsChanged: Listener | undefined;
  let chainChanged: Listener | undefined;
  let disconnect: Listener | undefined;
  return createConnector<Provider>((config) => ({
    id: "farcaster",
    name: "Farcaster",
    rdns: "xyz.farcaster.MiniAppWallet",
    type: "farcasterMiniApp",
    async connect({ chainId }: { chainId?: number } = {}) {
      const provider = await this.getProvider();
      const accounts = (await provider.request({ method: "eth_requestAccounts" })) as string[];
      let target = chainId;
      if (!target) {
        const state = ((await config.storage?.getItem("state")) ?? {}) as { chainId?: number };
        target = config.chains.some((x) => x.id === state.chainId) ? state.chainId : config.chains[0]?.id;
      }
      if (!target) throw new Error("No chains found on connector.");
      if (!accountsChanged) { accountsChanged = this.onAccountsChanged.bind(this) as Listener; provider.on("accountsChanged", accountsChanged); }
      if (!chainChanged) { chainChanged = this.onChainChanged.bind(this) as Listener; provider.on("chainChanged", chainChanged); }
      if (!disconnect) { disconnect = this.onDisconnect.bind(this) as Listener; provider.on("disconnect", disconnect); }
      let current = await this.getChainId();
      if (current !== target) current = (await this.switchChain!({ chainId: target })).id;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- wagmi's generic return type
      return { accounts: accounts.map((x) => getAddress(x)), chainId: current } as any;
    },
    async disconnect() {
      const provider = await this.getProvider();
      if (accountsChanged) provider.removeListener("accountsChanged", accountsChanged);
      if (chainChanged) provider.removeListener("chainChanged", chainChanged);
      if (disconnect) provider.removeListener("disconnect", disconnect);
      accountsChanged = chainChanged = disconnect = undefined;
    },
    async getAccounts() {
      const provider = await this.getProvider();
      return ((await provider.request({ method: "eth_accounts" })) as string[]).map((x) => getAddress(x));
    },
    async getChainId() {
      const provider = await this.getProvider();
      return fromHex((await provider.request({ method: "eth_chainId" })) as `0x${string}`, "number");
    },
    async isAuthorized() {
      try { return (await this.getAccounts()).length > 0; } catch { return false; }
    },
    async switchChain({ chainId }) {
      const provider = await this.getProvider();
      const chain = config.chains.find((x) => x.id === chainId);
      if (!chain) throw new SwitchChainError(new ChainNotConfiguredError());
      await provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId: numberToHex(chainId) }] });
      config.emitter.emit("change", { chainId });
      return chain;
    },
    onAccountsChanged(accounts) {
      if (accounts.length === 0) this.onDisconnect();
      else config.emitter.emit("change", { accounts: accounts.map((x) => getAddress(x)) });
    },
    onChainChanged(chain) {
      config.emitter.emit("change", { chainId: Number(chain) });
    },
    async onDisconnect() {
      config.emitter.emit("disconnect");
    },
    async getProvider() {
      const sdk = await loadFcSdk();
      const p = await sdk.wallet.getEthereumProvider?.().catch(() => undefined);
      return (p ?? sdk.wallet.ethProvider) as unknown as Provider;
    },
  }));
}
