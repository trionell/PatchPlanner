import { describe, expect, it } from 'vitest'
import { formatLegalDate, parseInline, parseLegal } from './legalMarkdown'

describe('parseInline', () => {
  it('reads bold, italic and links between text', () => {
    expect(parseInline('Use *Download my data* or see the [Privacy Policy](/privacy). **You own it.**')).toEqual([
      { kind: 'text', text: 'Use ' },
      { kind: 'em', text: 'Download my data' },
      { kind: 'text', text: ' or see the ' },
      { kind: 'link', text: 'Privacy Policy', href: '/privacy' },
      { kind: 'text', text: '. ' },
      { kind: 'strong', text: 'You own it.' },
    ])
  })
})

describe('parseLegal', () => {
  const body = `## 1. Your account

- You sign in with a Google account. We get your name,
  email address and picture.
- One person per account.

A paragraph that
wraps.

| Data | Kept for |
|---|---|
| Sessions | until you sign out |
| **Backups** | 30 days |

### A sub-heading`

  const blocks = parseLegal(body, 't')

  it('numbers the sections for the contents', () => {
    expect(blocks[0]).toMatchObject({ kind: 'h2', id: 't-0', plain: '1. Your account' })
  })

  it('joins a list item continued on an indented line', () => {
    expect(blocks[1]).toMatchObject({ kind: 'ul' })
    const list = blocks[1] as Extract<(typeof blocks)[number], { kind: 'ul' }>
    expect(list.items).toHaveLength(2)
    expect(list.items[0][0]).toEqual({
      kind: 'text',
      text: 'You sign in with a Google account. We get your name, email address and picture.',
    })
  })

  it('joins a wrapped paragraph', () => {
    expect(blocks[2]).toEqual({ kind: 'p', text: [{ kind: 'text', text: 'A paragraph that wraps.' }] })
  })

  it('reads a table without its rule row', () => {
    const table = blocks[3] as Extract<(typeof blocks)[number], { kind: 'table' }>
    expect(table.kind).toBe('table')
    expect(table.headPlain).toEqual(['Data', 'Kept for'])
    expect(table.rows).toHaveLength(2)
    expect(table.rows[1][0]).toEqual([{ kind: 'strong', text: 'Backups' }])
  })

  it('reads a sub-heading', () => {
    expect(blocks[4]).toMatchObject({ kind: 'h3' })
  })
})

describe('formatLegalDate', () => {
  it('writes the date the way the rest of the app does', () => {
    expect(formatLegalDate('2026-12-21')).toBe('21 Dec 2026')
    expect(formatLegalDate('2027-02-01')).toBe('1 Feb 2027')
  })
})
