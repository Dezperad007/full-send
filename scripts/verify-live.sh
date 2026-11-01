#!/usr/bin/env bash
# Live verification. NEVER sources the secrets folder and never prints a secret:
# secret files are only used as grep pattern files (-f), and only match COUNTS are printed.
set -uo pipefail; set +x
U=${U:-https://full-send.vercel.app}; S=${SECRETS_DIR:-/workspace/.fullsend-secrets}; JS=${JS:-/tmp/live-all.js}
for p in /api/health /terms /privacy /chains/zora.svg; do echo "$p $(curl -s -o /dev/null -w '%{http_code}' "$U$p")"; done
echo "farcaster sig: $(curl -s "$U/.well-known/farcaster.json" | grep -c eyJkb21haW4iOiJmdWxsLXNlbmQudmVyY2VsLmFwcCJ9)"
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
node "$(dirname "$0")/smoke-signin.mjs" "${SMOKE_URL:-https://full-send.vercel.app}" || { echo "SIGN-IN SMOKE FAILED"; exit 1; }
