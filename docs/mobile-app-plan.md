# Mobile app plan: the App Store and Google Play

How ColdSmoke Labs goes from a website to an app in Apple's App Store and
Google Play, using **Capacitor** (decided November 2026). Capacitor puts the
existing React and Vite build inside a native iOS shell and a native Android
shell. The screens, MapLibre maps, hash routes, and Plan, Tour, and Reflect
flow stay as they are; nothing is rewritten in React Native or Swift.

Rough size: two to four weeks of part-time work for a first release in both
stores, most of it sign-in, one native feature, and store paperwork. Store
review and account verification add waiting time on top.

## What stays the same

- The frontend is one codebase. `npm run build` produces `frontend/dist/`,
  and Capacitor copies it into each native project. The web keeps working
  exactly as today.
- The backend, Worker, and databases don't change shape. The app talks to
  the same API at coldsmokelabs.io.
- Hash routing already suits an app shell: there are no path routes for the
  WebView to resolve.

## Phase 0: accounts and decisions (start now, mostly waiting)

- **Apple Developer Program** ($99 a year), enrolled as the LLC so the
  listing reads "ColdSmoke Labs," not a personal name. Enrolling an
  organization needs a D-U-N-S number (free, can take one to two weeks).
- **Google Play Console** ($25 once), also as the LLC. An organization
  account skips the rule that new personal accounts run a closed test with
  12 testers for 14 days before publishing.
- **App ID**: one reverse-DNS id for both platforms, such as
  `io.coldsmokelabs.app`. It can't change after the first upload.
- **Which API the app calls**: store builds point at production. TestFlight
  and Play's internal track can carry an Innovate build for testing.

## Phase 1: the Capacitor shell

1. In `frontend/`, add `@capacitor/core`, `@capacitor/cli`, `@capacitor/ios`,
   and `@capacitor/android`, then `npx cap init` with the app id and
   `webDir: "dist"`.
2. `npx cap add ios` and `npx cap add android`, committing the generated
   `frontend/ios/` and `frontend/android/` projects (their build output is
   gitignored).
3. A `build:app` script: `vite build` with `VITE_API_URL` set to the
   environment's API origin, then `npx cap sync`. Today `client.ts` falls
   back to the same origin (`''`) in production, which in the app would be
   `capacitor://localhost`, so the app build must always set it.
4. Check the MapLibre worker (gotcha 6) loads from the bundled files, and
   that slope shading, 3D, and Satellite fetch their tiles from the WebView.
5. Full screen: the WebView has no Fullscreen API on iOS, so the map's
   Full screen toggle falls back to filling the window, as it already does
   where the API is missing. Check that it does.
6. Safe areas: the top bar and footers need `env(safe-area-inset-*)`
   padding for the notch and the home indicator, and `viewport-fit=cover`
   in the viewport meta.
7. External links (avalanche centers, Open-Meteo's licence, mailto
   feedback) open in the system browser (`@capacitor/browser`), not inside
   the app.

## Phase 2: sign-in from the app

The app's pages load from `capacitor://localhost` (iOS) or
`https://localhost` (Android), so every API call is cross-site. Three
things in today's design block the session cookie there:

- It's `SameSite=Lax`, so the WebView doesn't send it on cross-site
  `fetch`.
- `http.CrossOriginProtection` refuses cross-origin writes unless the
  origin is in `AllowedOrigins`.
- iOS WebViews treat a cookie from another site as third-party and often
  drop it.

**Plan: a bearer token for the app, the cookie for the web.**

1. Sign-in, sign-up verify, and password-reset confirm accept a client
   marker (a header such as `X-Client: app`) and, for the app, answer the
   session token in the body instead of setting the cookie. The token is the
   same random token; `sessions` still stores only its SHA-256.
2. `requireUser` reads `Authorization: Bearer <token>` when there's no
   cookie (`session.go`, beside the cookie lookup).
3. Cross-site request forgery can't forge an `Authorization` header, so
   requests carrying one pass `CrossOriginProtection`. Add the two app
   origins to `AllowedOrigins` for CORS (the `corsMiddleware` exists already)
   and allow the `Authorization` header.
4. The app keeps the token in native secure storage (Keychain on iOS,
   Keystore on Android), through a secure storage plugin, never in
   `localStorage`.
5. `client.ts` sends the header when it holds a token; sign-out deletes the
   session on the server and the token on the device.
6. The rate limits, the account deletion flow, and the email codes don't
   change.
7. Go tests: bearer sign-in, a bearer request with no cookie, a revoked
   token, and a cross-origin write with a bearer token accepted while the
   same write with only a cookie is still refused.

