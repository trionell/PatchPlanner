import { afterEach, describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router'
import type { AccountSummary } from '../../api/account'
import type { LegalDoc } from '../../api/legal'
import { deleteCardSentence, deletedNote, selfDeleteLabel } from '../../lib/account'
import type { CurrentUser } from '../../types'
import { AcceptCard } from '../AcceptStep'
import { AccountCards } from './AccountCards'
import { DeleteAccountText } from './DeleteAccountDialog'

const setWidth = (mobile: boolean) => {
  ;(globalThis as { window?: unknown }).window = { matchMedia: () => ({ matches: mobile }) }
}
afterEach(() => {
  delete (globalThis as { window?: unknown }).window
})

function render(node: ReactNode, user?: CurrentUser): string {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  if (user) client.setQueryData(['auth', 'me'], user)
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <MemoryRouter>{node}</MemoryRouter>
    </QueryClientProvider>,
  )
}

const jonas: CurrentUser = {
  id: 3,
  email: 'jonas.berg@ljudbolaget.se',
  name: 'Jonas Berg',
  createdAt: '2026-08-02 10:00:00',
  lastLoginAt: '2026-12-21 09:00:00',
}

const shared: AccountSummary = {
  user: jonas,
  acceptance: { termsVersion: 1, privacyVersion: 1, acceptedAt: '2026-12-21T09:14:00Z' },
  events: 14,
  inventories: 2,
  sharedWith: 7,
  memberOf: 2,
  canDelete: true,
  sharedEvents: [
    {
      id: 1,
      name: 'Folkets Hus, nyårsgala',
      startDate: '2026-12-31',
      members: [
        { name: 'Sofia Ek', email: 'sofia@example.com', role: 'contributor' },
        { name: '', email: 'ida.p@stagecrew.se', role: 'viewer' },
      ],
    },
    { id: 2, name: 'Kulturnatten', startDate: '2027-04-24', members: [{ name: 'Nora Aalto', email: 'n@example.com', role: 'viewer' }] },
    { id: 3, name: 'Sommarscen', startDate: '', members: [{ name: 'Erik Sandberg', email: 'e@example.com', role: 'viewer' }] },
  ],
}

const unshared: AccountSummary = { ...shared, events: 3, inventories: 1, sharedWith: 0, memberOf: 0, sharedEvents: [] }

describe('the delete confirm', () => {
  it('names every shared event and every member, by email when there is no name', () => {
    const markup = renderToStaticMarkup(<DeleteAccountText summary={shared} onDownload={() => {}} />)
    for (const text of ['Folkets Hus, nyårsgala', '31 Dec 2026', 'Kulturnatten', 'Sommarscen', 'No date', 'Sofia Ek, ida.p@stagecrew.se', 'Nora Aalto']) {
      expect(markup).toContain(text)
    }
    expect(markup).toContain('14 events and 2 inventories')
    expect(markup).toContain('3 of those events are shared, so 7 other people lose them too:')
    expect(markup).toContain('The other 11 are not shared.')
    expect(markup).toContain('They are not told. If they need anything from these events, tell them first.')
    expect(markup).toContain('You also leave 2 events other people own. What you changed in them stays.')
    expect(markup).toContain('Download your data first')
  })

  it('says nothing about sharing when nothing is shared', () => {
    const markup = renderToStaticMarkup(<DeleteAccountText summary={unshared} onDownload={() => {}} />)
    expect(markup).not.toContain('shared')
    expect(markup).not.toContain('They are not told')
    expect(markup).not.toContain('You also leave')
  })

  it('says plainly when the account owns nothing', () => {
    const empty = { ...unshared, events: 0, inventories: 0, memberOf: 1 }
    const markup = renderToStaticMarkup(<DeleteAccountText summary={empty} onDownload={() => {}} />)
    expect(markup).toContain('. It owns no events and no inventories.')
    expect(deleteCardSentence(empty)).toBe(
      'This deletes your account. You own no events and no inventories. You leave the 1 event another person owns.',
    )
  })

  it('says when the copy it offers is saved', () => {
    const markup = renderToStaticMarkup(
      <DeleteAccountText summary={shared} onDownload={() => {}} exportState={{ status: 'done', name: 'patchplanner-export-2026-12-21.zip' }} />,
    )
    expect(markup).toContain('Saved patchplanner-export-2026-12-21.zip')
  })

  it('labels the answer with what goes', () => {
    expect(selfDeleteLabel(shared)).toBe('Delete account and 14 events')
    expect(selfDeleteLabel({ events: 0 })).toBe('Delete account')
  })
})

