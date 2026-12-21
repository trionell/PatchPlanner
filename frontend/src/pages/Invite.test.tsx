import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { CurrentUser, InvitePreview } from '../types'
import { InviteLanding } from './Invite'

/**
 * A link's landing (Slice 62, mockup §08): one page per state, and a dead link
 * says nothing about the event.
 */

const IDA: CurrentUser = { id: 4, email: 'ida.p@stagecrew.test', name: 'Ida Persson', createdAt: '', lastLoginAt: '' }

const LIVE: InvitePreview = {
  state: 'live',
  event: { id: 7, name: 'Midsommar at Folkets park', startDate: '2027-06-19', endDate: '2027-06-21' },
  role: 'contributor',
  inviterName: 'Maja Lindqvist',
  expiresAt: '2026-12-28 12:00:00',
}

function render(preview: InvitePreview, { user = null, error = null, email = null }: { user?: CurrentUser | null; error?: string | null; email?: string | null } = {}) {
  return renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <InviteLanding
          error={error}
          errorEmail={email}
          joinError={null}
          joining={false}
          onJoin={() => {}}
          preview={preview}
          token="tP4nW8cZr1yQ6vH0mK3dLs"
          user={user}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('a live link', () => {
  it('signed out, names the inviter, the event, the role and one button that signs in and joins', () => {
    const markup = render(LIVE)
    expect(markup).toContain('Maja Lindqvist invited you to Midsommar at Folkets park')
    expect(markup).toContain('As a contributor you can change everything in this event.')
    expect(markup).toContain('The link works until 28 December.')
    expect(markup).toContain('Sign in with Google and join')
    expect(markup).toContain('/api/v1/auth/google/login?invite=tP4nW8cZr1yQ6vH0mK3dLs')
    expect(markup).toContain('Terms of Service')
  })

  it('locked, shows the email with its middle hidden', () => {
    const markup = render({ ...LIVE, role: 'viewer', lockedEmailMasked: 'to•••@nybergsound.com' })
    expect(markup).toContain('It works only for the Google account')
    expect(markup).toContain('to•••@nybergsound.com')
    expect(markup).toContain('can read everything in this event and change nothing')
  })

  it('signed in, names the account and joins only on a press', () => {
    const markup = render(LIVE, { user: IDA })
    expect(markup).toContain('Signed in as <b class="font-medium text-zinc-100">ida.p@stagecrew.test</b>')
    expect(markup).toContain('Join as a contributor')
    expect(markup).toContain('Not you? Sign in with another Google account')
    expect(markup).toContain('prompt=select_account')
    expect(markup).not.toContain('Sign in with Google and join')
  })
})

describe('a member', () => {
  it('keeps their role and is offered the event', () => {
    const markup = render({ state: 'member', event: LIVE.event, memberRole: 'viewer' }, { user: IDA })
    expect(markup).toContain('You are already on Midsommar at Folkets park as a viewer')
    expect(markup).toContain('This link does not change your role.')
    expect(markup).toContain('Open the event')
    expect(markup).toContain('href="/events/7"')
  })
})

describe('a dead link', () => {
  it.each([
    ['expired', 'This link has expired', 'It stopped working on 14 December.'],
    ['revoked', 'This link was turned off', 'Someone on the event revoked it.'],
    ['used', 'This link was already used', 'It worked once, and someone joined with it.'],
    ['unknown', 'This link does not work', 'Check that you copied all of it'],
  ] as const)('%s says so and names nothing about the event', (state, title, body) => {
    const markup = render({ state, expiresAt: state === 'expired' ? '2026-12-14 12:00:00' : undefined })
    expect(markup).toContain(title)
    expect(markup).toContain(body)
    expect(markup).not.toContain('Midsommar')
    expect(markup).toContain('Go to PatchPlanner')
  })

  it('is told before a sign-in refusal', () => {
    const markup = render({ state: 'revoked' }, { error: 'not_allowed', email: 'marcus.holm@gmail.test' })
    expect(markup).toContain('This link was turned off')
    expect(markup).not.toContain('Sign-up is closed')
  })

  it('offers your events when you are signed in', () => {
    expect(render({ state: 'used' }, { user: IDA })).toContain('Go to your events')
  })
})

describe('a refusal about the account', () => {
  it('names both emails for the wrong account, in the red box, with the chooser', () => {
    const markup = render({ state: 'wrong_account', lockedEmailMasked: 'to•••@nybergsound.com', signedInEmail: 'lina.hassan@gmail.test' }, { user: IDA })
    expect(markup).toContain('This link is for')
    expect(markup).toContain('to•••@nybergsound.com')
    expect(markup).toContain('lina.hassan@gmail.test')
    expect(markup).toContain('bg-red-950/50')
    expect(markup).toContain('Sign in with another Google account')
    expect(markup).not.toContain('Midsommar')
  })

  it('keeps the link when sign-up is closed and says when it still works', () => {
    const markup = render(LIVE, { error: 'not_allowed', email: 'marcus.holm@gmail.test' })
    expect(markup).toContain('Sign-up is closed, and')
    expect(markup).toContain('marcus.holm@gmail.test')
    expect(markup).toContain('This link still works when sign-up opens, until 28 December.')
    expect(markup).toContain('prompt=select_account')
  })
})
