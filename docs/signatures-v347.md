# Signatures per wallet (v3.47)

| Wallet | Batch of N payments on one chain | Why |
|---|---|---|
| Coinbase Smart Wallet / Base Account (SDK, Coinbase browser) | 1 signature, atomic | `wallet_sendCalls` is one UserOperation. Silent capability answers are treated as "ask for atomic"; a refusal steps down. |
| Base app / Farcaster mini-app host | 1 confirmation, calls run in order (not atomic) | Farcaster wallet documents `wallet_sendCalls` as sequential. Approve → swap stays one-by-one unless the host promises atomic. |
| Privy smart wallet (embedded) | 1 signature per chain | ERC-4337 UserOperation |
| MetaMask & other 7702-ready / 5792 wallets | 1 signature when they report atomic `supported`/`ready` | |
| Plain EOA, native ETH, 2+ recipients | 1 transaction (Multicall3) | recipients must be plain accounts; simulated first |
| Plain EOA, ERC-20 recipients | one prompt per recipient | no audited single-signature path without a smart account; stated on the review screen |
| Cross-chain | at least one per chain | separate chains cannot share a signature |

Copy rule: "one signature" appears on a card/post only when the run used exactly one wallet confirmation.
