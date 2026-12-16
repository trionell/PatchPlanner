import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { stageboxPorts } from '../../../lib/outputGraph'
import type { Stagebox } from '../../../types'
import { StereoSlotRows, type PortWiring } from './PortRow'

const wiring: PortWiring = {
  isConnected: () => false,
  isPending: () => false,
  colorOf: () => undefined,
  keyOf: (port) => `${port.kind}:${port.id}:${port.port}:${port.direction}`,
  onPortClick: () => {},
  onPortPointerDown: () => {},
  registerPort: () => () => {},
}

const stageGrid = {
  id: 1,
  name: 'SB Stage L',
  input_count: 8,
  output_count: 8,
  profile: {
    kind: 'stagebox',
    inputs: [{ count: 8, connector: 'xlr', width: 'mono', name: 'In' }],
    outputs: [
      { count: 4, connector: 'xlr', width: 'mono', name: 'Out' },
      { count: 2, connector: 'trs', width: 'stereo', name: 'HP' },
    ],
    links: [],
    routes: [],
  },
} as unknown as Stagebox

describe('StereoSlotRows', () => {
  it("draws a stereo jack's desk side as two mono slots routed into one ringed jack", () => {
    const { inputs, outputs } = stageboxPorts(stageGrid)
    // The desk side is routing: no jack on it, so a click there is a mono slot.
    expect(inputs[4].jack).toBeUndefined()
    expect(outputs[4].jack?.width).toBe('stereo')
    const html = renderToStaticMarkup(
      <StereoSlotRows slots={[inputs[4], inputs[5]]} jack={outputs[4]} jackMate={outputs[5]} label="HP 1" deskSide="in" wiring={wiring} />,
    )
    // Three dots: two slots and the jack, which alone is ringed.
    expect(html.match(/data-port-key=/g)).toHaveLength(3)
    expect(html.match(/outline:/g)).toHaveLength(1)
    // Both slots, numbered as the desk's sends and tagged L and R, curve into the jack.
    expect(html).toMatch(/>5<\/span><span[^>]*>L</)
    expect(html).toMatch(/>6<\/span><span[^>]*>R</)
    expect(html.match(/<path d="M[^"]*C/g)).toHaveLength(2)
    expect(html).toContain('HP 1')
  })
})
