# Full Send — security & functional audit (v3.34, 2026-11-10)

**Scope**
- Code at v3.33 (`3c5d3e1`), plus live full-send.tech and full-send.vercel.app.
- Supabase project `full-send`, the Vercel config, dependencies, and a demo-mode UI sweep on both hosts.
- Nothing was signed or sent. Quotes were read-only.

**Summary:** 0 Critical, 2 High (both fixed in v3.33), 3 Medium (2 fixed, 1 waiting on upstream), 6 Low/Info.

| ID | Severity | Area | Finding | Status |
|---|---|---|---|---|
| H1 | High | Earn | Earned showed "—": Base Blockscout's API now returns a Cloudflare challenge (403 HTML) to servers and browsers, so `/api/earn/history` returned 503. | **Fixed v3.33**: history comes from chunked `eth_getLogs` on free public RPCs, with Blockscout as the last fallback. |
| H2 | High | Data | History, scheduled-send reminders, contacts, crews and the Earn ledger live in localStorage, which is per origin. After the move to full-send.tech they were stranded on full-send.vercel.app. | **Fixed v3.33**: one-time, wallet-bound move via `/api/handoff` + `si_handoff` (RLS). |
| M1 | Medium | Swap safety | Ordinary crypto swaps had no price-impact acknowledgement; only stock-token swaps did. A thin pool could lose more than 5% after a single review tap. | **Fixed v3.34**: impact + fees over 5% now show a hold screen that needs "I understand — continue". |
| M2 | Medium | Earn | The RPC log scan was single-shot. One dropped request among ~100 made the API answer 503 (seen once on the preview). | **Fixed v3.34**: each call is retried up to 3 times with backoff before the next RPC is tried. The browser repeats the same scan if the API fails (publicnode allows CORS). |
| M3 | Medium/Low | Dependencies | `pnpm audit --prod` finds 3 high and 9 moderate advisories, all transitive (details below). None is reachable from our server code with attacker input. | **Left**: no safe override exists, because the patched versions are ESM-only or a new major that breaks the parents. Re-check when Privy, WalletConnect and the Farcaster SDK publish updates. |
| L1 | Low | Auth UX | The wallet sign-in text said "manage scheduled sends" only, but the same session is now also used to move saved data. | **Fixed v3.34**: the text now names both uses, and client and server match. |
| L2 | Low | CSP | `script-src` allows `'unsafe-inline'` (Next.js inline bootstrap) and `https://vercel.live` (preview toolbar). | **Left**: a nonce-based CSP needs every page rendered dynamically, at a performance cost. Everything else is tight: `default-src 'self'`, frame-ancestors allowlist, HSTS 2y, nosniff, COOP `same-origin-allow-popups`, strict referrer, permissions policy. |
| L3 | Low | Privacy | `GET /api/handoff?pending=1&address=` tells anyone whether an address has a pending data move (yes/no, never the contents). | **Accepted**: needed so the new site can offer Import before sign-in. Rows are deleted on import or expire after 14 days. |
| L4 | Info | Paymaster | `/api/paymaster` has no same-origin check, by design, because wallets call it from their own backends. Method, chain, EntryPoint and sender are pinned and it's rate-limited. | **OK**: not configured on this deployment (returns 503). |
| L5 | Info | Notifications | Web-push subscriptions made on full-send.vercel.app belong to that origin's service worker. | **User action**: turn notifications on again from full-send.tech. |
| L6 | Info | Farcaster | The webhook stores verified notification tokens, but nothing sends notifications yet. | **OK**: tokens are ready for a future feature. |

**Dependency detail (M3)**
- `zod` <4.6.6 (high, memory exhaustion on huge collections): inside `@farcaster/miniapp-core`. It's client-side and validates messages from the host app. Our own zod is 4.6.7.
- `decode-uri-component` (high + moderate, ReDoS): inside the WalletConnect/Reown client. It only affects the user's own browser tab.
- `stream-json` ×3 and `uuid` (moderate): inside `@solana/web3.js` → `jayson`. That's the JSON-RPC server/client helper; we don't run it on untrusted input.
- `glob` and `minimatch` (moderate): inside `@openapitools/openapi-generator-cli`, a Neynar build tool that isn't used at runtime.
- `color-string` (moderate ReDoS): inside `@metamask/jazzicon`. It only parses fixed colours.

**Verified OK**

API routes (all 34 checked):
- Each one is either same-origin guarded with a per-IP rate limit, wallet-session authenticated (schedules, handoff, referrals, push), or uses a dedicated auth scheme: the cron uses a constant-time Bearer secret, and the webhook uses Ed25519 JFS plus an onchain KeyRegistry check.
- Inputs are validated with zod or regexes.
- Spot checks:
  - a foreign Origin on `/api/ai/command` returns 403;
  - a junk swap quote returns 400;
  - handoff without a session returns 401;
  - the cron returns 401/401/200 for no, bad and good auth.

Secrets:
- `verify-live` leak scans (raw values and hashes of PRIVY/CRON/LINK/SESSION/DB secrets) are 0 on both hosts.
- Only `NEXT_PUBLIC_*` names reach the client; the only matches in built chunks are jose's PEM-format strings.
- The LI.FI key works server-side only, at the 12000 rate limit.

Supabase:
- RLS is on for all 5 tables (`si_schedules`, `si_push_subs`, `si_referrals`, `si_fc_notify`, `si_handoff`).
- `anon` and `authenticated` have no privileges; only the `fullsend_app` role has a policy.
- Security advisors report 0 lints.
- pg_cron runs every 5 minutes; all 576 runs in 2 days succeeded, with HTTP 200.

Cross-origin data move:
- No iframe or postMessage bridge is used. Those would hit storage partitioning, COOP severs `window.opener`, and an unauthenticated channel could be used to plant contacts.
- Upload, download and delete each need a session for the same wallet.
- The payload is zod-validated against a key allowlist (no session tokens or prefs) and capped at 400 KB.
- Merges are append-only: existing entries win.

Transaction safety:
- Exact-amount approvals only; unlimited approvals are flagged by the simulator.
- Unexpected outflows are blocked.
- Slippage is clamped to 0.1–5%.
- Routes go only through the verified LI.FI router.
- Recipient safety checks and a "checked who gets it" box are required.
- Earn deposits and withdrawals go through the user's wallet prompts.
- Scheduled sends are reminders unless auto-pay is explicitly set up; the server has 0 auto-pay rows.
- Nothing is ever signed automatically.

Functional sweep (demo mode, 390x844 mobile, both hosts):
- Home/radar, the Plans, History, Contacts and Assets tabs, Trade, swap pick and review (live LI.FI routes on Base and OP), and send review all loaded.
- Also checked: `/terms`, `/privacy`, `/share` (redirects to tip), the Farcaster manifest, the PWA manifest, robots and sitemap.
- No console errors, no failed requests and no horizontal overflow.
- The Privy email, Google and wallet sign-in modals open, with no console errors.
