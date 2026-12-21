import type { Invite } from '../types'

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

/** The server's `YYYY-MM-DD HH:MM:SS`, which is UTC. */
function parseUTC(value: string): Date {
  return new Date(value.replace(' ', 'T') + 'Z')
}

/** Whole days left, rounded up: a link with five hours left "expires in 1 day". */
export function daysLeft(expiresAt: string, now: Date): number {
  const ms = parseUTC(expiresAt).getTime() - now.getTime()
  return Math.max(1, Math.ceil(ms / 86_400_000))
}

/** "28 December" — the year is the reader's own, a link lives at most 30 days. */
export function expiryDate(expiresAt: string): string {
  const d = parseUTC(expiresAt)
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`
}

export const ROLE_ARTICLE = { contributor: 'a contributor', viewer: 'a viewer' } as const

/** What a role lets you do, as the landing says it. */
export function roleAbility(role: 'contributor' | 'viewer'): string {
  return role === 'viewer' ? 'can read everything in this event and change nothing' : 'can change everything in this event'
}

/** A link card's spec line, in the order the mockup gives it (§03). */
export function inviteSpecs(invite: Invite, myId: number | undefined, now: Date): string[] {
  const days = daysLeft(invite.expiresAt, now)
  const parts = [invite.singleUse ? 'Works once' : 'Works until it expires']
  if (!invite.singleUse) parts.push(invite.useCount > 0 ? `Used by ${invite.useCount}` : 'Not used yet')
  parts.push(`Expires in ${days} day${days === 1 ? '' : 's'}`)
  parts.push(
    invite.createdBy == null
      ? 'Made by a deleted account'
      : invite.createdBy === myId
        ? 'Made by you'
        : `Made by ${invite.createdByName}`,
  )
  return parts
}

/** The form's own email check, the same the server makes. */
export function isEmailAddress(value: string): boolean {
  return /^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+$/.test(value)
}

/** The first name, for "Make Jonas the owner". */
export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? name
}
