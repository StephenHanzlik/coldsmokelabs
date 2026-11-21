// A small XML reader: enough for the pit files SnowPilot exports, and plain
// enough to run where there's no DOMParser (the Vitest tests run in Node).
// Names lose their namespace prefix ("caaml:Layer" is "Layer"), since each
// file uses one vocabulary and the prefixes vary between producers.

export interface XmlElement {
  name: string
  attrs: Record<string, string>
  children: XmlElement[]
  // The element's own text, entities decoded, without its children's.
  text: string
}

const localName = (qname: string) => qname.slice(qname.indexOf(':') + 1)

function decode(s: string): string {
  return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|lt|gt|amp|quot|apos);/g, (_, e: string) => {
    if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10))
    return { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }[e]!
  })
}

const ATTR = /([^\s=/>]+)\s*=\s*("([^"]*)"|'([^']*)')/g

// Parses a whole document and returns its root element. Throws on anything
// that isn't well-formed enough to trust.
export function readXml(src: string): XmlElement {
  const stack: XmlElement[] = []
  let root: XmlElement | null = null
  let i = 0
  const fail = (why: string): never => {
    throw new Error(`Not readable XML: ${why}`)
  }
  while (i < src.length) {
    const lt = src.indexOf('<', i)
    const text = src.slice(i, lt < 0 ? src.length : lt)
    if (text.trim()) {
      if (!stack.length) fail('text outside the root element')
      stack[stack.length - 1].text += decode(text)
    }
    if (lt < 0) break
    if (src.startsWith('<!--', lt)) {
      const end = src.indexOf('-->', lt)
      if (end < 0) fail('unclosed comment')
      i = end + 3
    } else if (src.startsWith('<![CDATA[', lt)) {
      const end = src.indexOf(']]>', lt)
      if (end < 0 || !stack.length) fail('stray CDATA')
      stack[stack.length - 1].text += src.slice(lt + 9, end)
      i = end + 3
    } else if (src.startsWith('<?', lt) || src.startsWith('<!', lt)) {
      // The XML declaration, processing instructions, and a DOCTYPE (with no
      // internal subset): nothing a pit needs.
      const end = src.indexOf('>', lt)
      if (end < 0) fail('unclosed declaration')
      i = end + 1
    } else if (src[lt + 1] === '/') {
      const end = src.indexOf('>', lt)
      if (end < 0) fail('unclosed end tag')
      const name = localName(src.slice(lt + 2, end).trim())
      const open = stack.pop()
      if (!open || open.name !== name) fail(`</${name}> closes nothing`)
      i = end + 1
    } else {
      // A start tag. Attribute values may hold ">", so find the end by quotes.
      let j = lt + 1
      let quote = ''
      for (; j < src.length; j++) {
        const c = src[j]
        if (quote) {
          if (c === quote) quote = ''
        } else if (c === '"' || c === "'") quote = c
        else if (c === '>') break
      }
      if (j >= src.length) fail('unclosed start tag')
      let body = src.slice(lt + 1, j)
      const selfClosing = body.endsWith('/')
      if (selfClosing) body = body.slice(0, -1)
      const nameEnd = body.search(/\s|$/)
      const el: XmlElement = { name: localName(body.slice(0, nameEnd)), attrs: {}, children: [], text: '' }
      for (const m of body.slice(nameEnd).matchAll(ATTR)) el.attrs[localName(m[1])] = decode(m[3] ?? m[4])
      if (stack.length) stack[stack.length - 1].children.push(el)
      else if (root) fail('more than one root element')
      else root = el
      if (!selfClosing) stack.push(el)
      i = j + 1
    }
  }
  if (stack.length) fail(`<${stack[stack.length - 1].name}> is never closed`)
  if (!root) fail('no root element')
  return root!
}

// The first child named `name`, or the first along a path of names.
export function child(el: XmlElement | undefined, ...path: string[]): XmlElement | undefined {
  let at = el
  for (const name of path) at = at?.children.find((c) => c.name === name)
  return at
}

export const children = (el: XmlElement | undefined, name: string): XmlElement[] => el?.children.filter((c) => c.name === name) ?? []

// The trimmed text at a path, or '' when it isn't there.
export const textAt = (el: XmlElement | undefined, ...path: string[]): string => child(el, ...path)?.text.trim() ?? ''
