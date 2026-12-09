# Redirects for blog.kheai.com

Move requests for this blog from `www.kheai.com` to `https://blog.kheai.com`.
The path and the query string stay the same. Every rule is a 301.

These files are an inventory and a paste-ready config. They are not wired into
the build, and copying `vercel.json` to the project root is what would turn
the Vercel rules on. Do not enable either side while the target host still
redirects back to the source host. That loops.

## Files

| File | Use |
| --- | --- |
| `redirect-map.json` | Checked list of current paths |
| `cloudflare-redirects.yaml` | One dynamic Redirect Rule, plus the same list |
| `cloudflare-bulk-redirects.csv` | Cloudflare Bulk Redirects import |
| `vercel.json` | Host-locked redirects, kept in this folder on purpose |

`scripts/check-redirects.mjs` reads the posts collection and fails unless every
published post is in the map, the other files match it, and no rule points
back at `www.kheai.com`.

```bash
npx pnpm@latest check:redirects
```

Draft posts are not public URLs, so they are not in the map. Tag pages and
extra post-list pages are not listed one by one. The dynamic rule and the
Vercel catch-all (`/:path*`, only when the host is `www.kheai.com`) cover them.

## Cloudflare (preferred)

In the zone that serves `www.kheai.com`: **Rules** → **Redirect Rules** →
**Create rule**.

- Match: Hostname equals `www.kheai.com`
- Then: Dynamic
- Expression: `concat("https://blog.kheai.com", http.request.uri.path)`
- Status: 301
- Preserve query string

That one rule covers every path. To import the explicit list instead, use
**Bulk Redirects** and `cloudflare-bulk-redirects.csv` (`include_subdomains`
and `subpath_matching` are false, so a rule cannot swallow another host).

## Vercel

`vercel.json` in this folder is not the project config. Each rule requires
host `www.kheai.com`, so a request that already arrived on `blog.kheai.com`
is not redirected again. Vercel permanent redirects use status 308. The
Cloudflare rules use 301. Both are permanent.

## After the rules are on

```bash
curl -I https://www.kheai.com/posts/0000-life-os/
curl -I "https://www.kheai.com/?foo=bar"
curl -I https://www.kheai.com/rss.xml
```

Expect `301` or `308` to the same path on `https://blog.kheai.com`, with the
query string kept. A request to `https://blog.kheai.com/` must not redirect
back.
