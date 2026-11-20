// Who runs the app, as the footer, the Terms, and the Privacy Policy name
// it. Keep these the exact names on file with the Colorado Secretary of
// State: the LLC, and the trade name it operates under.
export const LEGAL_ENTITY = 'Cold Mountain Software LLC'
export const TRADE_NAME = 'ColdSmoke Labs'
export const CONTACT_EMAIL = 'info@coldmountainsoftware.com'

// Where feedback, feature ideas, and bug reports go: the footer's Feedback
// link and the Profile page's Feedback card. The subject sorts them in the inbox.
export const FEEDBACK_HREF = `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent('ColdSmoke Labs feedback')}`

// The year in the copyright line: first publication, through this year once
// they differ.
const FIRST_YEAR = 2026
const thisYear = new Date().getFullYear()
export const COPYRIGHT_YEARS = thisYear > FIRST_YEAR ? `${FIRST_YEAR}–${thisYear}` : `${FIRST_YEAR}`

export const COPYRIGHT_LINE = `© ${COPYRIGHT_YEARS} ${LEGAL_ENTITY}, d/b/a ${TRADE_NAME}`

// When the Terms or the Privacy Policy last changed in substance. Bump it
// with any such change.
export const TERMS_UPDATED = 'November 20, 2026'
export const PRIVACY_UPDATED = 'November 20, 2026'
