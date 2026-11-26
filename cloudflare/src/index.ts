import { Container } from '@cloudflare/containers'

// Outbound interception (FLOWPY_HOST below) needs the library's proxy
// exported from the Worker's entry.
export { ContainerProxy } from '@cloudflare/containers'

// Single global instance -- this backend is stateless-ish, not per-user/session,
// so there's no need for session affinity via getByName(userId).
const INSTANCE_NAME = 'singleton'

// The Flow-Py runout service (flowpy-service/), as the backend calls it.
// The host exists only inside the backend's container: its requests there
// are handed to the FlowPyContainer below, so the service has no public
// address. The backend learns the URL from FLOWPY_URL, which is set only
// where RUNOUT_ENABLED is "true".
const FLOWPY_HOST = 'flowpy.internal'

// The AvaFrame com4FlowPy service (avaframework-service/), Vertex's
// second engine, reached the same way: only the backend calls
// it, and only where RUNOUT_ENABLED is "true" (AVAFRAME_URL).
const AVAFRAME_HOST = 'avaframe.internal'

// The AvaFrame com1DFA service (com1dfa-service/), Vertex's third engine,
// reached the same way, and only where RUNOUT_ENABLED is "true"
// (COM1DFA_URL).
const COM1DFA_HOST = 'com1dfa.internal'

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

  // The backend's requests to the runout service. Its other outbound
  // traffic (the weather, snow, and avalanche data sources) goes straight
  // out, as before.
  //
  // Assigned in a static block, not declared as `static outboundByHost =`:
  // with target ES2022 a static field is defined as the subclass's own
  // property, which skips Container's setter, so the library never
  // registers the handler. ContainerProxy then finds nothing for the host,
  // falls back to the internet, and the DNS lookup fails (Cloudflare's 530).
  static {
    this.outboundByHost = {
      [FLOWPY_HOST]: async (request: Request, env: Env): Promise<Response> => {
        if (env.RUNOUT_ENABLED !== 'true') return new Response('not found', { status: 404 })
        const flowpy = env.FLOWPY.getByName(INSTANCE_NAME)
        await flowpy.startAndWaitForPorts()
        return flowpy.fetch(request)
      },
      [AVAFRAME_HOST]: async (request: Request, env: Env): Promise<Response> => {
        if (env.RUNOUT_ENABLED !== 'true') return new Response('not found', { status: 404 })
        const avaframe = env.AVAFRAME.getByName(INSTANCE_NAME)
        await avaframe.startAndWaitForPorts()
        return avaframe.fetch(request)
      },
      [COM1DFA_HOST]: async (request: Request, env: Env): Promise<Response> => {
        if (env.RUNOUT_ENABLED !== 'true') return new Response('not found', { status: 404 })
        const com1dfa = env.COM1DFA.getByName(INSTANCE_NAME)
        await com1dfa.startAndWaitForPorts()
        return com1dfa.fetch(request)
      },
    }
  }
}

// Flow-Py and its Python wrapper. It runs only while a route is being
// checked: one run at a time, CPU-bound for a few minutes, then asleep
// (scale to zero) five minutes after the last. An in-flight run keeps it
// awake. It reads the USGS 3DEP elevation files over the internet.
export class FlowPyContainer extends Container {
  defaultPort = 8000
  requiredPorts = [8000]
  sleepAfter = '5m'
  enableInternet = true
  pingEndpoint = '/healthz'
}

// AvaFrame's com4FlowPy and its FastAPI wrapper, for Vertex:
// on demand, like Flow-Py, and asleep five minutes after the
// last run. It reads the USGS 3DEP elevation files over the internet.
// AVAFRAME_NCPU is how many processes a run uses; keep it equal to the
// instance type's vCPU in wrangler.jsonc.
export class AvaFrameContainer extends Container<Env> {
  defaultPort = 8000
  requiredPorts = [8000]
  sleepAfter = '5m'
  enableInternet = true
  pingEndpoint = '/healthz'

  constructor(ctx: ConstructorParameters<typeof Container<Env>>[0], env: Env) {
    super(ctx, env)
    this.envVars = { AVAFRAME_NCPU: env.AVAFRAME_NCPU ?? '1' }
  }
}

// AvaFrame's com1DFA and its FastAPI wrapper, for Vertex: on demand, like
// the others, and asleep five minutes after the last run. One simulation
// runs on one core. It reads the USGS 3DEP elevation files over the
// internet.
export class Com1DFAContainer extends Container<Env> {
  defaultPort = 8000
  requiredPorts = [8000]
  sleepAfter = '5m'
  enableInternet = true
  pingEndpoint = '/healthz'
}

