// Captures the app screenshots the Reddit image is built from, at 2x,
// from the demo running on a mock-mode dev server:
//
//   (cd frontend && VITE_MOCK_API=1 npx vite --port 5190 --strictPort)
//   BASE=http://localhost:5190 node marketing/reddit/capture.mjs
//
// - source/red-lady-map.png: part of Red Lady Bowl's trip map on Reflect,
//   with every pin's label in full and no slope shading.
// - source/red-lady-roses.png: the two problem roses from the trip's report
//   on Your trips, side by side.
// - source/snow-pit.png: the demo's snow profile entry (on the Loveland Pass
//   trip's Tour), with the layers below.
//
// It drives headless Chrome over the DevTools protocol with Node's own
// WebSocket (Node 22 or later), so it needs no npm packages.
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const BASE = process.env.BASE ?? 'http://localhost:5190'
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const SCALE = 2
// The Reflect map's size in the still, in CSS pixels: twice the size the
// image shows, so it fits the route one zoom level closer, and the layout
// crops it to the stretch with the pins.
const MAP_W = Number(process.env.MAP_W ?? 2080)
const MAP_H = Number(process.env.MAP_H ?? 1640)
// The part of that map the image uses (the upper route, summit to TEST-01,
// with a margin), so the source stays small. reddit-post.html crops within it.
const MAP_PART = { x: 40, y: 180, width: 1060, height: 660 }
// Pin labels in the still, in CSS pixels; the app's own are 11.
const LABEL_PX = Number(process.env.LABEL_PX ?? 16)
const AREA_SHIFT = Number(process.env.AREA_SHIFT ?? 0)
// The still's ECT result and snow profile: a stable day (see below).
const ECT_RESULT = 'ECTN 22 down 35 cm'
const STABLE_LAYERS = [
  { top: 0, bottom: 6, hardness: 'F', grain_form: 'DFdc', grain_size_mm: 0.5, wetness: 'D', comment: 'Light snow overnight' },
  { top: 6, bottom: 18, hardness: '4F+', grain_form: 'DFbk', grain_size_mm: 0.5, wetness: 'D', comment: 'Wind-affected' },
  { top: 18, bottom: 34, hardness: '1F', grain_form: 'RGsr', grain_size_mm: 0.5, wetness: 'D', comment: 'Settled storm snow' },
  { top: 34, bottom: 36, hardness: 'P', grain_form: 'MFcr', comment: 'Thin crust; the ECT fractured here' },
  { top: 36, bottom: 60, hardness: '1F+', grain_form: 'RGsr', grain_size_mm: 0.5, wetness: 'D' },
  { top: 60, bottom: 110, hardness: 'P', grain_form: 'RGlr', grain_size_mm: 1, wetness: 'D', comment: 'Well bonded' },
  { top: 110, bottom: 145, hardness: '4F', grain_form: 'DHxr', grain_size_mm: 3, wetness: 'D', comment: 'Rounding depth hoar to the ground' },
]
const SNOW_DEPTH = 145
// The check-in, moved to where the GPS track crosses 11,300 ft on its
// northern line, and the slope to avoid's name.
const CHECK_IN = { title: 'Regroup after skiing one at a time', at: [-107.045272, 38.882646] }
const AREA_TITLE = 'Wind-loaded upper bowl'
// OBS-01's headline is its notes' first line.
const OBS_NOTES = 'Wind loading in bowl\nPillows on the east side.'
// The demo's Loveland Pass trip (api/demoData.ts).
const LOVELAND = '7e570002-0000-4000-8000-000000000102'

const profile = mkdtempSync(join(tmpdir(), 'csl-capture-'))
const chrome = spawn(CHROME, [
  '--headless=new',
  // Port 0: Chrome picks a free port and writes it to DevToolsActivePort, so
  // a run never attaches to another run's browser and its stored demo.
  '--remote-debugging-port=0',
  `--user-data-dir=${profile}`,
  '--hide-scrollbars',
  '--no-first-run',
  'about:blank',
], { stdio: 'ignore' })
// Close this run's Chrome and its profile however the run ends, errors too.
process.on('exit', () => {
  chrome.kill()
  // Chrome may still be writing as it closes; the folder is in the system's
  // temp directory, so a leftover is harmless.
  try {
    rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  } catch {}
})

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function target() {
  for (let i = 0; i < 50; i++) {
    try {
      const port = readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]
      const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json()
      const page = list.find((t) => t.type === 'page')
      if (page) return page.webSocketDebuggerUrl
    } catch {}
    await sleep(200)
  }
  throw new Error('Chrome did not start')
}

