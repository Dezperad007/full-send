#!/usr/bin/env bash
# Live verification. NEVER sources the secrets folder and never prints a secret:
# secret files are only used as grep pattern files (-f), and only match COUNTS are printed.
set -uo pipefail; set +x
# Usage: bash scripts/verify-live.sh [https://full-send.tech | https://full-send.vercel.app | preview URL]
U=${1:-${U:-https://full-send.tech}}; U=${U%/}; S=${SECRETS_DIR:-/workspace/.fullsend-secrets}; JS=${JS:-/tmp/live-all.js}
H=${U#https://}; H=${H%%/*}
echo "target: $U"
for p in /api/health /terms /privacy /chains/zora.png; do echo "$p $(curl -s -o /dev/null -w '%{http_code}' "$U$p")"; done
# Official chain marks used by Trade chips + radar. Fail the script if a checked icon is missing (v3.60.1).
for p in /chains/icons/ethereum.png /chains/icons/base.png /chains/icons/arbitrum.png /chains/icons/optimism.png /screenshots/mobile.png /screenshots/desktop.png; do
  c=$(curl -s -o /dev/null -w '%{http_code}' "$U$p")
  echo "$p $c (expect 200)"
  [ "$c" = "200" ] || { echo "ASSET MISSING $p"; exit 1; }
done
# Each host must serve a manifest whose homeUrl is itself; the signature (if any) must be for that host.
M=$(curl -s "$U/.well-known/farcaster.json")
echo "farcaster manifest: $(printf '%s' "$M" | python3 -c 'import json,sys,base64
h=sys.argv[1]; m=json.load(sys.stdin); a=m.get("accountAssociation"); home=m.get("miniapp",{}).get("homeUrl","")
if a:
    p=a["payload"]; d=json.loads(base64.urlsafe_b64decode(p+"="*(-len(p)%4)))["domain"]
    sig="signed for "+d+(" OK" if d==h else " (host is "+h+")")
else: sig="unsigned"
print("homeUrl="+home, sig)' "$H" 2>/dev/null || echo "unreadable")"
case "$H" in full-send.tech) echo "www redirect: $(curl -s -o /dev/null -w '%{http_code} -> %{redirect_url}' "https://www.full-send.tech/terms?x=1")";; esac
echo "privy status: $(curl -s "$U/api/ai/status" | grep -o '"privy":[a-z]*')"
echo "cron no-auth: $(curl -s -o /dev/null -w '%{http_code}' "$U/api/cron/schedules") (expect 401)"
echo "cron bad-auth: $(curl -s -o /dev/null -w '%{http_code}' -H 'authorization: Bearer nope' "$U/api/cron/schedules") (expect 401)"
if [ -f "$S/CRON_SECRET" ]; then
  # header read from file via curl's @file syntax; value never touches argv or stdout
  h=$(mktemp); chmod 600 "$h"; { printf 'authorization: Bearer '; cat "$S/CRON_SECRET"; printf '\n'; } > "$h"
  echo "cron good-auth: $(curl -s -o /dev/null -w '%{http_code}' -H @"$h" "$U/api/cron/schedules") (expect 200)"; rm -f "$h"
fi
[ -s "$JS" ] || { echo "no $JS (run node /tmp/pp/js.mjs)"; exit 0; }
for f in PRIVY_APP_SECRET PRIVY_EARN_VAULT_ID CRON_SECRET LINK_SECRET SESSION_SECRET vpriv DB_PASS; do
  if [ -s "$S/$f" ]; then echo "leak $f: $(grep -cFf "$S/$f" "$JS")"; else echo "leak $f: skipped (no file)"; fi
done
python3 "${LEAK_HASH:-$(dirname "$0")/leak-hash.py}" "$JS" "$S" || echo "LEAK FOUND (hash)"

# Required before any alias switch: Privy modal must open for email/Google/wallet
# puppeteer-core may live in NODE_PATH or the audit helper install at /tmp/pp.
if [ -z "${NODE_PATH:-}" ] && [ -d /tmp/pp/node_modules ]; then
  export NODE_PATH="/tmp/pp/node_modules${NODE_PATH:+:$NODE_PATH}"
fi
node "$(dirname "$0")/smoke-signin.mjs" "${SMOKE_URL:-$U}" || { echo "SIGN-IN SMOKE FAILED"; exit 1; }
