import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it } from 'vitest'
import type { CurrentUser, EventMember, Invite, InviteCreated } from '../../types'
import { AddForm, EventMembersDrawer, HandoverDialog, InviteCard, LinkForm } from './EventMembersDrawer'

/**
 * Who can see this event (Slice 38).
 *
 * What is worth pinning here is **presence**, which is the one thing
 * `renderToStaticMarkup` can see and the one thing this slice put at risk. The
 * surface used to be reachable only through a button viewers never saw; the door
 * is now an Overview row open to every role, so `readOnly` went from being a
 * second line of defence to being the only client-side gate there is. A control
 * that renders for a viewer is now a control a viewer can reach.
 *
 * The rows that carry no controls are the other half: the owner's, because the
 * server refuses every write against it, and your own, because removing yourself
 * would drop you out of the surface you are standing in.
 */

const setWidth = (mobile: boolean) => {
  // No DOM in this project's tests, so `useIsMobile`'s query is answered directly.
  // `localStorage` comes with it because this drawer carries an `info` note, and
  // `useInfoNote` reads the remembered choice off `window` during render.
  ;(globalThis as { window?: unknown }).window = {
    matchMedia: () => ({ matches: mobile }),
    localStorage: { getItem: () => null, setItem: () => {} },
  }
}

afterEach(() => {
  delete (globalThis as { window?: unknown }).window
})

const YOU: CurrentUser = {
  id: 1,
  email: 'elin@sandahlljud.test',
  name: 'Elin Sandahl',
  createdAt: '2026-01-01T00:00:00Z',
  lastLoginAt: '2026-07-31T00:00:00Z',
}

function member(userId: number, name: string, role: EventMember['role']): EventMember {
  return {
    userId,
    name,
    email: `${name.split(' ')[0]?.toLowerCase()}@example.test`,
    role,
    createdAt: '2026-07-01T00:00:00Z',
  }
}

const MEMBERS: EventMember[] = [
  member(1, 'Elin Sandahl', 'owner'),
  member(2, 'Nina Bergstrom', 'contributor'),
  member(3, 'Petra Holm', 'viewer'),
]

const OTHERS: CurrentUser[] = [
  { ...YOU, id: 9, name: 'Tove Ahlgren', email: 'tove@example.test' },
]

const LINKS: Invite[] = [
  { id: 5, role: 'viewer', lockedEmail: 'tomas@nybergsound.test', singleUse: true, useCount: 0, expiresAt: '2099-01-07 12:00:00', createdBy: 2, createdByName: 'Nina Bergstrom', createdAt: '' },
  { id: 4, role: 'contributor', singleUse: false, useCount: 1, expiresAt: '2099-01-30 12:00:00', createdBy: 1, createdByName: 'Elin Sandahl', createdAt: '' },
]

function wrap(node: ReactNode, client = new QueryClient()): string {
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <MemoryRouter>{node}</MemoryRouter>
    </QueryClientProvider>,
  )
}

function render({
  readOnly = false,
  mobile = false,
  users = OTHERS,
  me = YOU,
  links = LINKS,
}: { readOnly?: boolean; mobile?: boolean; users?: CurrentUser[]; me?: CurrentUser; links?: Invite[] } = {}): string {
  setWidth(mobile)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(['event-members', 1], MEMBERS)
  client.setQueryData(['users'], users)
  client.setQueryData(['event-invites', 1], links)
  client.setQueryData(['auth', 'me'], me)
  return wrap(<EventMembersDrawer eventId={1} eventName="Midsommar" inventoryName="Elin's gear" onClose={() => {}} open readOnly={readOnly} />, client)
}

const noop = () => {}

describe('a viewer', () => {
  it('reaches no control that would change anything', () => {
    const markup = render({ readOnly: true })

    expect(markup).not.toContain('<select')
    expect(markup).not.toContain('Remove ')
    expect(markup).not.toContain('Create link')
  })

  it('still sees everyone and their role', () => {
    const markup = render({ readOnly: true })

    expect(markup).toContain('Nina Bergstrom')
    expect(markup).toContain('Petra Holm')
    expect(markup).toContain('Viewer')
    expect(markup).toContain('Contributor')
  })

  it('is withheld the same controls on a phone, where the geometry differs', () => {
    const markup = render({ readOnly: true, mobile: true })

    expect(markup).not.toContain('<select')
    expect(markup).not.toContain('Remove ')
  })
})

