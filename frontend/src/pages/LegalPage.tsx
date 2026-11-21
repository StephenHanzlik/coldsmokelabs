import { useEffect, useState, type ReactNode } from 'react'
import { api } from '../api/client'
import { useAuth } from '../api/auth'
import { CONTACT_EMAIL, LEGAL_ENTITY, PRIVACY_UPDATED, TERMS_UPDATED, TRADE_NAME } from '../api/legal'

// The Terms of Service and the Privacy Policy (#/terms, #/privacy). Open to
// anyone, signed in or not, since sign-in links to them.
//
// Community (sharing trips, and public profiles) is described only while
// COMMUNITY_ENABLED is on, and the avalanche paths only where everyone gets
// them (RUNOUT_ENABLED with no RUNOUT_USERS list, as on Innovate). Signed
// out, the flags come from GET /api/auth/options; until it answers, or if it
// fails, the pages read as if both are off, which is how production runs.

type Flag = 'community' | 'runout'
let options: Promise<Record<Flag, boolean>> | null = null
function useFeatureForAnyone(flag: Flag): boolean {
  const { state } = useAuth()
  const fromProfile = state.status === 'signed-in' ? !!state.user.features?.[flag] : null
  const [fromOptions, setFromOptions] = useState(false)
  useEffect(() => {
    if (fromProfile !== null) return
    let live = true
    options ??= api.authOptions().then(
      (o) => ({ community: !!o.community, runout: !!o.runout }),
      () => {
        options = null
        return { community: false, runout: false }
      },
    )
    options.then((on) => live && setFromOptions(on[flag]))
    return () => {
      live = false
    }
  }, [fromProfile, flag])
  return fromProfile ?? fromOptions
}

const Mail = () => <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
const us = `${LEGAL_ENTITY}, doing business as ${TRADE_NAME}`

function Doc({ title, updated, children }: { title: string; updated: string; children: ReactNode }) {
  return (
    <div className="page legal">
      <h1 className="page-title">{title}</h1>
      <p className="legal-updated">Last updated {updated}</p>
      {children}
    </div>
  )
}

