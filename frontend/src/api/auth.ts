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

// The signed-in user, for components only shown when someone is.
export function useUser(): Profile {
  const { state } = useAuth()
  if (state.status !== 'signed-in') throw new Error('useUser while signed out')
  return state.user
}