const ws = new WebSocket(await target())
await new Promise((r) => ws.addEventListener('open', r, { once: true }))
let seq = 0
const pending = new Map()
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data)
  if (m.id && pending.has(m.id)) {
    const { resolve, reject } = pending.get(m.id)
    pending.delete(m.id)
    m.error ? reject(new Error(m.error.message)) : resolve(m.result)
  }
})
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const id = ++seq
    pending.set(id, { resolve, reject })
    ws.send(JSON.stringify({ id, method, params }))
  })
const evaluate = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? 'evaluate failed')
  return r.result.value
}
const waitFor = async (expr, ms = 15000) => {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (await evaluate(`!!(${expr})`)) return
    await sleep(200)
  }
  throw new Error(`timed out waiting for ${expr}`)
}
const viewport = (width, height) =>
  send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: SCALE, mobile: false })
// Saves an element, or only `part` of it ({ x, y, width, height } in CSS
// pixels from the element's top left).
const shot = async (file, selector, part) => {
  const box = await evaluate(`(() => {
    const r = ${selector}.getBoundingClientRect()
    const p = ${JSON.stringify(part ?? null)} ?? { x: 0, y: 0, width: r.width, height: r.height }
    return { x: r.left + scrollX + p.x, y: r.top + scrollY + p.y, width: p.width, height: p.height }
  })()`)
  const { data } = await send('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: true,
    clip: { ...box, scale: 1 },
  })
  writeFileSync(join(here, 'source', file), Buffer.from(data, 'base64'))
  console.log('wrote', file, `${Math.round(box.width)}x${Math.round(box.height)} CSS px`)
}
// Hides the demo's guide cards and the map's zoom buttons and attribution
// toggles, which read as clutter in a still. The attribution line stays.
const tidy = () =>
  evaluate(`(() => {
    const s = document.createElement('style')
    s.textContent = '.demo-guide, [class*=demo-guide], .maplibregl-ctrl-top-right, .topo-toggles, .topbar, .top-bar, header.app-top { display: none !important }'
    document.head.append(s)
  })()`)

await send('Page.enable')
await send('Runtime.enable')
await viewport(1320, 1400)

// Slope angle shading off, then enter the demo; it reloads itself onto Your
// trips.
await send('Page.navigate', { url: `${BASE}/` })
await waitFor(`document.readyState === 'complete'`)
await evaluate(`localStorage.setItem('coldsmokelabs.slopeShading', '0')`)
await send('Page.navigate', { url: 'about:blank' })
await send('Page.navigate', { url: `${BASE}/#/demo` })
await waitFor(`location.hash.startsWith('#/trips') && document.querySelectorAll('tbody tr').length >= 4`)
await sleep(800)

// The image tells a stable day, so rewrite parts of this browser's copy of
// the demo, then reload: Red Lady's ECT didn't propagate, the profile has no
// layer of concern, and the plan's check-in and slope to avoid are moved and
// renamed. The repo's demo data is
// unchanged.
await evaluate(`(() => {
  const key = Object.keys(localStorage).find((k) => k.includes('db.v3'))
  const db = JSON.parse(localStorage.getItem(key))
  const all = Object.values(db).filter(Array.isArray).flat()
  const ect = all.find((x) => x?.results?.result === 'ECTP 14 down 40 cm')
  ect.results.result = ${JSON.stringify(ECT_RESULT)}
  ect.notes = 'Fractured, no propagation.'
  const obs = all.find((x) => x?.observation_type && x.notes?.startsWith('Wind-loaded ridge'))
  obs.notes = ${JSON.stringify(OBS_NOTES)}
  const pit = all.find((x) => x?.results?.profile)
  pit.notes = 'Settled and well bonded\\nDug to the ground beside the test slope.'
  pit.results.profile = { version: 1, snow_depth_cm: ${SNOW_DEPTH}, layers: ${JSON.stringify(STABLE_LAYERS)} }
  localStorage.setItem(key, JSON.stringify(db))
  // Red Lady's Plan draft, and the sign-off copy of it.
  const planKey = Object.keys(localStorage).find((k) => k.endsWith('plan.v2.demo-trip-red-lady'))
  const plan = JSON.parse(localStorage.getItem(planKey))
  for (const f of [plan.form, plan.snapshot?.form, plan.snapshot].filter(Boolean)) {
    for (const c of f.check_ins ?? []) Object.assign(c, ${JSON.stringify(CHECK_IN)})
    for (const a of f.avoid_map_areas ?? []) a.title = ${JSON.stringify(AREA_TITLE)}
  }
  localStorage.setItem(planKey, JSON.stringify(plan))
})()`)
await send('Page.reload')
await waitFor(`location.hash.startsWith('#/trips') && document.querySelectorAll('tbody tr').length >= 4`)
await sleep(800)
await tidy()

