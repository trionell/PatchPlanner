import { describe, expect, it } from 'vitest'
import type { ConnectorProfile } from '../types'
import fixtures from './jackProfiles.fixture.json'
import {
  canonicalProfile,
  feeder,
  jackRowOffsets,
  jacksOf,
  portCount,
  portLabel,
  presetRoutes,
  profileDifferences,
  profileSummary,
  recognizePreset,
  setRoute,
  synthesizeProfile,
  unwiredDevices,
  type JackSide,
} from './jacks'

interface Fixture {
  name: string
  profile: ConnectorProfile
  ports: Record<string, number>
  jacks: Record<string, string[]>
  feeders: string[]
}

const cases = (fixtures as unknown as { cases: Fixture[] }).cases

describe('the shared jack fixtures (same file as jacks_test.go)', () => {
  for (const c of cases) {
    it(c.name, () => {
      for (const [side, want] of Object.entries(c.ports)) {
        expect(portCount(c.profile, side as JackSide)).toBe(want)
      }
      for (const [side, want] of Object.entries(c.jacks)) {
        const got = jacksOf(c.profile, side as JackSide).map((j) => j.ports.map((p) => portLabel(j, p)).join('/'))
        expect(got).toEqual(want)
      }
      for (const f of c.feeders) {
        const [, side, port, from] = /^(\w+):(\d+)<-(\d+)$/.exec(f)!
        expect(feeder(c.profile, side as 'out' | 'link', Number(port))).toBe(Number(from))
      }
    })
  }
})

const hpAmp: ConnectorProfile = {
  kind: 'device',
  inputs: [{ count: 16, connector: 'xlr', width: 'mono', name: 'In' }],
  outputs: [{ count: 8, connector: 'trs', width: 'stereo', name: 'Out' }],
  links: [],
  routes: [],
}

const di: ConnectorProfile = {
  kind: 'device',
  inputs: [{ count: 1, connector: 'jack', width: 'mono', name: 'In' }],
  outputs: [{ count: 1, connector: 'xlr', width: 'mono', name: 'Out' }],
  links: [{ count: 1, connector: 'jack', width: 'mono', name: 'Link' }],
  routes: [],
}

describe('presets', () => {
  it('pairs the HP amp’s mono inputs into its stereo outputs with Channel per channel', () => {
    const p = { ...hpAmp, routes: presetRoutes(hpAmp, 'channel') }
    expect(feeder(p, 'out', 0)).toBe(0)
    expect(feeder(p, 'out', 1)).toBe(1)
    expect(feeder(p, 'out', 15)).toBe(15)
    expect(recognizePreset(p)).toBe('channel')
  })

  it('feeds a DI’s out and link from its input with Thru + link', () => {
    const p = { ...di, routes: presetRoutes(di, 'thru-link') }
    expect(feeder(p, 'out', 0)).toBe(0)
    expect(feeder(p, 'link', 0)).toBe(0)
    expect(recognizePreset(p)).toBe('thru-link')
  })

  it('reads an edit that matches no preset as Custom, and a second feeder replaces the first', () => {
    const p = { ...hpAmp, routes: presetRoutes(hpAmp, 'channel') }
    const edited = { ...p, routes: setRoute(p, 'out', 2, 4) }
    expect(feeder(edited, 'out', 2)).toBe(4)
    expect(edited.routes.filter((r) => r.to === 'out' && r.port === 2)).toHaveLength(1)
    expect(recognizePreset(edited)).toBe('custom')
  })
})

describe('synthesizeProfile', () => {
  it('is today’s guess: channel per channel when counts match, input 1 to everything otherwise, link N from In N', () => {
    const amp = synthesizeProfile('device', { in: 2, out: 2 })
    expect(feeder(amp, 'out', 1)).toBe(1)
    const split = synthesizeProfile('device', { in: 1, out: 4 })
    expect([0, 1, 2, 3].map((p) => feeder(split, 'out', p))).toEqual([0, 0, 0, 0])
    const sub = synthesizeProfile('device', { in: 2, out: 2, link: 3 })
    expect([0, 1, 2].map((p) => feeder(sub, 'link', p))).toEqual([0, 1, 0])
    expect(jacksOf(amp, 'out').map((j) => portLabel(j, j.ports[0]))).toEqual(['Out 1', 'Out 2'])
  })
})

describe('profileDifferences', () => {
  it('lists the jack that was rebuilt, and nothing when the copy matches', () => {
    const item = { ...hpAmp, outputs: [{ count: 8, connector: 'xlr', width: 'mono' as const, name: 'Out' }] }
    expect(profileDifferences(item, item)).toEqual([])
    const placed = { ...item, outputs: [{ count: 7, connector: 'xlr', width: 'mono' as const, name: 'Out' }, { count: 1, connector: 'trs', width: 'mono' as const, name: 'Out' }] }
    expect(profileDifferences(placed, item)).toEqual(['Out 8'])
    expect(canonicalProfile(placed)).not.toBe(canonicalProfile(item))
  })
})

describe('profileSummary', () => {
  it('reads as the catalog sheet’s Jacks column', () => {
    expect(profileSummary(hpAmp)).toBe('16 → 8 st')
    const stageGrid: ConnectorProfile = {
      kind: 'stagebox',
      inputs: [{ count: 8, connector: 'xlr', width: 'mono', name: 'In' }],
      outputs: [{ count: 4, connector: 'xlr', width: 'mono', name: 'Out' }, { count: 2, connector: 'trs', width: 'stereo', name: 'HP' }],
      links: [],
      routes: [],
    }
    expect(profileSummary(stageGrid)).toBe('8 / 4 + 2 st')
    expect(profileSummary(undefined)).toBe('')
  })
})

describe('jackRowOffsets', () => {
  it('lines each stereo output up between the two inputs that feed it', () => {
    const p = { ...hpAmp, routes: presetRoutes(hpAmp, 'channel') }
    const rows = jackRowOffsets(p)
    expect(rows.in).toEqual(Array.from({ length: 16 }, (_, i) => i))
    expect(rows.out).toEqual([0.5, 2.5, 4.5, 6.5, 8.5, 10.5, 12.5, 14.5])
  })

  it('keeps an all-mono device racked on both sides', () => {
    const p = { ...di, routes: presetRoutes(di, 'thru-link') }
    expect(jackRowOffsets(p)).toEqual({ in: [0], out: [0], link: [1] })
  })

  it('never puts two rows closer than one row apart', () => {
    const p = { ...hpAmp, routes: Array.from({ length: 16 }, (_, port) => ({ to: 'out' as const, port, from: 0 })) }
    expect(jackRowOffsets(p).out).toEqual([0, 1, 2, 3, 4, 5, 6, 7])
  })
})

describe('unwiredDevices', () => {
  it('flags only a device with no cable on any port', () => {
    const devices = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }]
    const cables = [
      { from_kind: 'mixer', from_id: 9, to_kind: 'device', to_id: 1 },
      { from_kind: 'device', from_id: 2, to_kind: 'device', to_id: 9 },
      { from_kind: 'device_link', from_id: 3, to_kind: 'device', to_id: 9 },
    ]
    expect(unwiredDevices(devices, cables).map((d) => d.id)).toEqual([4])
  })
})
