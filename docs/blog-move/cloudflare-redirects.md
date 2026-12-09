# Cloudflare Redirect Configuration for blog.kheai.com Migration

## Overview

This document describes how to configure Cloudflare to redirect traffic from `www.kheai.com` to `blog.kheai.com`.

**Old domain:** `www.kheai.com`
**New domain:** `blog.kheai.com`

## Option 1: Single Redirect Rule (Recommended)

Create one redirect rule in Cloudflare Dashboard:

1. Navigate to **Cloudflare Dashboard** > **kheai.com zone** > **Rules** > **Redirect Rules**
2. Click **Create rule**
3. Configure:

   **Rule name:** `Redirect www.kheai.com to blog.kheai.com`
   
   **When incoming requests match...**
   - Field: `Hostname`
   - Operator: `equals`
   - Value: `www.kheai.com`
   
   **Then**
   - Type: `Dynamic URL`
   - Expression: `concat("https://blog.kheai.com", http.request.uri.path)`
   - Status code: `301 - Permanent Redirect`

This single rule handles all paths and preserves query strings automatically.

## Option 2: Bulk Redirects via API

Use the Cloudflare API to create bulk redirects:

```bash
# Create a bulk redirect list
curl -X POST "https://api.cloudflare.com/client/v4/zones/{zone_id}/bulk_redirects" \
  -H "Authorization: Bearer {api_token}" \
  -H "Content-Type: application/json" \
  --data '{
    "redirects": [
      {
        "source_url": "www.kheai.com/*",
        "target_url": "https://blog.kheai.com/$1",
        "status_code": 301
      }
    ]
  }'
```

## Option 3: Page Rules (Legacy)

1. Navigate to **Cloudflare Dashboard** > **kheai.com zone** > **Rules** > **Page Rules**
2. Create a page rule:

   **URL pattern:** `www.kheai.com/*`
   
   **Settings:**
   - Forwarding URL
   - Status code: 301 - Permanent Redirect
   - Destination URL: `https://blog.kheai.com/$1`

## Post Path Patterns

The blog uses Astro with the following URL structure:

| Old URL | New URL |
|---------|---------|
| `www.kheai.com/` | `blog.kheai.com/` |
| `www.kheai.com/posts/{slug}/` | `blog.kheai.com/posts/{slug}/` |
| `www.kheai.com/about/` | `blog.kheai.com/about/` |
| `www.kheai.com/archives/` | `blog.kheai.com/archives/` |
| `www.kheai.com/rss.xml` | `blog.kheai.com/rss.xml` |

The single catch-all redirect rule handles all these patterns.

## Verification Steps

After configuring redirects, verify:

1. **Homepage redirect:** `curl -I https://www.kheai.com/` should return 301 with `Location: https://blog.kheai.com/`

2. **Post redirect:** `curl -I https://www.kheai.com/posts/example-post/` should return 301 with `Location: https://blog.kheai.com/posts/example-post/`

3. **Query string preservation:** `curl -I "https://www.kheai.com/?foo=bar"` should redirect to `https://blog.kheai.com/?foo=bar`

4. **RSS feed:** `curl -I https://www.kheai.com/rss.xml` should redirect to `https://blog.kheai.com/rss.xml`

## DNS Considerations

- Ensure `www.kheai.com` DNS record exists (CNAME or A record pointing to the Vercel/Cloudflare deployment)
- The redirect rule will intercept requests and redirect before they reach the origin

## Rollback

To rollback, simply delete the redirect rule in Cloudflare Dashboard.
