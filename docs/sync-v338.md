# Sync v3.38 — automatic, no manual step

Flow (`SyncManager`, no UI): wallet connected → existing session? → else Privy token → else Farcaster Quick Auth → else one automatic wallet signature (once per wallet per device, re-asked only after the 14-day session lapses) → full sync (pull, push local-only data) → live sync (edits after 1.5 s, focus, every 60 s).

Server: `POST /api/auth/link {kind: "privy"|"farcaster", token, address}`
- Privy: `jose` verifies the access token (JWKS `https://auth.privy.io/api/v1/apps/<appId>/jwks.json`, ES256, issuer `privy.io`, audience = app id, `sub` = `did:privy:…`); then `GET https://api.privy.io/v1/users/<did>` (Basic `appId:appSecret`) → EVM `wallet` + `smart_wallet` linked accounts (frozen users get none). 5-minute cache.
- Farcaster: Quick Auth JWT (`https://auth.farcaster.xyz/.well-known/jwks.json`, audience = request host); wallets = the FID's verified addresses.
- 403 if the requested address isn't in that list; 401 for an unverifiable proof; 503 if the server isn't configured. Success returns the same wallet-bound HMAC session as `/api/auth/session`, so `/api/sync`, RLS and "owner only from the verified session" are untouched.

Not testable from CI without a real Privy session: the live Privy token → wallets call. Covered by unit tests with a local ES256 key and injected verifiers; the signature fallback is covered by the browser e2e.
