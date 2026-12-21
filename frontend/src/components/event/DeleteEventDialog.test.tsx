import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Event } from '../../types'
import { DeleteEventDialog } from './DeleteEventDialog'
import { EventDetailsDrawer } from './EventDetailsDrawer'

beforeEach(() => {
  ;(globalThis as { window?: unknown }).window = {
    matchMedia: () => ({ matches: false }),
    localStorage: { getItem: () => null, setItem: () => {} },
  }
})
afterEach(() => {
  delete (globalThis as { window?: unknown }).window
})

const render = (node: ReactNode) =>
  renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>{node}</MemoryRouter>
    </QueryClientProvider>,
  ).replace(/<\/?strong[^>]*>/g, '')

const dialog = (props: { otherPeople?: number; catalogName?: string }) =>
  render(<DeleteEventDialog eventId={1} eventName="Midsummer Stage" onCancel={() => {}} open {...props} />)

describe('the delete confirm', () => {
  it('names the event, who else loses it, and what stays', () => {
    const markup = dialog({ otherPeople: 3, catalogName: 'House stock' })
    expect(markup).toContain('Midsummer Stage is deleted with everything in it')
    expect(markup).toContain('The 3 other people on it lose it too.')
    expect(markup).toContain('Your catalog, House stock, stays.')
  })

  it('counts one person as one', () => {
    expect(dialog({ otherPeople: 1 })).toContain('The 1 other person on it loses it too.')
  })

  it('leaves other people out when there are none', () => {
    const markup = dialog({ otherPeople: 0 })
    expect(markup).not.toContain('on it lose')
    expect(markup).not.toContain('Your catalog')
  })

  it('still warns before the people have loaded', () => {
    expect(dialog({})).toContain('Anyone else on it loses it too.')
  })
})

describe('Event details', () => {
  const event = { id: 1, name: 'Midsummer Stage' } as Event
  const drawer = (onDelete?: () => void) =>
    render(<EventDetailsDrawer event={event} onClose={() => {}} onDelete={onDelete} onSave={() => {}} open />)

  it('ends in the delete for the owner, after Save', () => {
    const markup = drawer(() => {})
    expect(markup.indexOf('Delete this event…')).toBeGreaterThan(markup.indexOf('Save'))
  })

  it('has no delete for anyone else', () => {
    expect(drawer()).not.toContain('Delete this event')
  })
})
