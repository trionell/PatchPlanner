import type { AdminUser, AuditEntry } from '../api/admin'

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/**
 * The server writes two timestamp shapes: SQLite's `2026-12-21 09:12:00` (users) and
 * RFC 3339 `2026-12-21T09:12:00Z` (audit, list). Both are UTC. Read either as a Date.
 */
export function parseUtc(stamp: string): Date {
  return new Date(stamp.includes('T') ? stamp : `${stamp.replace(' ', 'T')}Z`)
}

/** `21 Dec 2026`, in the viewer's own zone. */
export function formatDate(stamp: string): string {
  const d = parseUtc(stamp)
  return `${String(d.getDate()).padStart(2, '0')} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`
}

/** `Mon 21 Dec`: the audit log's day heading. */
export function formatDay(stamp: string): string {
  const d = parseUtc(stamp)
  return `${WEEKDAYS[d.getDay()]} ${String(d.getDate()).padStart(2, '0')} ${MONTHS[d.getMonth()]}`
}

/** `09:12`. The day is the heading's, so the row needs only the time. */
export function formatTime(stamp: string): string {
  const d = parseUtc(stamp)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/** A local-date key, so day headings break where the viewer's days do. */
export function dayKey(stamp: string): string {
  const d = parseUtc(stamp)
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`
}

/** Newest sign-up first; search over email and name; suspended only on request. */
export function visibleUsers(users: AdminUser[], search: string, onlySuspended: boolean): AdminUser[] {
  const q = search.trim().toLowerCase()
  return users.filter(
    (u) => (!onlySuspended || u.status === 'suspended') && (!q || `${u.name} ${u.email}`.toLowerCase().includes(q)),
  )
}

/** Comma, space, semicolon or new line: a pasted spreadsheet column or a typed list. */
export function parseEmails(text: string): string[] {
  return [...new Set(text.split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean))]
}

/** The delete confirm's sentences: counts, never names. */
export function deleteSentences(user: AdminUser, onList: boolean): string[] {
  const out: string[] = []
  out.push(
    user.events + user.inventories > 0
      ? `This deletes the account and everything it owns: ${plural(user.events, 'event')} and ${plural(user.inventories, 'inventory', 'inventories')}.`
      : 'This deletes the account. It owns no events and no inventories.',
  )
  if (user.sharedEvents > 0) {
    const verb = user.sharedEvents === 1 ? 'is' : 'are'
    const them = user.sharedEvents === 1 ? 'it' : 'them'
    const lose = user.sharedWith === 1 ? 'loses' : 'lose'
    out.push(
      `${user.sharedEvents} of those events ${verb} shared, so ${plural(user.sharedWith, 'other person', 'other people')} ${lose} ${them} too.`,
    )
  }
  out.push(
    `${onList ? 'Their email leaves the sign-up list, and their' : 'Their'} lines in the audit log stay without it. This cannot be undone.`,
  )
  return out
}

export function deleteLabel(user: AdminUser): string {
  return user.events > 0 ? `Delete account and ${plural(user.events, 'event')}` : 'Delete account'
}

const KIND_LABELS: Record<string, string> = {
  signed_in: 'Signed in',
  signed_up: 'Signed up',
  refused_suspended: 'Refused: suspended',
  refused_not_listed: 'Refused: not on the list',
  suspended: 'Suspended',
  reactivated: 'Reactivated',
  deleted_account: 'Deleted account',
  deleted_own_account: 'Deleted own account',
  opened_signup: 'Opened sign-up',
  closed_signup: 'Closed sign-up',
  list_added: 'Added to list',
  list_removed: 'Removed from list',
  list_seeded: 'Seeded the list',
}

const SIGN_IN_KINDS = new Set(['signed_in', 'signed_up', 'refused_suspended', 'refused_not_listed'])

export const kindLabel = (kind: string) => KIND_LABELS[kind] ?? kind
export const isAdminAction = (kind: string) => !SIGN_IN_KINDS.has(kind)
export const isRefusal = (kind: string) => kind.startsWith('refused_')

/**
 * Who a log line names. An email when there is one; `deleted account #N` once the
 * account is gone (Slice 61's rule); `server` for the env-var seed, which has neither.
 */
export function party(id: number | undefined, email: string): { label: string; email?: string } {
  if (email) return { label: email, email }
  if (id) return { label: `deleted account #${id}` }
  return { label: 'server' }
}

export function actorOf(entry: AuditEntry) {
  return party(entry.actorUserId, entry.actorEmail)
}

/** An admin line's subject; a sign-in line has none. */
export function subjectOf(entry: AuditEntry) {
  if (!isAdminAction(entry.kind)) return null
  if (!entry.subjectUserId && !entry.subjectEmail) return null
  return party(entry.subjectUserId, entry.subjectEmail)
}
