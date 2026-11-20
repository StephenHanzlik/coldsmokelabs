import { useCallback, useEffect, useRef, useState } from 'react'
import { api, isNotFound } from './client'
import type { RouteRunout, RunoutModel } from './types'

// A trip's avalanche path check (RouteRunout): loads the stored one, starts
// a new one, and polls while one is out. A check takes minutes and runs on
// the server, so leaving the page doesn't stop it.
//
// `planKey` is anything that changes when the route, the problems, or the
// exposure do. The server reads the Plan draft as last synced, which trails
// an edit by a moment (planStore), so the check is read again a little
// after each change, to say whether it's stale and how it's judged now.

const POLL_MS = 8000
const SYNC_LAG_MS = 2500

export type RunoutState =
  | { status: 'loading' }
  // The server has no Flow-Py service (production, or mock mode).
  | { status: 'off' }
  | { status: 'ready'; runout: RouteRunout | null; starting: boolean; error: string | null }

export function useRouteRunout(tripId: string, planKey: string) {
  const [state, setState] = useState<RunoutState>({ status: 'loading' })
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  const load = useCallback(async () => {
    try {
      const runout = await api.getRouteRunout(tripId)
      if (alive.current) setState((s) => ({ status: 'ready', runout, starting: false, error: s.status === 'ready' ? s.error : null }))
    } catch (e) {
      if (!alive.current) return
      if (isNotFound(e)) setState({ status: 'off' })
      else setState((s) => (s.status === 'ready' ? s : { status: 'ready', runout: null, starting: false, error: String((e as Error).message ?? e) }))
    }
  }, [tripId])

  // First load, then again shortly after each change to the plan.
  const firstKey = useRef(planKey)
  useEffect(() => {
    if (planKey === firstKey.current) {
      void load()
      return
    }
    const t = window.setTimeout(() => void load(), SYNC_LAG_MS)
    return () => window.clearTimeout(t)
  }, [load, planKey])

  // Poll while a check is out.
  const pending = state.status === 'ready' && state.runout?.status === 'pending'
  useEffect(() => {
    if (!pending) return
    const t = window.setInterval(() => void load(), POLL_MS)
    return () => window.clearInterval(t)
  }, [pending, load])

  // `force` clears the stored check and runs it again, even when nothing
  // it reads has changed. `model` runs it with those settings.
  const start = useCallback(async (force = false, model?: RunoutModel) => {
    setState((s) =>
      s.status === 'ready' ? { ...s, runout: force ? null : s.runout, starting: true, error: null } : s,
    )
    try {
      const runout = await api.startRouteRunout(tripId, force, model)
      if (alive.current) setState({ status: 'ready', runout, starting: false, error: null })
    } catch (e) {
      if (alive.current) {
        setState((s) => (s.status === 'ready' ? { ...s, starting: false, error: String((e as Error).message ?? e) } : s))
      }
    }
  }, [tripId])

  return { state, start }
}
