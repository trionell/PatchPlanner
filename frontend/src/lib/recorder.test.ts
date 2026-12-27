import { describe, expect, it } from 'vitest'
import type { DeskMix, DeskModel, DeskRoute, InputChannel } from '../types'
import { draftsFrom, endLabel, endOptions, hasRecorderFile, missingNote, oneSided, ownsMode, pickEnd, pickMode, routesFrom, type RecorderDesk } from './recorder'

const model = { engine: 'x32', label: 'M32' } as DeskModel
const channel = (id: number, number: number, name: string, width = 'mono') => ({ id, channel_number: number, channel_name: name, width, strip_pool: 'channel' }) as InputChannel
const context: RecorderDesk = {
  desk: { id: 9 },
  model,
  channels: [channel(1, 1, 'Kick'), channel(2, 5, 'Overheads', 'stereo'), channel(3, 7, 'Bass')],
  mixes: [
    { id: 4, console_id: 9, kind: 'main', slot: 1, width: 'stereo', name: 'LR' } as DeskMix,
    { id: 5, console_id: 9, kind: 'dca', slot: 1, width: 'mono', name: 'Drums' } as DeskMix,
  ],
  tracks: 4,
}
const record = (track: number, id: number, side: number): DeskRoute => ({ id: 0, console_id: 9, src_kind: 'channel', src_id: id, src_port: side, dst_kind: 'recorder', dst_id: 9, dst_port: track, mode: '' })
const play = (track: number, id: number, side: number, mode: 'soundcheck' | 'source' = 'soundcheck'): DeskRoute => ({ id: 0, console_id: 9, src_kind: 'recorder', src_id: 9, src_port: track, dst_kind: 'channel', dst_id: id, dst_port: side, mode })
const bare = (route: DeskRoute) => ({ src_kind: route.src_kind, src_id: route.src_id, src_port: route.src_port, dst_kind: route.dst_kind, dst_id: route.dst_id, dst_port: route.dst_port, mode: route.mode })

describe('the recorder table', () => {
  it('reads and saves both sides, and keeps a track past the count', () => {
    const routes = [record(1, 2, 0), play(1, 2, 0), record(2, 2, 1), play(2, 2, 1), record(6, 3, 0)]
    const drafts = draftsFrom(context, routes)
    expect(drafts).toHaveLength(6)
    expect(drafts[1]).toEqual({ record: 'channel:2:1', play: 'channel:2:1', mode: 'soundcheck' })
    expect(routesFrom(context.desk, drafts)).toEqual(routes.map(bare))
  })

  it('names a side only on something stereo', () => {
    expect(endLabel(context, 'record', 'channel:2:1')).toBe('Preamp · 5–6 Overheads · R')
    expect(endLabel(context, 'play', 'channel:1:0')).toBe('1 Kick')
    expect(endLabel(context, 'record', 'mix:4:0')).toBe('LR · L')
    expect(endLabel(context, 'record', '')).toBe('—')
  })

  it('offers L + R only where the next track can take R', () => {
    const labels = (routes: DeskRoute[], index: number) => endOptions(context, draftsFrom(context, routes), index, 'record').map((option) => option.label)
    expect(labels([], 0)).toEqual(['Preamp · 1 Kick', 'Preamp · 5–6 Overheads · L + R', 'Preamp · 5–6 Overheads · L', 'Preamp · 5–6 Overheads · R', 'Preamp · 7 Bass', 'LR · L + R', 'LR · L', 'LR · R'])
    expect(labels([record(2, 3, 0)], 0)).not.toContain('Preamp · 5–6 Overheads · L + R')
    expect(labels([record(2, 2, 1)], 0)).toContain('Preamp · 5–6 Overheads · L + R')
    expect(labels([], 3)).not.toContain('LR · L + R')
  })

  it('fills two tracks from L + R, and leaves the rest', () => {
    const drafts = pickEnd(draftsFrom(context, [record(4, 3, 0)]), 1, 'record', 'channel:2:LR')
    expect(drafts.map((draft) => draft.record)).toEqual(['', 'channel:2:0', 'channel:2:1', 'channel:3:0'])
  })

  it('keeps one mode for both sides of a channel', () => {
    let drafts = draftsFrom(context, [play(1, 2, 0, 'source')])
    drafts = pickEnd(drafts, 1, 'play', 'channel:2:1')
    expect(drafts[1].mode).toBe('source')
    expect([ownsMode(drafts, 0), ownsMode(drafts, 1), ownsMode(drafts, 2)]).toEqual([true, false, false])
    expect(pickMode(drafts, 0, 'soundcheck').slice(0, 2).map((draft) => draft.mode)).toEqual(['soundcheck', 'soundcheck'])
  })

  it('names the side a stereo channel is missing', () => {
    const drafts = draftsFrom(context, [record(1, 2, 0), record(2, 1, 0)])
    const missing = oneSided(context.channels, drafts, 4)
    expect([...missing]).toEqual([[2, 'R']])
    expect(missingNote(missing, drafts[0])).toBe('R not recorded')
    expect(missingNote(missing, drafts[1])).toBeUndefined()
    // R past the count is not recorded.
    expect(oneSided(context.channels, draftsFrom(context, [record(4, 2, 0), record(5, 2, 1)]), 4).get(2)).toBe('R')
  })

  it('has a file only for a track within the count', () => {
    expect(hasRecorderFile(draftsFrom(context, [record(6, 1, 0)]), 4)).toBe(false)
    expect(hasRecorderFile(draftsFrom(context, [play(3, 1, 0)]), 4)).toBe(true)
  })
})
