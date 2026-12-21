import { describe, expect, it } from 'vitest'
import type { Invite } from '../types'
import { daysLeft, expiryDate, firstName, inviteSpecs, isEmailAddress } from './invites'

const NOW = new Date('2026-12-21T12:00:00Z')

function invite(over: Partial<Invite>): Invite {
  return { id: 1, role: 'viewer', singleUse: true, useCount: 0, expiresAt: '2026-12-28 12:00:00', createdAt: '', ...over }
}

describe('a link card', () => {
  it('says once, the days left and that you made it', () => {
    expect(inviteSpecs(invite({ createdBy: 1 }), 1, NOW)).toEqual(['Works once', 'Expires in 7 days', 'Made by you'])
  })

  it('counts uses only for a link that works until it expires', () => {
    expect(inviteSpecs(invite({ singleUse: false, useCount: 2, createdBy: 2, createdByName: 'Jonas Berg' }), 1, NOW)).toEqual([
      'Works until it expires',
      'Used by 2',
      'Expires in 7 days',
      'Made by Jonas Berg',
    ])
    expect(inviteSpecs(invite({ singleUse: false }), 1, NOW)[1]).toBe('Not used yet')
  })

  it('names a deleted maker as such', () => {
    expect(inviteSpecs(invite({}), 1, NOW).at(-1)).toBe('Made by a deleted account')
  })

  it('rounds the last hours up to a day', () => {
    expect(daysLeft('2026-12-21 17:00:00', NOW)).toBe(1)
  })
})

describe('the landing', () => {
  it('writes the expiry as a day and a month', () => {
    expect(expiryDate('2026-12-28 12:00:00')).toBe('28 December')
  })

  it('takes the first name for the handover', () => {
    expect(firstName('Jonas Berg')).toBe('Jonas')
  })
})

describe('the email lock', () => {
  it('takes a bare address and refuses anything else', () => {
    expect(isEmailAddress('tomas@nybergsound.com')).toBe(true)
    expect(isEmailAddress('not an email')).toBe(false)
    expect(isEmailAddress('Tomas <t@example.com>')).toBe(false)
    expect(isEmailAddress('t@localhost')).toBe(false)
  })
})