describe('someone who can manage', () => {
  it('gets a role control and a remove target for another member', () => {
    const markup = render()

    expect(markup).toContain('Role for Nina Bergstrom')
    expect(markup).toContain('Remove Nina Bergstrom')
  })

  it('gets neither on the owner’s row', () => {
    const markup = render()

    expect(markup).not.toContain('Role for Elin Sandahl')
    expect(markup).not.toContain('Remove Elin Sandahl')
  })

  it('gets neither on their own row, and it is marked as theirs', () => {
    // Reading as Nina, who is a contributor and so may manage — her own row is
    // still hers, and leaving is the button at the foot, behind a confirm.
    const me = { ...YOU, id: 2, name: 'Nina Bergstrom' }
    const markup = render({ me })

    expect(markup).toContain('>You<')
    expect(markup).not.toContain('Role for Nina Bergstrom')
    expect(markup).not.toContain('Remove Nina Bergstrom')
    // Someone else's row is untouched by that.
    expect(markup).toContain('Remove Petra Holm')
  })
})

describe('the add form', () => {
  const form = (users: CurrentUser[]) =>
    wrap(
      <AddForm
        availableUsers={users}
        busy={false}
        error={null}
        isMobile={false}
        onCancel={noop}
        onMakeLink={noop}
        onRoleChange={noop}
        onSubmit={noop}
        onUserChange={noop}
        role="contributor"
        userId=""
      />,
    )

  it('offers the people you already work with', () => {
    const markup = form(OTHERS)
    expect(markup).toContain('Tove Ahlgren (tove@example.test)')
    expect(markup).toContain('Choose someone you work with…')
  })

  it('offers the other way in when there is nobody left', () => {
    const markup = form([])
    expect(markup).toContain('Everyone you share another event with is already on this one. To bring in someone new, make a link.')
    expect(markup).toContain('Make a link')
    // Absent, not disabled — a picker with nothing in it is a control that lies.
    expect(markup).not.toContain('Choose someone')
  })
})

describe('the sections', () => {
  it('give an owner or contributor one add control each and no open form', () => {
    const markup = render()
    expect(markup).toContain('People')
    expect(markup).toContain('Invite links')
    expect(markup).not.toContain('Create link')
    expect(markup).not.toContain('Choose someone')
  })

  it('give a viewer no links section at all, and a way to leave', () => {
    const markup = render({ readOnly: true, me: { ...YOU, id: 3, name: 'Petra Holm' } })
    expect(markup).not.toContain('Invite links')
    expect(markup).not.toContain('tomas@nybergsound.test')
    expect(markup).toContain('Leave this event…')
  })

  it('give the owner no Leave, and Owner… in another member’s role list', () => {
    const markup = render()
    expect(markup).not.toContain('Leave this event')
    expect(markup).toContain('Owner…')
  })

  it('give a contributor Leave and no Owner…', () => {
    const markup = render({ me: { ...YOU, id: 2, name: 'Nina Bergstrom' } })
    expect(markup).toContain('Leave this event…')
    expect(markup).not.toContain('Owner…')
  })

  it('say so when there are no live links', () => {
    expect(render({ links: [] })).toContain('No live links. A link lets in someone who has never signed in.')
  })
})