// Open Red Lady Bowl's row and let the map's tiles settle.
await evaluate(`(() => {
  const row = [...document.querySelectorAll('tbody tr')].find((tr) => tr.textContent.includes('Red Lady Bowl'))
  row.querySelector('td:last-child button').click()
})()`)
await waitFor(`document.querySelector('.row-report-body .maplibregl-canvas')`)
await sleep(8000)
await evaluate(`document.querySelector('.row-report-body').closest('.card').scrollIntoView()`)
await sleep(1000)
// The two roses alone, side by side, on white: the center and danger beside
// them are set in the image's own type.
await evaluate(`(() => {
  const box = document.createElement('div')
  box.id = 'roses-still'
  box.className = 'report-roses'
  box.style.cssText = 'position: absolute; left: 0; top: 0; z-index: 9999; display: flex; flex-direction: row; gap: 28px; width: auto; padding: 6px 8px; background: #fff'
  for (const c of document.querySelector('.row-report-body .report-roses').children) {
    if (c.classList.contains('report-side')) continue
    const copy = c.cloneNode(true)
    copy.style.width = '132px'
    box.append(copy)
  }
  document.querySelector('.row-report-body .report-figure').append(box)
  scrollTo(0, 0)
})()`)
await sleep(500)
await shot('red-lady-roses.png', `document.getElementById('roses-still')`)

// Red Lady Bowl's map on Reflect, made large before it mounts so it fits the
// route at that size. Labels in full and larger, for a still read on a phone.
await evaluate(`(() => {
  const s = document.createElement('style')
  s.id = 'big-map'
  s.textContent = [
    '.route-map-box { width: ${MAP_W}px !important; height: ${MAP_H}px !important; max-width: none !important; max-height: none !important; aspect-ratio: auto !important }',
    '.ws-aside { display: none !important }',
    '.record-pin span, .area-label, .maplibregl-marker span { max-width: none !important; font-size: ${LABEL_PX}px !important; padding: 3px 8px !important; border-width: 1.5px !important }',
    '.record-pin span b, .area-label b { font-size: 0.92em !important; font-weight: 800 !important }',
    // An area's label is centred on the area; AREA_SHIFT moves it right when
    // the area sits at the map's edge. A margin, since MapLibre owns the
    // marker's transform.
    '.area-label { margin-left: ${AREA_SHIFT}px !important }',
  ].join('\\n')
  document.head.append(s)
  location.hash = '#/trips/demo-trip-red-lady/reflect'
})()`)
await waitFor(`document.querySelector('.route-map-box .maplibregl-canvas')`)
await sleep(9000)
await evaluate(`document.querySelector('.route-map-box').scrollIntoView()`)
await sleep(1000)
await shot('red-lady-map.png', `document.querySelector('.route-map-box')`, MAP_PART)

// Loveland Pass's snow profile, on Tour, at the page's own width.
await evaluate(`document.getElementById('big-map').remove(); location.hash = '#/trips/${LOVELAND}/tour'`)
await waitFor(`document.querySelector('.sp-wrap')`)
await viewport(1100, 1400)
await sleep(1500)
await tidy()
await shot('snow-pit.png', `document.querySelector('.sp-wrap').closest('li.entry')`)

ws.close()
// The Chrome child keeps Node's event loop alive; exit, and the exit hook
// closes it.
process.exit(0)
