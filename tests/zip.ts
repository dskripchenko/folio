import { crc32, inflateRawSync } from 'node:zlib'

/**
 * A ZIP read and checked as `unzip -t` does — every entry's sizes and CRC, its
 * local header against the central directory — without a program the system
 * may not have (Windows runners come without unzip).
 */
export function readZip(zip: Buffer): Map<string, Buffer> {
  const at = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]))
  if (at < 0 || at + 22 > zip.length) throw new Error('zip: no end of central directory')
  const count = zip.readUInt16LE(at + 10)
  const size = zip.readUInt32LE(at + 12)
  const start = zip.readUInt32LE(at + 16)
  if (start + size !== at) throw new Error('zip: the central directory is not where the end says')
  const entries = new Map<string, Buffer>()
  let p = start
  for (let i = 0; i < count; i++) {
    if (zip.readUInt32LE(p) !== 0x02014b50) throw new Error(`zip: entry ${i}: no central header`)
    const flags = zip.readUInt16LE(p + 8)
    const method = zip.readUInt16LE(p + 10)
    const crc = zip.readUInt32LE(p + 16)
    const packed = zip.readUInt32LE(p + 20)
    const unpacked = zip.readUInt32LE(p + 24)
    const nameLength = zip.readUInt16LE(p + 28)
    const extraLength = zip.readUInt16LE(p + 30)
    const commentLength = zip.readUInt16LE(p + 32)
    const local = zip.readUInt32LE(p + 42)
    const name = zip.toString(flags & 0x0800 ? 'utf8' : 'latin1', p + 46, p + 46 + nameLength)
    p += 46 + nameLength + extraLength + commentLength
    if (entries.has(name)) throw new Error(`zip: ${name} twice`)
    if (zip.readUInt32LE(local) !== 0x04034b50) throw new Error(`zip: ${name}: no local header`)
    const localNameLength = zip.readUInt16LE(local + 26)
    if (zip.readUInt16LE(local + 8) !== method || zip.toString(flags & 0x0800 ? 'utf8' : 'latin1', local + 30, local + 30 + localNameLength) !== name)
      throw new Error(`zip: ${name}: the local header differs from the central one`)
    const from = local + 30 + localNameLength + zip.readUInt16LE(local + 28)
    if (from + packed > start) throw new Error(`zip: ${name}: its data runs into the central directory`)
    const data = zip.subarray(from, from + packed)
    const content = method === 0 ? Buffer.from(data) : method === 8 ? inflateRawSync(data) : null
    if (!content) throw new Error(`zip: ${name}: method ${method}`)
    if (content.length !== unpacked) throw new Error(`zip: ${name}: ${content.length} bytes, ${unpacked} said`)
    if (crc32(content) !== crc) throw new Error(`zip: ${name}: bad CRC`)
    entries.set(name, content)
  }
  if (p !== at) throw new Error('zip: the central directory is longer than its entries')
  return entries
}

const NAME = '[A-Za-z_][\\w.:-]*'
const ATTR = new RegExp(`\\s+(${NAME})\\s*=\\s*(?:"([^"<]*)"|'([^'<]*)')`, 'g')
const OPEN = new RegExp(`^<(${NAME})((?:\\s+${NAME}\\s*=\\s*(?:"[^"<]*"|'[^'<]*'))*)\\s*(/?)>$`)
const CLOSE = new RegExp(`^</(${NAME})\\s*>$`)
const TEXT = /^(?:[^<&]|&(?:amp|lt|gt|quot|apos|#\d+|#x[\da-fA-F]+);)*$/

/**
 * An XML text checked for well-formedness as far as a document's parts need it:
 * one root, tags nested and closed, attributes quoted and not repeated, only
 * known entities — on every system, where xmllint may be missing.
 */
export function checkXml(xml: string): void {
  const body = xml.replace(/^\uFEFF?<\?xml[^?]*\?>/, '').replace(/<!--[\s\S]*?-->/g, '').replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '')
  const open: string[] = []
  let roots = 0
  let p = 0
  for (;;) {
    const lt = body.indexOf('<', p)
    const text = body.slice(p, lt < 0 ? body.length : lt)
    if (!TEXT.test(text) || (open.length === 0 && text.trim())) throw new Error(`xml: text out of place: ${JSON.stringify(text.slice(0, 40))}`)
    if (lt < 0) break
    const gt = body.indexOf('>', lt)
    if (gt < 0) throw new Error('xml: a tag left unfinished')
    const tag = body.slice(lt, gt + 1)
    const end = CLOSE.exec(tag)
    const start = end ? null : OPEN.exec(tag)
    if (end) {
      if (open.pop() !== end[1]) throw new Error(`xml: ${tag} closes no open element`)
    } else if (start) {
      const attrs = [...start[2]!.matchAll(ATTR)]
      if (new Set(attrs.map((a) => a[1])).size !== attrs.length) throw new Error(`xml: an attribute twice in ${tag}`)
      if (!attrs.every((a) => TEXT.test(a[2] ?? a[3] ?? ''))) throw new Error(`xml: an unknown entity in ${tag}`)
      if (open.length === 0) roots++
      if (!start[3]) open.push(start[1]!)
    } else throw new Error(`xml: not a tag: ${tag.slice(0, 60)}`)
    p = gt + 1
  }
  if (open.length) throw new Error(`xml: <${open.at(-1)}> never closed`)
  if (roots !== 1) throw new Error(`xml: ${roots} root elements`)
}