describe('a link', () => {
  it('is titled by its lock, or quietly by anyone', () => {
    const markup = render()
    expect(markup).toContain('tomas@nybergsound.test')
    expect(markup).toContain('Anyone with the link')
    expect(markup).toContain('Made by Nina Bergstrom')
    expect(markup).toContain('Made by you')
    expect(markup).toContain('Used by 1')
    expect(markup).toContain('Revoke')
  })

  it('shows its address once, in the accent tint, with Copy link', () => {
    setWidth(false)
    const made: InviteCreated = { ...LINKS[0]!, url: 'https://patchplanner.net/invite/tP4nW8cZr1yQ6vH0mK3dLs' }
    const markup = wrap(<InviteCard copied={false} invite={made} isMobile={false} made={made} myId={1} now={new Date('2099-01-01T00:00:00Z')} onCopy={noop} onRevoke={noop} />)
    expect(markup).toContain('select-all')
    expect(markup).toContain('https://patchplanner.net/invite/tP4nW8cZr1yQ6vH0mK3dLs')
    expect(markup).toContain('Copy it now. The link is shown only this once.')
    expect(markup).toContain('Copy link')
    expect(markup).toContain('border-amber-500/35')
  })

  it('puts Revoke at the foot of its card at 44 px on a phone', () => {
    const markup = wrap(<InviteCard copied={false} invite={LINKS[0]!} isMobile made={null} myId={1} now={new Date('2099-01-01T00:00:00Z')} onCopy={noop} onRevoke={noop} />)
    expect(markup).toContain('h-11 w-full')
  })
})

describe('the link form', () => {
  const form = (mobile: boolean, error: string | null = null) =>
    wrap(
      <LinkForm
        busy={false}
        error={error}
        isMobile={mobile}
        onCancel={noop}
        onChange={noop}
        onSubmit={noop}
        value={{ role: 'contributor', expires: '7', uses: 'once', email: '' }}
      />,
    )

  it('offers its four choices with Contributor, 7 days and Once chosen', () => {
    const markup = form(false)
    for (const word of ['Contributor', 'Viewer', '1 day', '7 days', '30 days', 'Once', 'Until it expires', 'Only for this email', 'Create link']) {
      expect(markup).toContain(word)
    }
    expect(markup.match(/aria-pressed="true"/g)).toHaveLength(3)
  })

  it('goes full width with 42 px segments on a phone', () => {
    expect(form(true)).toContain('h-[42px] flex-1')
  })
})

describe('the handover', () => {
  it('says what moves, including the catalog copy, with the amber primary', () => {
    const markup = wrap(
      <HandoverDialog
        busy={false}
        error={null}
        eventName="Midsommar"
        inventoryName="Elin's gear"
        isMobile={false}
        member={MEMBERS[1]!}
        onCancel={noop}
        onConfirm={noop}
      />,
    )
    expect(markup).toContain('Hand the event to Nina Bergstrom')
    expect(markup).toContain('You stay on it as a contributor.')
    expect(markup).toContain('so only Nina can give it back')
    expect(markup).toContain('If Nina deletes their account, the event is deleted with it.')
    expect(markup).toContain('Nina gets their own copy of your catalog')
    expect(markup).toContain('From then on the two are separate: an edit to one does not reach the other.')
    expect(markup).toContain('Make Nina the owner')
    expect(markup).toContain('bg-amber-500')
    expect(markup).not.toContain('bg-red-500')
  })
})

describe('the phone', () => {
  it('gives the remove control a 44px target and the card the phone padding tier', () => {
    const markup = render({ mobile: true })

    // SC-002. The card is `GearCard` with the phone's own padding — the default
    // `px-2.5 py-2` is the work surface's, and this card's bottom row is a thumb
    // target (tokens.md §7 amendment 2).
    expect(markup).toContain('h-11 w-11')
    expect(markup).toContain('px-3 py-2.5')
  })

  it('keeps the work-surface density on a desk', () => {
    const markup = render({ mobile: false })

    expect(markup).not.toContain('h-11 w-11')
    expect(markup).toContain('h-7 w-[34px]')
  })
})

describe('the role chip', () => {
  it('is neutral at every role', () => {
    const markup = render({ readOnly: true })

    // Amber is *needs attention* (tokens.md §5). A viewer drew the warning badge
    // until this slice, which said a role was a fault.
    expect(markup).not.toContain('amber')
    expect(markup).toContain('bg-zinc-800 text-zinc-400')
  })
})

describe('the shape', () => {
  it('is a right-anchored drawer at `narrow`, not a centred dialog', () => {
    const markup = render()

    expect(markup).toContain('max-w-md')
    expect(markup).not.toContain('max-w-2xl')
  })

  it('carries its explanation as a note that can be put away, and no footer', () => {
    const markup = render()

    expect(markup).toContain('What is this?')
    expect(markup).toContain('Who has access')
    expect(markup).toContain('Everyone here can open this event')
  })
})
