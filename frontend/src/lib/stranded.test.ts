import { describe, expect, it } from 'vitest'
import { ApiError } from '../api/client'
import type { ConnectorProfile } from '../types'
import { isStrandingRefusal, strandedCables, strandedJacks } from './stranded'

const hpAmp: ConnectorProfile = {
  kind: 'device',
  inputs: [{ count: 2, connector: 'xlr', width: 'mono', name: 'In' }],
  outputs: [{ count: 1, connector: 'jack_trs', width: 'stereo', name: 'Out' }],
  links: [],
  routes: [],
}

describe('stranded', () => {
  const cables = [
    { from_kind: 'device', from_id: 4, from_port: 0, to_kind: 'device', to_id: 9, to_port: 0 },
    { from_kind: 'device', from_id: 4, from_port: 1, to_kind: 'device', to_id: 9, to_port: 1 },
    { from_kind: 'mixer', from_id: 1, from_port: 0, to_kind: 'device', to_id: 4, to_port: 1 },
  ]

  it('reads the cables out of a 409 and nothing else', () => {
    const refusal = new ApiError('this change would remove cables', 409, { error: 'x', cables })
    expect(strandedCables(refusal)).toHaveLength(3)
    expect(isStrandingRefusal(refusal)).toBe(true)
    expect(strandedCables(new ApiError('nope', 400, { error: 'nope' }))).toBeUndefined()
    expect(strandedCables(new Error('network'))).toBeUndefined()
  })

  it('names the jacks of this box the cables sit on, as drawn now', () => {
    expect(strandedJacks({ kind: 'device', id: 4 }, hpAmp, cables)).toEqual(['Out L', 'Out R', 'In 2'])
  })
})
