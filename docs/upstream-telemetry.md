# Watching the third-party APIs

Every request the backend makes to a third-party API writes one JSON line
to stdout (`backend/internal/upstream`). In production, the container's
stdout goes to Cloudflare's Workers Logs, because `observability.enabled` in
`cloudflare/wrangler.jsonc` covers the container too. Nothing else needs
setting up: no binding, no secret, no new service.

| `upstream`         | What it is                                      | Published limit                                   |
| ------------------ | ----------------------------------------------- | ------------------------------------------------- |
| `avalanche.org`    | Forecast zone map layer (and CBAC's own layer)  | None published; they ask callers to cache         |
| `open-meteo`       | Point and route forecasts, and geocoding        | Free tier: 10,000 calls a day, 5,000 an hour, 600 a minute, non-commercial |
| `nrcs-awdb`        | SNOTEL stations and hourly readings             | None published                                    |
| `caltrans`         | CWWP2 road weather, one file per district       | None published                                    |
| `aws-terrain`      | Elevation tiles for routes the browser couldn't fill | Public dataset, none                         |
| `cloudflare-email` | Sign-up and password reset codes                | Your Email Sending plan's                         |

A line looks like this:

```json
{"level":"INFO","msg":"upstream","upstream":"open-meteo","host":"api.open-meteo.com","method":"GET","endpoint":"/v1/forecast","status":200,"duration_ms":412,"bytes":18234,"ok":true}
```

Failures are logged at `WARN` and add `error` and `timeout`. Open-Meteo's
retry is a second line. A line never carries the query string, headers, or
body: the forecast queries hold the coordinates people click, and the email
call holds a token. Paths that hold an ID (the email call's account) or a
tile address are logged as a fixed `endpoint`.

Calls served from the backend's in-memory caches make no line, so the lines
count what actually reached each upstream. To compare that with demand,
count the Worker's own invocation logs for the matching `/api/...` path:
the gap between the two is what the cache saves.

## Queries in the dashboard

Workers & Pages → coldsmokelabs → Observability (or the account-wide
Observability page), then Query Builder. Save each one to come back to it.

- **Calls per upstream per day:** filter `msg = "upstream"`, calculation
  Count, group by `upstream`, time range 7 days. This is the one to watch
  against the limits above, Open-Meteo's above all.
- **Failures:** filter `msg = "upstream" AND ok = false`, group by
  `upstream` and `status` (or `error`). A run of 429s means a limit was hit.
- **Latency:** filter `msg = "upstream"`, calculation P95 of `duration_ms`,
  group by `upstream`. A slow upstream slows the page waiting on it.
- **Heaviest endpoints:** filter `msg = "upstream"`, calculation Count, group
  by `upstream` and `endpoint`.

The search bar takes the same thing as text, for example
`msg = "upstream" AND upstream = "open-meteo" AND ok = false`.
`cf observability tail --worker coldsmokelabs` or `wrangler tail` streams the
lines live.

## When to act

- **Open-Meteo near a few thousand calls a day:** raise the point cache's
  TTL, round the cache key's coordinates more coarsely, or pre-fetch the
  trips' route forecasts on a schedule.
- **SNOTEL or Caltrans calls tracking page views one for one:** the cache
  isn't holding. A scheduled job that refreshes them every 20 minutes or
  so, and serves only from what it stored, would make their call count
  fixed whatever the traffic. (`docs/conditions-data-sources.md` and the
  parked SNOTEL sync PR are that design.)
- **Avalanche.org:** two calls an hour at most (the national layer and
  CBAC's). Nothing to do unless it starts failing.

The caches live in the container's memory, and the container sleeps after
ten idle minutes (`sleepAfter` in `cloudflare/src/index.ts`), so each wake
starts them empty. If the counts show bursts right after quiet spells,
that's why, and a cache that outlives the container (KV, or the database)
or a scheduled job is the fix rather than a longer TTL.

## Limits of this approach

Workers Logs keeps seven days, so it shows trends over a week, not months.
For longer history, add a Logpush job from the Workers Logs dataset to R2,
or move these counts to Workers Analytics Engine (which keeps three months
and answers SQL). Analytics Engine is written from the Worker, not the
container, so that would mean the container posting to an outbound handler
on the Worker; it isn't worth that until a week proves too short.
Container logs move to Cloudflare Observability pricing on December 1, 2026;
at this app's volume the lines should be a small share of it, but check the
account's usage page after the first month.
