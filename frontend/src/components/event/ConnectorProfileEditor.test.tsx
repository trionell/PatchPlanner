import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { presetRoutes } from '../../lib/jacks'
import type { ConnectorProfile } from '../../types'
import { ConnectorProfileEditor } from './ConnectorProfileEditor'

const connectors = [{ value: 'xlr', label: 'XLR' }, { value: 'jack_trs', label: 'Jack TRS' }]
const base: ConnectorProfile = {
  kind: 'device',
  inputs: [{ count: 4, connector: 'xlr', width: 'mono', name: 'In' }],
  outputs: [{ count: 2, connector: 'jack_trs', width: 'stereo', name: 'Out' }],
  links: [],
  routes: [],
}
const hpAmp = { ...base, routes: presetRoutes(base, 'channel') }
const noop = () => {}

describe('ConnectorProfileEditor', () => {
  it('draws the matrix with one pressed square per fed output port', () => {
    const html = renderToStaticMarkup(<ConnectorProfileEditor value={hpAmp} onChange={noop} connectors={connectors} />)
    expect(html.match(/aria-pressed="true" aria-label="In \d feeds/g)).toHaveLength(4)
    expect(html).toContain('aria-label="In 2 feeds Out 1 R"')
    expect(html).toContain('4 → 2 st')
  })

  it('lists the outputs with a picker on a phone instead of a matrix', () => {
    const html = renderToStaticMarkup(<ConnectorProfileEditor value={hpAmp} onChange={noop} connectors={connectors} phone />)
    expect(html).not.toContain('feeds Out')
    expect(html).toContain('aria-label="Out 2 R is fed by"')
  })

  it('says a stagebox has no matrix and names its headphone sends', () => {
    const stageGrid: ConnectorProfile = {
      kind: 'stagebox',
      inputs: [{ count: 8, connector: 'xlr', width: 'mono', name: 'In' }],
      outputs: [{ count: 4, connector: 'xlr', width: 'mono', name: 'Out' }, { count: 2, connector: 'jack_trs', width: 'stereo', name: 'HP' }],
      links: [],
      routes: [],
    }
    const html = renderToStaticMarkup(<ConnectorProfileEditor value={stageGrid} onChange={noop} connectors={connectors} />)
    expect(html).toContain('so it has no matrix')
    expect(html).toContain('is sends 5 and 6')
  })

  it('offers to add a profile when an item has none', () => {
    const html = renderToStaticMarkup(<ConnectorProfileEditor value={undefined} onChange={noop} connectors={connectors} />)
    expect(html).toContain('None. Placing this item asks for its port counts')
  })
})
