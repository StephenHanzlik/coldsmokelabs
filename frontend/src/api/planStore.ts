import { PlanningForm, normalizePlanningForm } from './planForm'
import { demoKey } from './demo'
import type { PlanSnapshot } from './types'

// Plan drafts, one per trip. The browser keeps a copy in localStorage, so the
// Plan tab reads and writes it instantly, and syncs it with the trip's saved
// draft on the server (PUT /api/trips/{id}/plan/draft): pulled when a trip
// opens, pushed shortly after each save. Whichever was saved later wins (the
// server on a tie), so a
// draft made in one browser shows up in another.

export interface PlanDraft {
  form: PlanningForm
  savedAt: string | null
  signedOffAt: string | null
  // Set at sign-off; a signed-off plan is locked until it is reopened.
  snapshot: PlanSnapshot | null
}

// v2 since the clean start: v1 copies are of trips that no longer exist.
const key = (tripId: string) => demoKey(`coldsmokelabs.plan.v2.${tripId}`)

export function loadPlanDraft(tripId: string): PlanDraft {
  try {
    const raw = localStorage.getItem(key(tripId))
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PlanDraft>
      return {
        form: normalizePlanningForm(parsed.form),
        savedAt: parsed.savedAt ?? null,
        signedOffAt: parsed.signedOffAt ?? null,
        snapshot: parsed.snapshot ?? null,
      }
    }
  } catch {
    // Unreadable or blocked storage: start a fresh draft.
  }
  return { form: normalizePlanningForm(null), savedAt: null, signedOffAt: null, snapshot: null }
}

function writeLocal(tripId: string, draft: PlanDraft): boolean {
  try {
    localStorage.setItem(key(tripId), JSON.stringify(draft))
    return true
  } catch {
    return false
  }
}

// Saves the draft in this browser and, shortly after, on the server.
export function savePlanDraft(tripId: string, draft: PlanDraft): boolean {
  const ok = writeLocal(tripId, draft)
  if (draft.savedAt) schedulePush(tripId, draft)
  return ok
}

const later = (a: string | null | undefined, b: string | null | undefined) => (a ? Date.parse(a) : 0) > (b ? Date.parse(b) : 0)

// The client is imported lazily: it imports the mock API, which imports this.
const client = () => import('./client').then((m) => m.api)

const pushes = new Map<string, ReturnType<typeof setTimeout>>()
function schedulePush(tripId: string, draft: PlanDraft) {
  clearTimeout(pushes.get(tripId))
  pushes.set(
    tripId,
    setTimeout(() => {
      pushes.delete(tripId)
      // A failed push leaves the local copy newer, so the next sync retries it.
      client()
        .then((api) => api.putPlanDraft(tripId, draft))
        .catch(() => {})
    }, 800),
  )
}

// Pushes the draft now, ahead of a pending push, for a server call that
// reads the stored draft (the Plan check). Rejects if the push fails.
export async function flushPlanDraft(tripId: string): Promise<void> {
  clearTimeout(pushes.get(tripId))
  pushes.delete(tripId)
  if (!hasPlanDraft(tripId)) return
  const draft = loadPlanDraft(tripId)
  if (!draft.savedAt) return
  await (await client()).putPlanDraft(tripId, draft)
}

const syncs = new Map<string, Promise<void>>()

// Brings this browser's copy and the server's in line, once per trip per
// visit. Never rejects: offline, the local copy simply stands.
export function syncPlanDraft(tripId: string): Promise<void> {
  let p = syncs.get(tripId)
  if (!p) {
    p = (async () => {
      const api = await client()
      const remote = await api.getPlanDraft(tripId)
      const local = hasPlanDraft(tripId) ? loadPlanDraft(tripId) : null
      // A tie goes to the server: normally they're the same save, and a
      // re-seeded database keeps its save times.
      if (remote && remote.saved_at && !later(local?.savedAt, remote.saved_at)) {
        writeLocal(tripId, {
          form: normalizePlanningForm(remote.form),
          savedAt: remote.saved_at,
          signedOffAt: remote.signed_off_at,
          snapshot: remote.snapshot ?? null,
        })
      } else if (local?.savedAt && later(local.savedAt, remote?.saved_at)) {
        await api.putPlanDraft(tripId, local)
      }
    })().catch(() => {})
    syncs.set(tripId, p)
  }
  return p
}

export function hasPlanDraft(tripId: string): boolean {
  try {
    return localStorage.getItem(key(tripId)) !== null
  } catch {
    return false
  }
}

// For a deleted trip, whose draft would otherwise sit in storage for good.
export function clearPlanDraft(tripId: string) {
  try {
    localStorage.removeItem(key(tripId))
  } catch {
    // Storage unavailable: nothing was kept.
  }
}
