import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { InventoryItem } from '../../types'
import { MobileItemEditSheet } from './MobileItemEditSheet'

beforeEach(() => {
  ;(globalThis as { window?: unknown }).window = {
    matchMedia: () => ({ matches: true }),
    localStorage: { getItem: () => null, setItem: () => {} },
  }
})
afterEach(() => {
  delete (globalThis as { window?: unknown }).window
})

const hpAmp = {
  id: 1,
  category_id: 2,
  category_name: 'Audio processing',
  category_type: 'audio',
  name: 'HP amp 8ch',
  quantity_available: 2,
  price_ex_vat: 150,
  discontinued: false,
  profile: {
    kind: 'device',
    inputs: [{ count: 2, connector: 'xlr', width: 'mono', name: 'In' }],
    outputs: [{ count: 1, connector: 'jack_trs', width: 'stereo', name: 'Out' }],
    links: [],
    routes: [{ to: 'out', port: 0, from: 0 }, { to: 'out', port: 1, from: 1 }],
  },
} as InventoryItem

function render(item: InventoryItem): string {
  return renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <MobileItemEditSheet inventoryId={1} item={item} connectors={[{ value: 'xlr', label: 'XLR' }]} onClose={() => {}} />
    </QueryClientProvider>,
  )
}

describe('MobileItemEditSheet', () => {
  it('edits an audio item’s routing as a list, never the matrix', () => {
    const html = render(hpAmp)
    expect(html).toContain('aria-label="Out R is fed by"')
    expect(html).not.toContain('feeds Out')
    expect(html).toContain('Save item')
  })

  it('offers no profile on an item outside audio', () => {
    const html = render({ ...hpAmp, category_type: 'lighting', profile: undefined })
    expect(html).not.toContain('Connector profile')
  })
})