interface Env {
  BACKEND: DurableObjectNamespace<BackendContainer>
  FLOWPY: DurableObjectNamespace<FlowPyContainer>
  AVAFRAME: DurableObjectNamespace<AvaFrameContainer>
  COM1DFA: DurableObjectNamespace<Com1DFAContainer>
  ASSETS: Fetcher
  DATABASE_URL: string
  // Email for the sign-up and password reset codes (Cloudflare Email
  // Service's REST API, called by the backend). The token and account ID
  // are secrets; without them the backend turns sign-up and reset off.
  CLOUDFLARE_ACCOUNT_ID?: string
  CLOUDFLARE_EMAIL_TOKEN?: string
  EMAIL_FROM?: string
  SIGNUP_ENABLED?: string
  // "true" turns Community on (the backend's COMMUNITY_ENABLED). On for
  // Innovate only; production keeps it hidden until it's ready.
  COMMUNITY_ENABLED?: string
  // "true" on Innovate only: every response, the static pages included,
  // tells search engines not to index it, so Innovate never competes with
  // the live site. Innovate runs this Worker for its static files too
  // (run_worker_first in wrangler.jsonc) so they get the header.
  NOINDEX?: string
  // "true" turns on the planned route's avalanche paths: the backend gets
  // FLOWPY_URL, and its requests to FLOWPY_HOST reach the Flow-Py
  // container. On for Innovate only.
  RUNOUT_ENABLED?: string
  // Comma-separated usernames: with RUNOUT_ENABLED, only these accounts get
  // the avalanche paths (the backend's RUNOUT_USERS). Unset, everyone does.
  RUNOUT_USERS?: string
  // Comma-separated usernames that can set the model's settings from the
  // app (the backend's RUNOUT_TUNERS). Unset, no one can.
  RUNOUT_TUNERS?: string
  // How many cores the AvaFrame container's runs use (its instance type's
  // vCPU). Unset, one.
  AVAFRAME_NCPU?: string
  // "true" turns on the Plan check (the backend's PLAN_CHECK_ENABLED). On
  // for Innovate only. Its text check calls Workers AI's REST API with
  // CLOUDFLARE_ACCOUNT_ID and the secret CLOUDFLARE_AI_TOKEN (an API token
  // with the Workers AI permission); without the token, only its rules run.
  PLAN_CHECK_ENABLED?: string
  CLOUDFLARE_AI_TOKEN?: string
}

// The backend's paths. Production's run_worker_first sends only these to the
// Worker; Innovate sends everything, and the rest is the static frontend.
const isBackendPath = (path: string) => path.startsWith('/api/') || path === '/healthz'

async function toBackend(request: Request, env: Env): Promise<Response> {
  const container = env.BACKEND.getByName(INSTANCE_NAME)

  // DATABASE_URL is a Worker secret, only readable here
  // at request time -- passed into the container's process env on start.
  await container.startWithEnv({
    PORT: '8080',
    DATABASE_URL: env.DATABASE_URL,
    // HTTPS-only session cookie, and no cross-origin callers: the app and
    // the API share this origin.
    COOKIE_SECURE: 'true',
    ALLOWED_ORIGINS: 'none',
    SIGNUP_ENABLED: env.SIGNUP_ENABLED ?? 'false',
    COMMUNITY_ENABLED: env.COMMUNITY_ENABLED ?? 'false',
    CLOUDFLARE_ACCOUNT_ID: env.CLOUDFLARE_ACCOUNT_ID ?? '',
    CLOUDFLARE_EMAIL_TOKEN: env.CLOUDFLARE_EMAIL_TOKEN ?? '',
    EMAIL_FROM: env.EMAIL_FROM ?? '',
    FLOWPY_URL: env.RUNOUT_ENABLED === 'true' ? `http://${FLOWPY_HOST}` : '',
    AVAFRAME_URL: env.RUNOUT_ENABLED === 'true' ? `http://${AVAFRAME_HOST}` : '',
    COM1DFA_URL: env.RUNOUT_ENABLED === 'true' ? `http://${COM1DFA_HOST}` : '',
    RUNOUT_USERS: env.RUNOUT_USERS ?? '',
    RUNOUT_TUNERS: env.RUNOUT_TUNERS ?? '',
    PLAN_CHECK_ENABLED: env.PLAN_CHECK_ENABLED ?? 'false',
    CLOUDFLARE_AI_TOKEN: env.PLAN_CHECK_ENABLED === 'true' ? (env.CLOUDFLARE_AI_TOKEN ?? '') : '',
  })

  return container.fetch(request)
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const backend = isBackendPath(new URL(request.url).pathname)
    const response = backend ? await toBackend(request, env) : await env.ASSETS.fetch(request)
    if (env.NOINDEX !== 'true') return response
    const marked = new Response(response.body, response)
    marked.headers.set('X-Robots-Tag', 'noindex, nofollow')
    return marked
  },
}
