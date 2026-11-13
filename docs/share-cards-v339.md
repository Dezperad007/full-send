# Share cards on X — what was wrong and how it was checked (v3.39)

**Root cause:** `robots.txt` (`src/app/robots.ts`) disallowed `/launch`, `/r/` and `/api/` for every user agent. Twitterbot honours robots.txt, so it skipped both the page and `/api/share/image/launch` (under `/api/`).

Before (v3.38, all three hosts): `User-agent: * / Allow: / / Disallow: /api/ /r/ /launch`. Page and image themselves were healthy as fetched by curl: HTML 200 with `twitter:card=summary_large_image`, absolute `og:image` on https://full-send.tech, 1200x630 `image/png` (~199 KB, `cache-control: public, max-age=3600`, CDN `s-maxage` 30 d), no auth, no bot rules, www → apex 308 only (no redirect on the apex or image URL).

After: `User-agent: Twitterbot, facebookexternalhit, Facebot, LinkedInBot, Slackbot, Slack-ImgProxy, Discordbot, TelegramBot, WhatsApp, redditbot, Pinterestbot, SkypeUriPreview, Mastodon, Bluesky, Applebot / Allow: /` (their own group), then `*` unchanged. Pages stay `noindex`.

Re-check any time:
```
curl -s https://full-send.tech/robots.txt
curl -s -A "Twitterbot/1.0" -D- -o /dev/null "https://full-send.tech/launch?k=plan&c=1&v=0"
curl -s -A "Twitterbot/1.0" -D- -o /tmp/og.png "https://full-send.tech/api/share/image/launch?k=plan&c=1&v=0&ar=og"
```
X caches a missing card per URL for days: test with a new query string (e.g. add `&t=1`). X's own card validator no longer exists; the post preview in the composer is the check.
