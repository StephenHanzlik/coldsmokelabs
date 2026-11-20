// Which deployment this is. Innovate (innovate.coldsmokelabs.io) is the
// testing site: the same build as production, with open sign-up and the
// features production hides (Community, the avalanche paths, and the
// technical notes), on its own database. The build is the same for both, so
// the host name says which one is running. VITE_INNOVATE=1 shows the
// Innovate marks locally.
export const IS_INNOVATE =
  (typeof location !== 'undefined' && location.hostname === 'innovate.coldsmokelabs.io') || import.meta.env.VITE_INNOVATE === '1'

export const INNOVATE_NOTE = 'Innovate: new features in testing, so things can change or break, and the data here can be reset.'
