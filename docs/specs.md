# Full Send — App Specs

## App Overview

| Field               | Value                                                               |
| ------------------- | ------------------------------------------------------------------- |
| **Type**            | DeFi utility tool                                                   |
| **Target Audience** | Crypto power users with assets across multiple chains               |
| **Core Experience** | Scan all 5 chains, select tokens, batch send or swap in one session |

---

## Visual Style

| Field               | Value                                                        |
| ------------------- | ------------------------------------------------------------ |
| **Vibe**            | Bloomberg terminal dark — aggressive, fast, professional     |
| **Colors**          | Pure black + electric green (#00FF87) + cyan (#00E5FF)       |
| **Style Direction** | Monospace font, ALL CAPS, neon glow effects, sharp corners   |

**User's Words**: "Terminal dark — pure black background, electric green accents, monospace font vibes. Like a Bloomberg terminal but cooler."

---

## Core Features

### Must-Have

- [x] **Asset Detection**: Scan ETH, Base, BNB, Optimism, Zora via Blockscout — native + ERC-20s
- [x] **Multi-select**: Choose tokens with amount inputs, MAX button, Select All
- [x] **Batch Send**: Send multiple tokens to one address in a single session
- [x] **Batch Swap**: Swap multiple tokens into one target via LI.FI aggregator
- [x] **Address Book**: Save, edit, delete named addresses (localStorage)
- [x] **Share Results**: ShareButton after successful transactions
- [x] **Chain Filtering**: Filter asset list by chain or search by symbol/name
- [x] **Portfolio Stats**: Total USD value + per-chain breakdown

### Nice-to-Have (future)
- [ ] **ENS Resolution**: Resolve ENS names in recipient field
- [ ] **Farcaster Address Lookup**: Enter @username to find their wallet address
- [ ] **Transaction History**: Log past Full Send sessions

---

## Data Requirements

| Field             | Value                                               |
| ----------------- | --------------------------------------------------- |
| **Persistence**   | Yes — address book saved to localStorage            |
| **What Saves**    | Named wallet addresses                              |
| **User-Specific** | Yes (localStorage is per-device)                    |
| **Auth**          | Farcaster wallet connection via mini app SDK        |

---

## Sharing Configuration

| Field                  | Value                                                     |
| ---------------------- | --------------------------------------------------------- |
| **Share Placement**    | TxResult screen (after successful send or swap)           |
| **shareButtonTitle**   | "Full Send"                                                 |
| **Personalization**    | Mode (send/swap), number of tokens, total USD value       |

---

## Technical Stack

- Next.js 15, React 19, TypeScript strict
- Wagmi + Viem (NeynarWagmiProvider — 5 chains)
- Farcaster Mini App SDK (wallet, share)
- Blockscout API (multi-chain balance scanning)
- LI.FI API (swap quote aggregation)
- localStorage (address book persistence)