describe('the account page', () => {
  it('counts what a delete takes before anything is clicked', () => {
    expect(deleteCardSentence(shared)).toBe(
      'This deletes your account, the 14 events you own and your 2 inventories. 3 of those events are shared with 7 other people, who lose them too. You leave the 2 events other people own.',
    )
    expect(deleteCardSentence(unshared)).toBe('This deletes your account, the 3 events you own and your 1 inventory. None of your events is shared.')
  })

  it('offers delete to a member and not to an admin', () => {
    setWidth(false)
    const props = { exportState: { status: 'idle' } as const, onDownload: () => {}, onDelete: () => {}, phone: false }
    expect(render(<AccountCards summary={shared} {...props} />)).toContain('Delete account…')
    const admin = render(<AccountCards summary={{ ...shared, canDelete: false }} {...props} />)
    expect(admin).not.toContain('Delete account…')
    expect(admin).toContain('PATCHPLANNER_ADMIN_EMAILS')
    expect(admin).toContain('Download my data')
  })

  it('says Preparing… while the export builds', () => {
    setWidth(false)
    const markup = render(
      <AccountCards summary={shared} exportState={{ status: 'busy' }} onDownload={() => {}} onDelete={() => {}} phone={false} />,
    )
    expect(markup).toContain('Preparing…')
    expect(markup).toMatch(/<button[^>]*disabled[^>]*>.*Preparing…/)
  })

  it('reads the note /login shows after a delete', () => {
    expect(deletedNote('14,2')).toBe('Your account is deleted, with 14 events and 2 inventories. You are signed out.')
  })
})

const doc = (title: string, version: number, changes: string[] = []): LegalDoc => ({
  title,
  version,
  effective: version === 1 ? '2026-12-21' : '2027-02-01',
  inForce: version,
  body: '',
  changes,
})

describe('the accept step', () => {
  it('asks a new account to read and accept, with no way out but declining', () => {
    setWidth(false)
    const markup = render(<AcceptCard user={jonas} terms={doc('Terms of Service', 1)} privacy={doc('Privacy Policy', 1)} />)
    expect(markup).toContain('Before you start')
    expect(markup).toContain('Signed in as <b class="font-medium text-zinc-100">jonas.berg@ljudbolaget.se</b>')
    expect(markup).toContain('Version 1, effective 21 Dec 2026')
    expect(markup).toContain('Accept and continue')
    expect(markup).toContain('Decline and sign out')
    expect(markup).not.toContain('changed')
    expect(markup).not.toContain('Download my data')
    expect(markup).not.toContain('type="checkbox"')
  })

  it('names the event a link is about to join, and accepts and joins in one press', () => {
    setWidth(false)
    const markup = render(
      <AcceptCard
        user={jonas}
        terms={doc('Terms of Service', 1)}
        privacy={doc('Privacy Policy', 1)}
        join={{ eventName: 'Midsommar at Folkets park', role: 'viewer', onAccepted: async () => {} }}
      />,
    )
    expect(markup).toContain('Then you join <b class="font-medium text-zinc-100">Midsommar at Folkets park</b> as a viewer.')
    expect(markup).toContain('Accept and join')
    expect(markup).not.toContain('Accept and continue')
  })

  it('after a change, marks the changed document, shows its note and leaves the way out open', () => {
    setWidth(false)
    const user = { ...jonas, acceptance: shared.acceptance }
    const markup = render(
      <AcceptCard
        user={user}
        terms={doc('Terms of Service', 2, ['**Section 6:** an account holds at most 200 events.'])}
        privacy={doc('Privacy Policy', 1)}
      />,
    )
    expect(markup).toContain('The terms have changed')
    expect(markup).toContain('You accepted Terms of Service version 1 and Privacy Policy version 1 on 21 Dec 2026.')
    expect(markup).toContain('What changes in Terms of Service version 2, from 1 Feb 2027')
    expect(markup).toContain('<strong class="font-semibold text-zinc-100">Section 6:</strong>')
    expect(markup).toContain('This is a summary. The full text is what you accept.')
    expect(markup).toContain('Version 1, unchanged')
    expect(markup.match(/>changed</g)).toHaveLength(1)
    expect(markup).toContain('Download my data')
    expect(markup).toContain('Delete account…')
  })

  it('offers an admin no delete, and no summary line without a note', () => {
    setWidth(false)
    const admin = { ...jonas, isAdmin: true, acceptance: shared.acceptance }
    const markup = render(<AcceptCard user={admin} terms={doc('Terms of Service', 2)} privacy={doc('Privacy Policy', 1)} />)
    expect(markup).toContain('Download my data')
    expect(markup).not.toContain('Delete account…')
    expect(markup).not.toContain('This is a summary')
  })
})

describe('the entrances', () => {
  it('the desk header links your name to /account, and the sidebar ends with the legal texts', async () => {
    setWidth(false)
    const { Layout } = await import('../Layout')
    const markup = render(<Layout />, jonas)
    expect(markup).toMatch(/<a [^>]*href="\/account"[^>]*>.*Jonas Berg<\/a>/)
    expect(markup).toContain('href="/terms"')
    expect(markup).toContain('href="/privacy"')
  })

  it('sign-in links both texts and does not claim that signing in agrees', async () => {
    setWidth(false)
    const { LoginPage } = await import('../../pages/Login')
    const markup = render(<LoginPage />)
    expect(markup).toContain('href="/terms"')
    expect(markup).toContain('href="/privacy"')
    expect(markup).not.toMatch(/you agree/i)
  })
})