export function TermsPage() {
  const community = useFeatureForAnyone('community')
  const runout = useFeatureForAnyone('runout')
  return (
    <Doc title="Terms of Service" updated={TERMS_UPDATED}>
      <p>
        These terms are an agreement between you and {us} (“we” or “us”) for your use of {TRADE_NAME} at coldsmokelabs.io (the
        “Service”). By creating an account or using the Service, you agree to them. If you don’t agree, don’t use the Service.
      </p>

      <section className="legal-callout" aria-labelledby="terms-risk">
        <h2 id="terms-risk">1. Backcountry travel can kill you</h2>
        <p>
          Travel in avalanche terrain is dangerous. Avalanches, weather, cold, falls, and other hazards can injure or kill you and the
          people with you, however well you plan. {TRADE_NAME} is a place to write down and organize your own planning, observations, and
          reflection. It is not an avalanche forecast, a weather forecast, a guide, training, or advice, and it doesn’t rate hazard or tell
          you whether to go.
        </p>
        <p>
          <strong>
            You are solely responsible for every decision you make in the mountains and for your own safety and that of your group. You
            use the Service, and travel in the backcountry, entirely at your own risk, and you knowingly and voluntarily assume all of
            those risks.
          </strong>{' '}
          Always read the official avalanche forecast for where you’re going, and get avalanche education and experience. The Service is no
          substitute for either.
        </p>
      </section>

      <h2>2. Information from others may be wrong</h2>
      <p>
        The Service shows information we don’t produce or check, including avalanche forecast zones and danger ratings from Avalanche.org, weather from
        Open-Meteo, snow data from USDA NRCS SNOTEL, road weather from state transportation departments, and maps, aerial imagery, and
        elevation data from OpenStreetMap, OpenFreeMap, OpenTopoMap, the USGS National Map, and the AWS Terrain Tiles. Any of it can be
        wrong, out of date, or missing. Slope-angle shading, elevations, route profiles, and forecasts at a point or along a route are
        computed from coarse elevation and model data and are approximations: real slopes can be steeper or gentler than shown, and small
        but deadly terrain features may not appear at all. Aerial imagery is mostly summer photography and can be years old.
        {runout &&
          ' Avalanche paths are modeled from USGS 3DEP elevation data by a simple model that can miss paths, show paths where none run, or misjudge how far an avalanche reaches. A route with no paths drawn is not a safe route.'}
        {community && ' Community trip reports are written by other users and may be inaccurate.'}
      </p>

      <h2>3. Your account</h2>
      <p>
        You must be at least 18 years old to use the Service. Keep your sign-in details to yourself; you’re responsible for what happens
        under your account. Tell us at <Mail /> if you think someone else has used it.
      </p>

      <h2>4. Your content</h2>
      <p>
        You own what you put into the Service: trips, plans, routes and tracks, observations, snow profiles, reflections, photos, and your
        profile (“your content”). You give us a worldwide, non-exclusive, royalty-free license to store, copy, process, and display your{' '}
        {community ? (
          <>
            content only as needed to run the Service for you, and, when you share a trip to Community, to show that trip report to other
            signed-in users. That license ends for a trip when you make it private again, and for all your content when it’s deleted,
            except for copies in backups that are removed in the normal course.
          </>
        ) : (
          <>
            content only as needed to run the Service for you. That license ends when your content is deleted, except for copies in backups
            that are removed in the normal course.
          </>
        )}
      </p>
      <p>
        {community ? 'Only share what you have the right to share.' : 'Only add what you have the right to add.'} Don’t post anything unlawful, anything that infringes someone else’s rights, other
        people’s personal information without their permission, or anything meant to mislead or harass.
      </p>

      <h2>5. Using the Service fairly</h2>
      <p>
        Don’t try to get into accounts or data that aren’t yours, interfere with or overload the Service, scrape it, or use it to build a
        competing service. We may suspend or close an account that breaks these terms, and remove content that does.
      </p>

      <h2>6. Our property</h2>
      <p>
        The Service, its software, design, text, and the {TRADE_NAME} name and marks belong to {LEGAL_ENTITY}. These terms don’t give you
        any right to them beyond using the Service as offered. Other names, such as avalanche centers and data providers, belong to their
        owners and are used only to identify them.
      </p>
      <p>
        {TRADE_NAME} is an independent tool. It is not affiliated with, endorsed by, or sponsored by any avalanche education organization,
        avalanche center, or data provider.
      </p>

      <h2>7. No warranty</h2>
      <p className="legal-caps">
        The Service is provided “as is” and “as available,” without warranties of any kind, express or implied, including any warranty of
        merchantability, fitness for a particular purpose, accuracy, availability, or non-infringement. We don’t promise the Service will be
        uninterrupted, secure, or error-free, or that any information in it is accurate or current. Don’t rely on the Service being
        reachable when you need it.
      </p>

      <h2>8. Limits on our liability</h2>
      <p className="legal-caps">
        To the fullest extent the law allows, you release {LEGAL_ENTITY} and its members, managers, and contributors from any claim for
        injury, death, or loss arising out of backcountry travel or out of decisions you or your group make, whether or not you used the
        Service to plan them. To the same extent, we are not liable for any indirect, incidental, special, consequential, or punitive
        damages, or for lost data, and our total liability for any claim relating to the Service is limited to the greater of the amount
        you paid us for the Service in the twelve months before the claim, or $50.
      </p>

      <h2>9. Indemnity</h2>
      <p>
        You agree to defend and hold us harmless from claims by others arising out of your content, your use of the Service, or your
        breach of these terms.
      </p>

      <h2>10. Changes and ending</h2>
      <p>
        We may change the Service or these terms. If we change the terms in a way that matters, we’ll update the date above and tell you in
        the Service or by email; using the Service after that means you accept the new terms. You can stop using the Service at any time
        and delete your account from your Profile. We may stop offering the Service at any time.
      </p>

      <h2>11. Law and disputes</h2>
      <p>
        These terms are governed by the laws of the State of Colorado, without regard to its conflict-of-laws rules. Any dispute will be
        heard only in the state or federal courts located in Colorado, and you and we consent to their jurisdiction. If any part of these
        terms can’t be enforced, the rest still applies.
      </p>

      <h2>12. Contact</h2>
      <p>
        {us}, Colorado. <Mail />
      </p>
    </Doc>
  )
}