The avatar upload, the GPX/KML/GeoJSON pickers, and Download GPX go through
the same client and need a check on each platform (file pickers and
downloads behave differently in WebViews; `@capacitor/filesystem` and
`@capacitor/share` cover the download).

## Phase 3: a native reason to exist (Apple's guideline 4.2)

Apple refuses apps that are "a repackaged website" with no more than the
site offers. The first release needs at least one thing the phone does
better than the browser. In order of value to a tourer:

1. **Record the GPS track on Tour** (recommended first). Start and stop a
   recording from Tour; points are kept on the device and saved as the
   trip's recorded route (`trip_routes`, `recorded`) when the tour ends, so
   Reflect has a track with no file to export from another app. Background
   location (the phone in a pocket) needs a clear purpose string, Apple's
   "Always" permission review, and Android's foreground service with a
   persistent notification. Battery use needs a field test.
2. **Offline field capture.** Observations and snow tests written with no
   signal are queued on the device and sent when it's back. Long deferred in
   CLAUDE.md and the most useful in the field, but the largest piece of
   work: a queue, retries, and a rule for edits made on two devices. A
   follow-up release, not the first.
3. **Photos** on observations and snow pits from the camera
   (`@capacitor/camera`). Needs storage for images on the backend first.
4. **Place an entry where I'm standing.** Tour deliberately has no "use my
   location" on the web; the app could offer it once track recording exists,
   since the permission is already granted.

Offline maps (downloading tiles for an area) would be valuable but are
large, and the OpenFreeMap, Terrain Tiles, and USGS terms need reading for
bulk download first.

## Phase 4: store requirements

| Requirement | Where it stands |
|---|---|
| In-app account deletion (Apple) | Done: Profile's Delete account card. |
| Sign in with Apple | Not needed while sign-in is email and password only. Needed if Google or another social sign-in is ever added. |
| Privacy policy URL | `#/privacy`. Update it (and bump `PRIVACY_UPDATED`) for location tracks, photos, and anything else the app collects. |
| Apple's App Privacy labels and Google's Data safety form | Fill in from the Privacy Policy: email, username, city and state, trip records, location (if tracking ships). No tracking, no ads. |
| Permission strings | `NSLocationWhenInUseUsageDescription`, `NSLocationAlwaysAndWhenInUseUsageDescription`, and camera, worded in the app's voice. |
| Age rating | Questionnaires in both consoles; expect 4+ / Everyone. |
| Review account | Apple's reviewer needs a working sign-in. Create a real (not `is_test`) review account in production with a trip in each phase; don't use the seeded test accounts, which never reach the cloud databases. |
| Icons and screenshots | Generate from the existing sources with a script beside `marketing/web/make_web_images.mjs`. |
| Terms | Add the app stores' required end-user terms (Apple's standard EULA can be referenced). |

## Phase 5: releasing

- **Beta first**: TestFlight (iOS) and Play's internal testing track, on a
  small group, before any public listing.
- **Every app change goes through review** (Apple's usually takes a day or
  two). The release order becomes: Innovate (web), then production (web and
  API), then a store build. A web-only change still ships to the web at
  once; the app picks it up at its next build.
- **Old app versions stay installed for months.** The API must keep
  answering the shapes old app builds send and expect. Additive
  migrations (gotcha 9) already point that way; add a minimum supported app
  version to `/api/auth/options` so a very old build can ask to be updated
  instead of failing.
- **Live updates** (pushing new web files without a store build, such as
  Capgo or Appflow) are allowed for web content within Apple's rules, but
  add a moving part. Leave them out at first.
- Signing keys: the Android upload key and the iOS certificates go in a
  password manager, never in the repo. Play App Signing holds the release
  key.

## Order of work

1. Phase 0 accounts (start now; the D-U-N-S wait runs in parallel).
2. Phase 1 shell, running on a simulator and a phone against Innovate.
3. Phase 2 bearer sign-in, merged and live on Innovate and production
   (harmless for the web).
4. Phase 3 GPS track recording, behind a flag on the web side if it touches
   shared code.
5. Phase 4 paperwork and the Privacy Policy update.
6. TestFlight and Play internal testing, then the public listings.
7. Next release: offline field capture.

## Open questions

- Which name the store listing uses ("ColdSmoke Labs" or a shorter app name)
  and which subtitle.
- Whether the app is free with no in-app purchases. Any paid feature in the
  app later must use Apple's and Google's in-app purchase.
- Whether track recording ships in the first release or the first release
  waits for it. Without it (or another native feature), expect a 4.2
  rejection from Apple.
