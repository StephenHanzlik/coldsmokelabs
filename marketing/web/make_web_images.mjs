// Makes the landing page's images, the link-preview card, and the favicons
// from the full-size sources in ./source, into frontend/public.
//
//   node marketing/web/make_web_images.mjs
//
// sharp comes from the Worker's node_modules (cloudflare/), so run
// `npm ci` there first. Nothing in the frontend depends on it.
import { createRequire } from 'node:module'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const require = createRequire(join(here, '../../cloudflare/package.json'))
const sharp = require('sharp')

const src = (f) => join(here, 'source', f)
const pub = join(here, '../../frontend/public')
const images = join(pub, 'images')
mkdirSync(images, { recursive: true })

// Landing images: WebP, sized for the widths the page draws them at.
const webp = { quality: 72, effort: 6 }
for (const w of [1280, 1920, 2560]) {
  await sharp(src('hero-pine-trees.jpg')).resize({ width: w }).webp(webp).toFile(join(images, `hero-pine-trees-${w}.webp`))
}
// The Plan tab, captured at 1200 x 988 CSS pixels at 2x, below the top bar.
for (const w of [1200, 2400]) {
  await sharp(src('plan-preview.png')).resize({ width: w }).webp({ quality: 82, effort: 6 }).toFile(join(images, `plan-preview-${w}.webp`))
}
for (const w of [1120, 2240]) {
  await sharp(src('reflect-map.jpg')).resize({ width: w }).webp(webp).toFile(join(images, `reflect-map-${w}.webp`))
}

// The mark from components/Icon.tsx, on a 24-unit grid.
const MARK = 'M1.5 20.5L9 7.5l4 6 3-4 6.5 11z'
const GRAPHITE = '#1c1f22'
const LIME = '#d6f25c'
const FONT = "-apple-system, 'Helvetica Neue', Helvetica, Arial, sans-serif"

// Link-preview card (Open Graph and Twitter): 1200 x 630, the hero photo
// under the landing page's left-hand shade, with the wordmark and headline.
const W = 1200
const H = 630
const overlay = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
  <defs>
    <linearGradient id="shade" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="rgb(14,26,48)" stop-opacity="0.82"/>
      <stop offset="0.55" stop-color="rgb(14,26,48)" stop-opacity="0.62"/>
      <stop offset="1" stop-color="rgb(14,26,48)" stop-opacity="0.18"/>
    </linearGradient>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#shade)"/>
  <g transform="translate(72 64) scale(1.75)">
    <path d="${MARK}" fill="none" stroke="${LIME}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
  </g>
  <text x="124" y="99" font-family="${FONT}" font-weight="700" font-size="32" fill="#fff" letter-spacing="-0.5">ColdSmoke Labs<tspan fill="${LIME}">.</tspan></text>
  <text font-family="${FONT}" font-weight="800" font-size="76" fill="#fff" letter-spacing="-2">
    <tspan x="72" y="290">Do the thinking</tspan>
    <tspan x="72" y="378">before the skin track.</tspan>
  </text>
  <text x="74" y="468" font-family="${FONT}" font-weight="500" font-size="30" fill="#e6ebef">The desktop companion to your backcountry field book.</text>
  <text x="74" y="560" font-family="ui-monospace, 'SF Mono', Menlo, monospace" font-weight="600" font-size="22" letter-spacing="4" fill="${LIME}">PLAN · TOUR · REFLECT</text>
</svg>`
await sharp(src('hero-pine-trees.jpg'))
  .resize({ width: W, height: H, fit: 'cover', position: 'attention' })
  .composite([{ input: Buffer.from(overlay) }])
  .jpeg({ quality: 84, mozjpeg: true })
  .toFile(join(pub, 'og-image.jpg'))

// Favicons: the lime mark on a graphite tile.
const tile = (size, radius) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="${size}" height="${size}">
  <rect width="24" height="24" rx="${radius}" fill="${GRAPHITE}"/>
  <g transform="translate(3.6 2.6) scale(0.7)"><path d="${MARK}" fill="none" stroke="${LIME}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></g>
</svg>
`
writeFileSync(join(pub, 'favicon.svg'), tile(32, 5))
// Apple draws its own rounded corners, so the touch icon is square.
await sharp(Buffer.from(tile(180, 0)), { density: 540 }).resize(180).png().toFile(join(pub, 'apple-touch-icon.png'))
// favicon.ico for clients that ask for it by name: one 32 px PNG in an ICO wrapper.
const png = await sharp(Buffer.from(tile(32, 5)), { density: 288 }).resize(32).png().toBuffer()
const ico = Buffer.alloc(22)
ico.writeUInt16LE(0, 0) // reserved
ico.writeUInt16LE(1, 2) // type: icon
ico.writeUInt16LE(1, 4) // one image
ico.writeUInt8(32, 6) // width
ico.writeUInt8(32, 7) // height
ico.writeUInt16LE(1, 10) // colour planes
ico.writeUInt16LE(32, 12) // bits per pixel
ico.writeUInt32LE(png.length, 14)
ico.writeUInt32LE(22, 18) // offset of the PNG
writeFileSync(join(pub, 'favicon.ico'), Buffer.concat([ico, png]))
