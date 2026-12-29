import type { Metadata } from "next";
import Link from "next/link";
import { LEGAL_CONTACT, LegalPage, Section } from "@/features/legal/legal-page";

export const metadata: Metadata = { title: "Terms of Service · Full Send", description: "The simple rules for using Full Send.", alternates: { canonical: "/terms" } };

export default function TermsPage() {
  return (
    <LegalPage title="Terms of Service" intro={<p>These terms are the rules for using Full Send (“we”, “us”), a website and Farcaster mini app for viewing, sending, swapping and earning with crypto. By using Full Send you agree to them. If you don’t agree, please don’t use it.</p>}>
      <Section n={1} title="What Full Send is (and isn’t)">
        <p>Full Send is a <strong>non‑custodial</strong> interface. We never hold your funds or your private keys, and we can’t move, freeze or recover your assets. Every transfer, swap, deposit or withdrawal is shown on a review screen first and only happens when <strong>you sign it in your own wallet</strong>.</p>
        <p>We are not a bank, broker, exchange, money transmitter or financial adviser. Nothing in the app, including Grok AI suggestions, insights or vault yields, is financial, investment, tax or legal advice.</p>
      </Section>
      <Section n={2} title="Who can use it">
        <ul>
          <li>You must be at least 18 years old.</li>
          <li>You must not be on any sanctions list or located in, or a resident of, a country or region under comprehensive sanctions, and using Full Send must be legal where you are.</li>
          <li>You are responsible for following the laws and paying the taxes that apply to you.</li>
        </ul>
      </Section>
      <Section n={3} title="Wallets and sign‑in">
        <p>Sign‑in and app‑created wallets are provided by <strong>Privy</strong> (email, SMS, Google, or connecting a wallet you already have). External wallets (Coinbase Wallet, MetaMask, Rabby, Rainbow, WalletConnect and others) are run by their own providers. Keep your login, devices and recovery details safe. If you lose access, we can’t restore it for you.</p>
      </Section>
      <Section n={4} title="Third‑party services">
        <p>Full Send connects you to services we don’t control, each with its own terms and fees:</p>
        <ul>
          <li><strong>Buying crypto</strong> (card, Apple Pay or exchange) is handled by MoonPay or Coinbase through Privy. Their terms, identity checks and fees apply.</li>
          <li><strong>Swaps and bridges</strong> are routed by LI.FI (EVM chains) and Jupiter (Solana), using third‑party DEXs and bridges.</li>
          <li><strong>Auto DCA</strong> places recurring buys. Standard plans use CoW Protocol TWAP after you sign. Fast DCA, if you opt in, lets Full Send place only the buys you approved, within the caps you set. Full Send never sees your private key. Spending is never unlimited. You can pause, cancel, or revoke. Prices can move; a buy can fail or fill at a worse price within your slippage limit.</li>
          <li><strong>Earn</strong> deposits go into independent third‑party protocols you pick in the app (Morpho vaults and Aave v3 on Base, including a Privy Earn vault). Each has its own terms.</li>
          <li>Prices and token data come from sources such as CoinGecko and DexScreener and may be delayed or wrong.</li>
        </ul>
        <p>We aren’t responsible for these services, their availability, or losses they cause.</p>
      </Section>
      <Section n={5} title="Earn">
        <p>Earn lets you deposit supported assets (such as USDC or WETH) into an independent, third‑party yield protocol you choose, including Morpho vaults and Aave v3 on Base. The yield comes from that protocol, not from Full Send. <strong>Yield is not guaranteed</strong>: rates change, and smart‑contract bugs, protocol failures, curator decisions, liquidations (if you also borrow on Aave from the same wallet) or low liquidity can delay withdrawals or cause a partial or total loss. Deposits are not bank deposits and are not insured. For the Privy Earn option, Full Send may receive a <strong>performance fee</strong> of part of the yield (shown in the app when available). Direct deposits to Morpho or Aave do not include an app performance fee. You can withdraw at any time, subject to that protocol’s liquidity. You review and confirm every deposit or withdrawal in your wallet.</p>
      </Section>
      <Section n={6} title="Fees">
        <ul>
          <li><strong>Network (gas) fees</strong> go to blockchain validators, not to us. Some transactions may be gas‑sponsored.</li>
          <li><strong>Route fees</strong> from DEXs, bridges and aggregators are shown on the review screen before you sign. Full Send may add a small integrator fee to swaps, which is included in the fees shown.</li>
          <li><strong>Earn performance fee</strong>: a share of the yield on the Privy Earn option only, as described above. Direct Morpho or Aave deposits have no Full Send performance fee.</li>
          <li>On‑ramp providers charge their own fees.</li>
        </ul>
      </Section>
      <Section n={7} title="Risks you accept">
        <ul>
          <li><strong>Transactions are irreversible.</strong> Crypto sent to a wrong address or the wrong network usually can’t be recovered.</li>
          <li><strong>Smart‑contract and protocol risk</strong>: code can have bugs or be exploited.</li>
          <li><strong>Bridge risk</strong>: cross‑chain transfers can be delayed, fail or be hacked.</li>
          <li><strong>Token and scam risk</strong>: anyone can create a token. Look‑alike, honeypot and worthless tokens exist. A “verified” badge or listing is not an endorsement.</li>
          <li><strong>Market risk</strong>: prices can drop fast, and stablecoins can lose their peg.</li>
          <li>Tokenized stocks and other assets shown in the app are issued by third parties and may not be available everywhere.</li>
        </ul>
      </Section>
      <Section n={8} title="Scheduled sends, requests and sharing">
        <p>Plans (scheduled or recurring sends) either remind you to sign each payment or, if you choose, use a spend permission that you sign and can revoke at any time. Payment request links, invites and share cards are created by you. Check every recipient and amount before you sign.</p>
      </Section>
      <Section n={9} title="Your responsibilities">
        <ul>
          <li>Check every address, amount, network and fee before signing.</li>
          <li>Don’t use Full Send for anything illegal, including fraud, money laundering, sanctions evasion or scams.</li>
          <li>Don’t attack, overload, scrape or reverse‑engineer the service or get around rate limits.</li>
        </ul>
      </Section>
      <Section n={10} title="No warranty">
        <p>Full Send is provided <strong>“as is” and “as available”</strong>, without warranties of any kind. We don’t promise it will be error‑free, always online, or that data shown (balances, prices, APYs, quotes) is accurate.</p>
      </Section>
      <Section n={11} title="Limitation of liability">
        <p>To the maximum extent the law allows, Full Send and its creators are not liable for any indirect, incidental or consequential damages, or for lost funds, profits or data arising from your use of the app, third‑party services, or blockchains. Where liability can’t be excluded, our total liability is limited to US$100. Some places don’t allow these limits, so parts of this section may not apply to you.</p>
      </Section>
      <Section n={12} title="Changes and ending access">
        <p>We may update the app or these terms. When we do, we’ll change the “Last updated” date above, and continuing to use Full Send means you accept the new terms. We may limit or stop access to the app at any time. Because the app is non‑custodial, your assets always stay in your wallet.</p>
      </Section>
      <Section n={13} title="Contact">
        <p>Email <a className="text-[var(--si-cyan)] underline" href={`mailto:${LEGAL_CONTACT}`}>{LEGAL_CONTACT}</a>. See also our <Link href="/privacy" className="text-[var(--si-cyan)] underline">Privacy Policy</Link>.</p>
      </Section>
    </LegalPage>
  );
}
