import { Container } from '@cloudflare/containers'

// Single global instance -- this backend is stateless-ish, not per-user/session,
// so there's no need for session affinity via getByName(userId).
const INSTANCE_NAME = 'singleton'

export class BackendContainer extends Container {
  defaultPort = 8080
  requiredPorts = [8080]
  sleepAfter = '10m'
  enableInternet = true
  pingEndpoint = '/healthz'

  // Single entry point for starting with secrets -- setting this.envVars then
  // calling startAndWaitForPorts() means exactly one start() ever fires
  // (its own internal one). Calling start() explicitly first, then
  // startAndWaitForPorts() separately (which also calls start() internally),
  // risked two concurrent start attempts both binding :8080 in the same
  // container -- the loser crashing with "address already in use" (exit 1).
  async startWithEnv(envVars: Record<string, string>): Promise<void> {
    this.envVars = envVars
    await this.startAndWaitForPorts()
  }
}

interface Env {
  BACKEND: DurableObjectNamespace<BackendContainer>
  ASSETS: Fetcher
  DATABASE_URL: string
  SNOTEL_SYNC_ENABLED?: string
}

// DATABASE_URL is a Worker secret, only readable here at request time --
// passed into the container's process env on start.
function backendEnv(env: Env): Record<string, string> {
  return {
    PORT: '8080',
    DATABASE_URL: env.DATABASE_URL,
    // HTTPS-only session cookie, and no cross-origin callers: the app and
    // the API share this origin.
    COOKIE_SECURE: 'true',
    ALLOWED_ORIGINS: 'none',
    SNOTEL_SYNC_ENABLED: env.SNOTEL_SYNC_ENABLED === 'true' ? 'true' : 'false',
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const container = env.BACKEND.getByName(INSTANCE_NAME)
    await container.startWithEnv(backendEnv(env))
    return container.fetch(request)
  },

  // The hourly cron: wakes the backend so its SNOTEL sync can run. The sync
  // decides for itself whether a run is due (from the last one in the
  // database), so this only has to start the container and touch it; that
  // keeps it awake for sleepAfter, long enough for a run.
  async scheduled(_controller: ScheduledController, env: Env): Promise<void> {
    if (env.SNOTEL_SYNC_ENABLED !== 'true') return
    const container = env.BACKEND.getByName(INSTANCE_NAME)
    await container.startWithEnv(backendEnv(env))
    await container.fetch(new Request('http://backend/healthz'))
  },
}
