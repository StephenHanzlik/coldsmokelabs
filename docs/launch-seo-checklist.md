# Launch: search and link previews

The code side is in the repo: the landing page's head tags (description,
canonical, Open Graph, Twitter card, and site name), the preview card
(`frontend/public/og-image.jpg`), favicons, `robots.txt`, `sitemap.xml`, real
404s, WebP landing images, and an IndexNow key. What's below happens in
dashboards, so only the account owner can do it. Tick each box as it's done.

**Status (Nov 18, 2026):** deployed and checked; the `www` redirect and Google
Search Console are done. Bing Webmaster Tools
isn't verified yet (see below). The landing page is the first result on
Google for "cold smoke labs", without a description yet: that result
predates the deploy and should fill in once Google recrawls.

Every app screen is a hash route (`#/trips`, `#/terms`), and search engines
ignore everything after the `#`, so they see one page: the landing page at
`https://coldsmokelabs.io/`. Everything else needs a session. That's
deliberate, since trip reports carry locations.

## After the PR deploys

- [x] **Check the new files are live.** Each should answer as shown:
  - `curl -sI https://coldsmokelabs.io/robots.txt`: 200, `text/plain`
  - `curl -sI https://coldsmokelabs.io/sitemap.xml`: 200, an XML type
  - `curl -sI https://coldsmokelabs.io/og-image.jpg`: 200, `image/jpeg`
  - `curl -sI https://coldsmokelabs.io/no-such-page`: **404** (it was 200)
- [x] **Check the preview card.** Paste `https://coldsmokelabs.io` into
  <https://www.opengraph.xyz/> and confirm the image, title, and description.
  Then paste it into a message to yourself (iMessage or Slack). Some apps
  cache a link's first preview for days, so check before sharing widely.

## `www` redirect (Cloudflare dashboard)

`www.coldsmokelabs.io` doesn't resolve today. Do this in the dashboard, not
in `wrangler.jsonc`: a domain added there is attached to the Worker, and a
redirect rule is simpler.

- [x] **DNS** → Add record: type `AAAA`, name `www`, IPv6 `100::`, **Proxied**
  (orange cloud). The address is a placeholder; the proxy answers before it
  matters.
- [x] **Rules** → Redirect Rules → Create rule:
  - When: Hostname equals `www.coldsmokelabs.io`
  - Then: Dynamic redirect, expression
    `concat("https://coldsmokelabs.io", http.request.uri.path)`, status
    **301**, **Preserve query string** on.
- [x] **Check:** `curl -sI https://www.coldsmokelabs.io/` answers 301 with
  `location: https://coldsmokelabs.io/`. A fresh certificate can take a few
  minutes.

`coldsmokelabs.com`, `.org`, and `.net` (and their `www`) are Cloudflare
zones too, and already 301 to `https://coldsmokelabs.io/`. They drop the
path, which is fine: every app route is a hash, and browsers keep the hash
across a redirect. They don't need Search Console properties.

## Google Search Console

- [x] At <https://search.google.com/search-console>, add a **Domain**
  property for `coldsmokelabs.io`. This covers `www` and every subdomain.
- [x] Verify with the **DNS TXT** record it gives you: Cloudflare → DNS → Add
  record → `TXT`, name `@`, the `google-site-verification=...` value. Leave
  the record in place for good; removing it unverifies the property.
- [x] **Sitemaps** → submit `https://coldsmokelabs.io/sitemap.xml`. A
  fresh submission can show "Couldn't fetch" for a day or two while it's
  really queued. Inspecting the sitemap's URL always says "URL is not on
  Google": a sitemap is never indexed itself.
- [x] **URL Inspection** → `https://coldsmokelabs.io/` → **Request
  indexing**. Then open **View crawled page** → Screenshot, to confirm
  Google rendered the landing page and not a blank app shell.
- [ ] About a week later, check **Pages** (indexed) and **Core Web Vitals**.
  Searching `site:coldsmokelabs.io` on Google is the quick check.

## Bing Webmaster Tools

Bing also feeds DuckDuckGo, Yahoo, Ecosia, and ChatGPT's web search.
Verifying here only adds a dashboard; Bing indexes the site either way.

- [x] Tried **Import from Google Search Console**. Nothing showed up
  afterward.
- [x] **Add your site manually** with the **CNAME** method: a `CNAME` record
  `45185d7f15b10a3bdec7090cdc0bd785` → `verify.bing.com`, **DNS only** (grey
  cloud). It resolves publicly. Leave it in place.
- [ ] **Verify.** The first try answered "Unexpected error occurred," Bing's
  generic error. Retry later, in a private window with no extensions. If it
  keeps failing, switch to the **HTML Meta Tag** method: its
  `<meta name="msvalidate.01" ...>` tag goes in `frontend/index.html` and
  needs a deploy.
- [ ] Once verified, **Sitemaps** → submit
  `https://coldsmokelabs.io/sitemap.xml`.

## IndexNow

IndexNow lets the site tell Bing (and Yandex, Naver, and Seznam) about a
change directly, without Webmaster Tools. The key is the 32-character `.txt`
file in `frontend/public/`, served at the site's root, and its name is the
key.

- [ ] Submit `https://coldsmokelabs.io/` with `make indexnow`, after the
  deploy that adds the key file. It should answer 200 or 202.
- After any deploy that changes the landing page's text or head tags, run
  `make indexnow` again. Don't run it for every deploy: IndexNow is for
  pages that actually changed.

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
