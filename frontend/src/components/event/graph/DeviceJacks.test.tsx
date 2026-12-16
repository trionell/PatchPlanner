import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { profilePortRefs } from '../../../lib/outputGraph'
import { presetRoutes } from '../../../lib/jacks'
import type { ConnectorProfile } from '../../../types'
import { DeviceJacks } from './DeviceJacks'
import type { PortWiring } from './PortRow'

const wiring: PortWiring = {
  isConnected: () => false,
  isPending: () => false,
  colorOf: () => undefined,
  keyOf: (port) => `${port.kind}:${port.id}:${port.port}:${port.direction}`,
  onPortClick: () => {},
  onPortPointerDown: () => {},
  registerPort: () => () => {},
}

function render(profile: ConnectorProfile) {
  return renderToStaticMarkup(
    <DeviceJacks
      profile={profile}
      inputs={profilePortRefs(profile, 'in', 'device', 1, 'in')}
      outputs={profilePortRefs(profile, 'out', 'device', 1, 'out')}
      links={profilePortRefs(profile, 'link', 'device_link', 1, 'out')}
      groups={[]}
      wiring={wiring}
    />,
  )
}

const hpAmp: ConnectorProfile = {
  kind: 'device',
  inputs: [{ count: 4, connector: 'xlr', width: 'mono', name: 'In' }],
  outputs: [{ count: 2, connector: 'trs', width: 'stereo', name: 'Out' }],
  links: [],
  routes: [],
}
hpAmp.routes = presetRoutes(hpAmp, 'channel')

describe('DeviceJacks', () => {
  it('draws a stereo jack as one ringed dot carrying both port keys', () => {
    const html = render(hpAmp)
    // Two stereo outputs, four mono inputs: six dots, two of them ringed.
    expect(html.match(/data-port-key=/g)).toHaveLength(6)
    expect(html.match(/outline:1px solid/g)).toHaveLength(2)
    expect(html).toContain('Out 1')
    expect(html).not.toContain('Out 1 R')
  })

  it('tags each mono input with the side of the stereo jack it feeds', () => {
    const html = render(hpAmp)
    expect(html.match(/>L<\/span>/g)).toHaveLength(2)
    expect(html.match(/>R<\/span>/g)).toHaveLength(2)
  })

  it('draws one faint dash per routed row pair, and stereo outs level with their inputs', () => {
    const html = render(hpAmp)
    expect(html.match(/<path d="M[^"]*C/g)).toHaveLength(4)
    // Out 2 sits between In 3 and In 4: rows 2 and 3, so it is drawn at row 2.5.
    expect(html).toContain('top:55px')
  })

  it('draws a DI link on the right, after the outputs', () => {
    const di: ConnectorProfile = {
      kind: 'device',
      inputs: [{ count: 1, connector: 'xlr', width: 'mono', name: 'In' }],
      outputs: [{ count: 1, connector: 'xlr', width: 'mono', name: 'Out' }],
      links: [{ count: 1, connector: 'xlr', width: 'mono', name: 'Link' }],
      routes: [],
    }
    di.routes = presetRoutes(di, 'thru-link')
    const html = render(di)
    expect(html).toContain('Link')
    expect(html.match(/<path d="M[^"]*C/g)).toHaveLength(2)
  })
})