export function PrivacyPage() {
  const community = useFeatureForAnyone('community')
  const runout = useFeatureForAnyone('runout')
  return (
    <Doc title="Privacy Policy" updated={PRIVACY_UPDATED}>
      <p>
        This policy explains what {us} (“we”) collects when you use {TRADE_NAME}, why, and what you can do about it. We don’t sell your
        information, show you ads, or use tracking or analytics tools.
      </p>

      <h2>What we collect</h2>
      <ul>
        <li>
          <strong>Your account:</strong> your username, email address, password (stored only as a one-way hash, never readable), and the
          optional city, state, and profile photo you add. Photos are cropped and re-encoded when you upload them, which removes their
          embedded location and camera data.
        </li>
        <li>
          <strong>Your trips:</strong> everything you enter in Plan, Tour, and Reflect, including the names of the people in your group,
          the routes and GPS tracks you add or draw, and the locations of your observations and snow tests. GPS tracks show where you
          traveled and when.
        </li>
        <li>
          <strong>Your email choices:</strong> whether you’ve asked for product news (occasional emails about new features), and when
          you turned it on. The box for it is ticked when you sign up, and you can untick it there, or turn it off on your Profile page
          at any time. Emails your account needs, such as sign-in and password reset codes, are sent either way.
        </li>
        <li>
          <strong>To keep you signed in:</strong> one cookie holding a random session token. It’s needed for the Service to work, and
          it isn’t used to track you elsewhere.
        </li>
        <li>
          <strong>Technical data:</strong> like any website, our hosting provider receives your IP address and basic request details,
          which we use to run and protect the Service, for example to limit repeated sign-in attempts.
        </li>
      </ul>

      <h2>Stored in your browser</h2>
      <p>
        The Service keeps a copy of your plan drafts, the route you’re working on in the Route planner, and a few display preferences
        (such as map settings) in your browser’s local storage, so the app opens quickly. The Route planner’s route is saved to your
        account only when you start a trip with it; until then, only the three points on it that are forecast reach our server. Clearing
        your browser’s site data removes all of these from that browser.
      </p>
      <p>
        The demo, which needs no account, runs on sample trips kept in your browser’s local storage. Nothing you enter in it is sent to
        our server or saved to an account; the only thing it asks our server for is the avalanche forecast zones. Its weather and SNOTEL
        readings are made up.
      </p>

      <h2>Who can see it</h2>
      <ul>
        <li>
          <strong>{community ? 'Private by default.' : 'Private.'}</strong> Your trips are visible only to you and anyone you add to a
          trip.
        </li>
        {community && (
          <>
            <li>
              <strong>Community.</strong> If you share a finished trip to Community, other signed-in users can see its report: its
              name, place, and date, the routes and track, the field record with its notes and locations, the forecast danger and
              problems, and your lesson learned, along with how many were in your party and your username. The names you list in your
              group are never shown, so keep them out of the notes you share too. Making the trip private again removes it from
              Community.
            </li>
            <li>
              <strong>Your public profile.</strong> Other signed-in users can see your username, city and state, and photo. Your email
              address is never shown.
            </li>
          </>
        )}
      </ul>

      <h2>Services we use</h2>
      <p>We rely on a few providers to run the Service, and share with them only what each needs:</p>
      <ul>
        <li>
          Cloudflare, to host the Service and send sign-in and password reset emails, and product news if you ask for it (your email
          address).
        </li>
        <li>Neon, to host the database where your account and trips are stored.</li>
        <li>
          Open-Meteo, for weather forecasts. Our server sends it the coordinates and elevations being forecast, never who you are.
        </li>
        <li>
          Map, imagery, and elevation tile providers (OpenFreeMap, OpenTopoMap, the USGS National Map, and the AWS Terrain Tiles). Your
          browser loads map tiles directly
          from them, so they receive your IP address and the map area you view, as with any online map.
        </li>
        {runout && (
          <li>
            The USGS 3DEP elevation files, when you check a planned route for avalanche paths. Our server reads the elevation data for
            the area around the route, never who you are.
          </li>
        )}
      </ul>
      <p>
        We may disclose information if the law requires it, or to protect someone’s safety. If the Service is ever transferred to a new
        owner, this policy will continue to apply to the information you gave us.
      </p>

      <h2>Keeping it and deleting it</h2>
      <p>
        We keep your account and trips until you delete them. You can delete trips, field entries, routes, and your photo in the app at
        any time, and delete your whole account at the bottom of your Profile page. That removes the account, your trips
        {community ? ' and their Community shares' : ''}, and the entries you wrote on other people’s trips, at once and for good. Deleted data leaves our backups as
        they cycle out. To get a copy of your information, email <Mail />; we’ll send it within 30 days.
      </p>

      <h2>Security</h2>
      <p>
        Connections are encrypted, passwords are hashed, and access to every trip is checked on each request. No system is perfectly
        secure, so please use a password you don’t use anywhere else.
      </p>

      <h2>Children</h2>
      <p>
        The Service is for adults. We don’t knowingly collect information from anyone under 18; if you believe we have, email us and we’ll
        delete it.
      </p>

      <h2>Changes</h2>
      <p>We’ll update the date above when this policy changes, and tell you in the Service or by email if a change matters.</p>

      <h2>Contact</h2>
      <p>
        {us}, Colorado. <Mail />
      </p>
    </Doc>
  )
}
