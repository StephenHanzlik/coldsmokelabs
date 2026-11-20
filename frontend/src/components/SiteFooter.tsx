import { COPYRIGHT_LINE, FEEDBACK_HREF } from '../api/legal'
import { formatRoute } from '../api/route'
import { INNOVATE_NOTE, IS_INNOVATE } from '../api/site'

// The fine print under every page but the landing, which carries its own in
// its graphite close: the copyright, the Terms, Privacy, and Feedback links, and the
// reminder that the app is no forecast and no one's affiliate.
export function LegalLinks() {
  return (
    <span className="legal-links">
      <a href={formatRoute({ view: 'terms' })}>Terms</a>
      <a href={formatRoute({ view: 'privacy' })}>Privacy</a>
      <a href={FEEDBACK_HREF}>Feedback</a>
    </span>
  )
}

export const INDEPENDENCE_NOTE =
  'Independent planning tool, not affiliated with any avalanche education organization or avalanche center. Not a forecast: always read the official avalanche forecast.'

export default function SiteFooter() {
  return (
    <footer className="site-footer">
      <span>{COPYRIGHT_LINE}</span>
      <LegalLinks />
      <span className="site-footer-note">{INDEPENDENCE_NOTE}</span>
      {IS_INNOVATE && <span className="site-footer-note">{INNOVATE_NOTE}</span>}
    </footer>
  )
}
