import { afterEach, describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router'
import type { AdminUser, AuditEntry } from '../api/admin'
import { Layout } from '../components/Layout'
import { LoginRefusal } from '../components/LoginRefusal'
import { deleteLabel, deleteSentences, parseEmails, subjectOf, actorOf } from '../lib/admin'
import { AdminPage } from './Admin'

const setWidth = (mobile: boolean) => {
  ;(globalThis as { window?: unknown }).window = { matchMedia: () => ({ matches: mobile }) }
}

afterEach(() => {
  delete (globalThis as { window?: unknown }).window
})

const me = { id: 1, email: 'ops@example.com', name: 'Maja Lindqvist', createdAt: '2026-07-14 10:00:00', lastLoginAt: '2026-12-21 09:12:00' }

const account = (over: Partial<AdminUser>): AdminUser => ({
  id: 3,
  email: 'jonas@example.com',
  name: 'Jonas Berg',
  createdAt: '2026-08-02T10:00:00Z',
  lastLoginAt: '2026-12-20T22:41:00Z',
  isAdmin: false,
  status: 'active',
  events: 14,
  inventories: 2,
  sharedEvents: 3,
  sharedWith: 7,
  memberOf: 2,
  sessions: 1,
  ...over,
})

function client(isAdmin: boolean) {
  const c = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  c.setQueryData(['auth', 'me'], { ...me, isAdmin })
  return c
}

function renderShell(isAdmin: boolean, mobile: boolean) {
  setWidth(mobile)
  return renderToStaticMarkup(
    <QueryClientProvider client={client(isAdmin)}>
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route element={<Layout />} path="/">
            <Route index element={<p>home</p>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('the admin area does not exist for a member', () => {
  it('has no Admin item in the sidebar for a member', () => {
    expect(renderShell(false, false)).not.toContain('href="/admin"')
  })

  it('has the Admin item, last, for an admin', () => {
    const markup = renderShell(true, false)
    expect(markup).toContain('href="/admin"')
    expect(markup.indexOf('href="/admin"')).toBeGreaterThan(markup.indexOf('href="/my-defaults"'))
  })
})

describe('the login refusals name the refused account', () => {
  it('says sign-up is closed and names the email', () => {
    const markup = renderToStaticMarkup(<LoginRefusal error="not_allowed" email="k.lund@gmail.com" />)
    expect(markup).toContain('Sign-up is closed, and <b')
    expect(markup).toContain('k.lund@gmail.com</b> is not on the list.')
  })

  it('says suspended and where to write', () => {
    const markup = renderToStaticMarkup(<LoginRefusal error="suspended" email="o@example.com" />)
    expect(markup).toContain('o@example.com</b> is suspended and cannot sign in.')
    expect(markup).toContain('info@patchplanner.net')
  })
})

describe('the delete confirm counts and never names', () => {
  it('states owned, shared and who else loses them', () => {
    const lines = deleteSentences(account({}), true)
    expect(lines[0]).toBe('This deletes the account and everything it owns: 14 events and 2 inventories.')
    expect(lines[1]).toBe('3 of those events are shared, so 7 other people lose them too.')
    expect(lines[2]).toContain('Their email leaves the sign-up list')
    expect(deleteLabel(account({}))).toBe('Delete account and 14 events')
  })

  it('reads plainly with nothing owned', () => {
    const empty = account({ events: 0, inventories: 0, sharedEvents: 0, sharedWith: 0 })
    expect(deleteSentences(empty, false)).toEqual([
      'This deletes the account. It owns no events and no inventories.',
      'Their lines in the audit log stay without it. This cannot be undone.',
    ])
    expect(deleteLabel(empty)).toBe('Delete account')
  })
})

describe('the sign-up list and the log', () => {
  it('splits a paste on commas, spaces and lines, once each', () => {
    expect(parseEmails('A@x.se, b@x.se\nb@x.se;c@x.se')).toEqual(['a@x.se', 'b@x.se', 'c@x.se'])
  })

  it('names a deleted account by number, and a sign-in has no subject', () => {
    const entry = (over: Partial<AuditEntry>): AuditEntry => ({ id: 1, at: '2026-12-19T09:40:00Z', actorEmail: '', kind: 'signed_in', subjectEmail: '', ip: '', ...over })
    expect(actorOf(entry({ actorUserId: 13 })).label).toBe('deleted account #13')
    expect(subjectOf(entry({ actorEmail: 'a@x.se', subjectEmail: 'b@x.se' }))).toBeNull()
    expect(subjectOf(entry({ kind: 'deleted_account', subjectUserId: 13 }))?.label).toBe('deleted account #13')
    expect(actorOf(entry({ kind: 'list_seeded' })).label).toBe('server')
  })
})

describe('the users list', () => {
  it('marks you and admins, and counts the accounts', () => {
    setWidth(false)
    const c = client(true)
    c.setQueryData(['admin', 'users'], [account({}), account({ id: 1, email: me.email, name: me.name, isAdmin: true })])
    c.setQueryData(['admin', 'signup'], { mode: 'closed', emails: [] })
    const markup = renderToStaticMarkup(
      <QueryClientProvider client={c}>
        <MemoryRouter>
          <AdminPage />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    expect(markup).toContain('>you<')
    expect(markup).toContain('>admin<')
    expect(markup).toContain('2 accounts')
    expect(markup).toContain('1 admin')
    // Suspend lives only inside an opened row, never on the row itself.
    expect(markup).not.toContain('Suspend<')
  })
})
