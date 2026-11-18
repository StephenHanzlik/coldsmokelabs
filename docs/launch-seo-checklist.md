# Launch: search and link previews

The code side is in the repo: the landing page's head tags (description,
canonical, Open Graph, Twitter card, and site name), the preview card
(`frontend/public/og-image.jpg`), favicons, `robots.txt`, `sitemap.xml`, real
404s, and WebP landing images. What's below happens in dashboards, so only
the account owner can do it. Tick each box as it's done.

Every app screen is a hash route (`#/trips`, `#/terms`), and search engines
ignore everything after the `#`, so they see one page: the landing page at
`https://coldsmokelabs.io/`. Everything else needs a session. That's
deliberate, since trip reports carry locations.

## After the PR deploys

- [ ] **Check the new files are live.** Each should answer as shown:
  - `curl -sI https://coldsmokelabs.io/robots.txt`: 200, `text/plain`
  - `curl -sI https://coldsmokelabs.io/sitemap.xml`: 200, an XML type
  - `curl -sI https://coldsmokelabs.io/og-image.jpg`: 200, `image/jpeg`
  - `curl -sI https://coldsmokelabs.io/no-such-page`: **404** (it was 200)
- [ ] **Check the preview card.** Paste `https://coldsmokelabs.io` into
  <https://www.opengraph.xyz/> and confirm the image, title, and description.
  Then paste it into a message to yourself (iMessage or Slack). Some apps
  cache a link's first preview for days, so check before sharing widely.

## `www` redirect (Cloudflare dashboard)

`www.coldsmokelabs.io` doesn't resolve today. Do this in the dashboard, not
in `wrangler.jsonc`: a domain added there is attached to the Worker, and a
redirect rule is simpler.

- [ ] **DNS** → Add record: type `AAAA`, name `www`, IPv6 `100::`, **Proxied**
  (orange cloud). The address is a placeholder; the proxy answers before it
  matters.
- [ ] **Rules** → Redirect Rules → Create rule:
  - When: Hostname equals `www.coldsmokelabs.io`
  - Then: Dynamic redirect, expression
    `concat("https://coldsmokelabs.io", http.request.uri.path)`, status
    **301**, **Preserve query string** on.
- [ ] **Check:** `curl -sI https://www.coldsmokelabs.io/` answers 301 with
  `location: https://coldsmokelabs.io/`. A fresh certificate can take a few
  minutes.

## Google Search Console

- [ ] At <https://search.google.com/search-console>, add a **Domain**
  property for `coldsmokelabs.io`. This covers `www` and every subdomain.
- [ ] Verify with the **DNS TXT** record it gives you: Cloudflare → DNS → Add
  record → `TXT`, name `@`, the `google-site-verification=...` value. Leave
  the record in place for good; removing it unverifies the property.
- [ ] **Sitemaps** → submit `https://coldsmokelabs.io/sitemap.xml`.
- [ ] **URL Inspection** → `https://coldsmokelabs.io/` → **Request
  indexing**. Then open **View crawled page** → Screenshot, to confirm
  Google rendered the landing page and not a blank app shell.
- [ ] About a week later, check **Pages** (indexed) and **Core Web Vitals**.
  Searching `site:coldsmokelabs.io` on Google is the quick check.

## Bing Webmaster Tools

Bing also feeds DuckDuckGo, Yahoo, and some AI search tools.

- [ ] At <https://www.bing.com/webmasters>, choose **Import from Google
  Search Console**. That carries over verification and the sitemap.

## Later, not needed for launch

- [ ] Search for "ColdSmoke Labs" about two weeks after launch. If Google
  shows a different site name, check the `WebSite` JSON-LD in
  `frontend/index.html`.
- [ ] Get a few honest links: a ski-touring forum post, a Reddit thread, or a
  local club newsletter. For a site with one page, inbound links do more
  than anything on the page itself.
- [ ] Give Terms and Privacy real paths (`/terms`, `/privacy`) if a third
  party ever asks for a privacy policy URL that isn't a hash route.
- [ ] To rank for more than the name, add public guide pages on real paths,
  pre-rendered to HTML. That's ongoing writing work, so only do it if growth
  becomes a goal.
