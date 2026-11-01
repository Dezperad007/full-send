#!/usr/bin/env python3
"""Hash-based leak scan: finds a secret in client JS without storing or reading the secret.
Each $SECRETS_DIR/<name>.sha256 holds "<sha256hex> <length>". Every substring of that length made of
token characters is hashed and compared. Prints only counts. Usage: leak-hash.py <js-file> [secrets-dir]"""
import hashlib, os, re, sys
js = open(sys.argv[1], encoding="utf-8", errors="ignore").read()
d = sys.argv[2] if len(sys.argv) > 2 else os.environ.get("SECRETS_DIR", "/workspace/.fullsend-secrets")
fails = 0
for f in sorted(os.listdir(d)):
    if not f.endswith(".sha256"): continue
    h, n = open(os.path.join(d, f)).read().split()[:2]; n = int(n)
    hits = 0
    for run in re.findall(r"[A-Za-z0-9_\-+/=.:]{%d,}" % n, js):
        for i in range(len(run) - n + 1):
            if hashlib.sha256(run[i:i + n].encode()).hexdigest() == h: hits += 1
    print(f"leak {f[:-7]} (hash): {hits}"); fails += hits
sys.exit(1 if fails else 0)
