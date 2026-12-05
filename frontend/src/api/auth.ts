import { createContext, useContext } from 'react'
import type { Profile } from './types'

// Who's signed in, for any component that needs it. App owns the state and
// asks the API once on load (GET /api/me), then updates it as people sign in,
// edit their profile, or sign out, and when the API reports the session gone.

export type AuthState = { status: 'loading' } | { status: 'signed-out' } | { status: 'signed-in'; user: Profile }

export interface Auth {
  state: AuthState
  // A sign-in, sign-up, or profile edit hands back the new profile.
  setUser: (user: Profile) => void
  signOut: () => Promise<void>
}

export const AuthContext = createContext<Auth | null>(null)

export function useAuth(): Auth {
  const auth = useContext(AuthContext)
  if (!auth) throw new Error('useAuth outside AuthContext')
  return auth
}

// Whether Community is on: the shared trips list, public profiles, and
// sharing from Reflect. Off when signed out, since all of it needs an account.
export function useCommunity(): boolean {
  const { state } = useAuth()
  return state.status === 'signed-in' && !!state.user.features?.community
}

// The avalanche path check's technical notes (#/technical-notes) show only
// to the accounts that get the check itself (RUNOUT_USERS on the backend).
export function useRunout(): boolean {
  const { state } = useAuth()
  return state.status === 'signed-in' && !!state.user.features?.runout
}

// The technical notes are hidden from every account for now, whatever
// features.runout says: no link, and #/technical-notes goes to the trips.
// Set this to true to bring them back.
export const TECHNICAL_NOTES = false

export function useTechnicalNotes(): boolean {
  const runout = useRunout()
  return TECHNICAL_NOTES && runout
}

// Buddy Check's first step, the Plan check (PLAN_CHECK_ENABLED on the backend).
export function usePlanCheck(): boolean {
  const { state } = useAuth()
  return state.status === 'signed-in' && !!state.user.features?.plan_check
}

// The avalanche path check's model settings, for the accounts that try the
// model out (RUNOUT_TUNERS on the backend).
export function useRunoutTuning(): boolean {
  const { state } = useAuth()
  return state.status === 'signed-in' && !!state.user.features?.runout_tuning
}

// Vertex's second engine, AvaFrame (AVAFRAME_URL on the backend).
export function useAvaFrame(): boolean {
  const { state } = useAuth()
  return state.status === 'signed-in' && !!state.user.features?.avaframe
}

// Vertex's third engine, AvaFrame's com1DFA (COM1DFA_URL on the backend).
export function useCom1DFA(): boolean {
  const { state } = useAuth()
  return state.status === 'signed-in' && !!state.user.features?.com1dfa
}

// The signed-in user, for components only shown when someone is.
export function useUser(): Profile {
  const { state } = useAuth()
  if (state.status !== 'signed-in') throw new Error('useUser while signed out')
  return state.user
}
