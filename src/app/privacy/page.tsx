import type { Metadata } from "next";
import Link from "next/link";
import { LEGAL_CONTACT, LegalPage, Section } from "@/features/legal/legal-page";

export const metadata: Metadata = { title: "Privacy Policy · Full Send", description: "What Full Send collects, why, and your choices.", alternates: { canonical: "/privacy" } };

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy Policy" intro={<p>This policy explains what information Full Send collects, why we collect it, and who we share it with. In short, we collect as little as we can, keep most things on your own device, and <strong>we don’t sell your data</strong>.</p>}>
      <Section n={1} title="Information we handle">
        <ul>
          <li><strong>Wallet addresses.</strong> We use your public address to show balances, prices and history and to prepare transactions. Blockchains are public, so anyone can see activity linked to an address.</li>
          <li><strong>Sign‑in details.</strong> If you sign in with email, SMS or Google, <strong>Privy</strong> handles it and stores your email, phone number or Google account details. The app only receives what it needs to show who you’re signed in as. We never see your private keys or one‑time codes.</li>
          <li><strong>Plans (scheduled sends).</strong> If you create a plan, we store it on our server (Supabase Postgres): your address, the recipient, token, amount, schedule, any label you add, any spend permission you signed, and its status and last transaction.</li>
          <li><strong>Auto DCA.</strong> If you create a DCA plan, we store the chain, tokens, amount per buy, frequency, caps, status, and fill history. CoW TWAP plans run on CoW Protocol after you sign. Fast DCA plans use a revocable approval you grant so scheduled buys can run; you can revoke that approval in the app. We never see or store your private keys.</li>
          <li><strong>Push notifications.</strong> If you turn them on, we store your browser’s push subscription with your address so we can send reminders.</li>
          <li><strong>Referrals.</strong> If you share an invite link, we store a referral code linked to your address. Referrals never move funds. If you arrive through someone’s invite link and you are new to Full Send, we record which invite brought you, when you first connected, and whether you completed a first send (a transaction hash we confirm onchain), so referrers can be credited. This is attribution only; we don’t link it to anything beyond your wallet address.</li>
          <li><strong>Grok AI commands.</strong> When you type a command or ask for insights, the text and a summary of the relevant tokens are sent to our server and to xAI to work out what you meant. Don’t type secrets or seed phrases.</li>
          <li><strong>On your device only.</strong> Your contacts and address book, crews, send history, Earn deposit totals, sound and display settings, and onboarding progress are saved in your browser’s local storage and are not sent to us. Clearing your browser data deletes them.</li>
          <li><strong>Technical logs.</strong> Our host, Vercel, processes IP addresses and request logs to run the site. We use IP addresses briefly for rate limiting and abuse prevention.</li>
          <li><strong>Anonymous visit analytics.</strong> We use Vercel Web Analytics to count page views. It does not use advertising cookies and is not used to identify you.</li>
          <li><strong>Anonymous usage counts.</strong> We keep daily totals (for example, how many people signed in, confirmed a first send, or installed the app) as numbers only. We do not store wallet addresses or IP addresses in those counters.</li>
        </ul>
      </Section>
      <Section n={2} title="Why we use it">
        <p>To run the app and show your portfolio, to prepare transactions for you to sign, to run plans and reminders you set up, to answer Grok commands, to prevent abuse, and to fix problems. We don’t use your data for advertising.</p>
      </Section>
      <Section n={3} title="Who we share it with">
        <p>Only the service providers needed to run the app, each under its own privacy policy:</p>
        <ul>
          <li><strong>Privy</strong>: sign‑in, app‑created wallets, funding and Earn.</li>
          <li><strong>Vercel</strong>: hosting, logs, rate limiting, and anonymous visit analytics. <strong>Upstash</strong>: scheduling jobs.</li>
          <li><strong>Supabase</strong>: database for plans, push subscriptions and referrals.</li>
          <li><strong>LI.FI</strong> and <strong>Jupiter</strong>: swap and bridge quotes (they receive addresses, tokens and amounts).</li>
          <li><strong>CoinGecko</strong>, <strong>DexScreener</strong>, <strong>Alchemy</strong>, <strong>Blockscout</strong> and public blockchain RPC providers: prices, token data and balances.</li>
          <li><strong>MoonPay</strong> and <strong>Coinbase</strong>: buying crypto, only if you choose to. They may collect identity and payment details under their own policies.</li>
          <li><strong>Neynar / Farcaster</strong>: when you use Full Send as a Farcaster mini app or look up Farcaster usernames.</li>
          <li><strong>xAI</strong>: processing Grok commands.</li>
        </ul>
        <p>We may also share information if the law requires it. We don’t sell or rent personal data.</p>
      </Section>
      <Section n={4} title="How long we keep it">
        <p>Plans, push subscriptions and referral codes are kept until you delete or revoke them, or ask us to delete them. Server logs are kept for a limited time by our hosting providers. Information on the blockchain is public and permanent, and no one can delete it.</p>
      </Section>
      <Section n={5} title="Your choices">
        <ul>
          <li>Pause or delete plans and turn off notifications in the app at any time.</li>
          <li>Clear your browser’s site data to delete everything stored on your device.</li>
          <li>To request access to or deletion of server‑side data linked to your address, email <a className="text-[var(--si-cyan)] underline" href={`mailto:${LEGAL_CONTACT}`}>{LEGAL_CONTACT}</a>. For your Privy account (email, phone, Google), contact Privy or ask us and we’ll help.</li>
        </ul>
      </Section>
      <Section n={6} title="Security">
        <p>We use HTTPS, keep keys and credentials on the server, and never hold your private keys. No system is perfectly secure, so please protect your devices and accounts.</p>
      </Section>
      <Section n={7} title="Children">
        <p>Full Send is not for anyone under 18, and we don’t knowingly collect data from children. If you think a child has used the app, email us and we’ll delete what we can.</p>
      </Section>
      <Section n={8} title="Changes">
        <p>If we update this policy, we’ll change the “Last updated” date above. See also our <Link href="/terms" className="text-[var(--si-cyan)] underline">Terms of Service</Link>.</p>
      </Section>
    </LegalPage>
  );
}
