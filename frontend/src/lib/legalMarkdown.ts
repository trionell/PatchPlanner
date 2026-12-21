/**
 * The part of Markdown the two legal texts use, and no more (legal/README.md
 * lists it): `##`/`###` headings, paragraphs, `- ` lists whose items wrap onto
 * indented lines, pipe tables, `**bold**`, `*italic*` and `[links](href)`. The
 * server has already removed the title, the version line and every comment.
 */

export type Inline =
  | { kind: 'text'; text: string }
  | { kind: 'strong'; text: string }
  | { kind: 'em'; text: string }
  | { kind: 'link'; text: string; href: string }

export type Block =
  | { kind: 'h2'; id: string; text: Inline[]; plain: string }
  | { kind: 'h3'; text: Inline[] }
  | { kind: 'p'; text: Inline[] }
  | { kind: 'ul'; items: Inline[][] }
  | { kind: 'table'; head: Inline[][]; headPlain: string[]; rows: Inline[][][] }

const INLINE = /\*\*(.+?)\*\*|\*(.+?)\*|\[([^\]]+)\]\(([^)\s]+)\)/g

export function parseInline(text: string): Inline[] {
  const out: Inline[] = []
  let last = 0
  for (const m of text.matchAll(INLINE)) {
    const at = m.index ?? 0
    if (at > last) out.push({ kind: 'text', text: text.slice(last, at) })
    if (m[1] != null) out.push({ kind: 'strong', text: m[1] })
    else if (m[2] != null) out.push({ kind: 'em', text: m[2] })
    else out.push({ kind: 'link', text: m[3], href: m[4] })
    last = at + m[0].length
  }
  if (last < text.length) out.push({ kind: 'text', text: text.slice(last) })
  return out
}

/** The text of a run with its marks removed: a contents entry, a table's column label. */
export function plainText(text: string): string {
  return parseInline(text)
    .map((x) => x.text)
    .join('')
}

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((c) => c.trim())

export function parseLegal(body: string, idPrefix: string): Block[] {
  const blocks: Block[] = []
  let para: string[] = []
  let list: string[] | null = null
  let table: string[][] | null = null
  let sections = 0

  const flush = () => {
    if (para.length) blocks.push({ kind: 'p', text: parseInline(para.join(' ')) })
    if (list) blocks.push({ kind: 'ul', items: list.map(parseInline) })
    if (table) {
      const [head, ...rows] = table
      blocks.push({
        kind: 'table',
        head: head.map(parseInline),
        headPlain: head.map(plainText),
        rows: rows.map((r) => r.map(parseInline)),
      })
    }
    para = []
    list = null
    table = null
  }

  for (const raw of body.split('\n')) {
    const line = raw.trimEnd()
    if (!line.trim()) {
      flush()
      continue
    }
    if (line.startsWith('### ')) {
      flush()
      blocks.push({ kind: 'h3', text: parseInline(line.slice(4)) })
      continue
    }
    if (line.startsWith('## ')) {
      flush()
      blocks.push({ kind: 'h2', id: `${idPrefix}-${sections++}`, text: parseInline(line.slice(3)), plain: plainText(line.slice(3)) })
      continue
    }
    if (line.startsWith('|')) {
      if (para.length || list) flush()
      // The rule under a table's head row.
      if (/^\|[\s:|-]+\|$/.test(line)) continue
      table = table ?? []
      table.push(cells(line))
      continue
    }
    if (line.startsWith('- ')) {
      if (para.length || table) flush()
      list = list ?? []
      list.push(line.slice(2).trim())
      continue
    }
    if (list && /^\s{2}/.test(raw)) {
      list[list.length - 1] += ' ' + line.trim()
      continue
    }
    if (list || table) flush()
    para.push(line.trim())
  }
  flush()
  return blocks
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** `2026-12-21` → `21 Dec 2026`. A calendar date, so no time zone moves it. */
export function formatLegalDate(isoDate: string): string {
  const [y, m, d] = isoDate.slice(0, 10).split('-').map(Number)
  if (!y || !m || !d) return isoDate
  return `${d} ${MONTHS[m - 1]} ${y}`
}
