import type { Console, DeskMix, DeskModel, DeskRoute, InputChannel } from '../types'
import { mixLabel } from './deskRouting'
import { stripLabel } from './deskStrips'

/** A route without the ids the server gives it: what saving the table sends. */
export type TrackRoute = Omit<DeskRoute, 'id' | 'console_id'>

/** One recorder track as the table edits it. An end is `channel:id:side` or `mix:id:side`, '' for nothing. */
export interface TrackDraft {
  record: string
  play: string
  mode: 'soundcheck' | 'source'
}

/** What an end can name on this desk. */
export interface RecorderDesk {
  desk: Pick<Console, 'id'>
  model: DeskModel
  channels: InputChannel[]
  mixes: DeskMix[]
  /** The recorder's track count. */
  tracks: number
}

/** What a fill did, or would do (not applied): moves are asked about first. */
export interface RecorderFill {
  applied: boolean
  moved: { name: string; from: number; to: number }[]
  added: number
}

/** The value that fills this track with L and the next with R. */
const BOTH = 'LR'
const baseOf = (end: string) => end.slice(0, end.lastIndexOf(':'))
const sideOf = (end: string) => (end.endsWith(':1') ? 1 : 0)

/** The saved table: every track up to the count, and any a model switch left past it. */
export function draftsFrom({ desk, tracks }: Pick<RecorderDesk, 'desk' | 'tracks'>, routes: DeskRoute[]): TrackDraft[] {
  const drafts: TrackDraft[] = []
  const at = (track: number) => {
    while (drafts.length < track) drafts.push({ record: '', play: '', mode: 'soundcheck' })
    return drafts[track - 1]
  }
  if (tracks > 0) at(tracks)
  for (const route of routes) {
    if (route.dst_kind === 'recorder' && route.dst_id === desk.id && route.dst_port >= 1) {
      at(route.dst_port).record = `${route.src_kind}:${route.src_id}:${route.src_port}`
    }
    if (route.src_kind === 'recorder' && route.src_id === desk.id && route.src_port >= 1) {
      const draft = at(route.src_port)
      draft.play = `channel:${route.dst_id}:${route.dst_port}`
      draft.mode = route.mode === 'source' ? 'source' : 'soundcheck'
    }
  }
  return drafts
}

/** The table as routes. Tracks past the count travel with it, so a save never drops them (Slice 48 D6). */
export function routesFrom(desk: Pick<Console, 'id'>, drafts: TrackDraft[]): TrackRoute[] {
  return drafts.flatMap((draft, index) => {
    const track = index + 1
    const out: TrackRoute[] = []
    if (draft.record) {
      const [kind, id, side] = draft.record.split(':')
      out.push({ src_kind: kind as 'channel' | 'mix', src_id: Number(id), src_port: Number(side), dst_kind: 'recorder', dst_id: desk.id, dst_port: track, mode: '' })
    }
    if (draft.play) {
      const [, id, side] = draft.play.split(':')
      out.push({ src_kind: 'recorder', src_id: desk.id, src_port: track, dst_kind: 'channel', dst_id: Number(id), dst_port: Number(side), mode: draft.mode })
    }
    return out
  })
}

export const isUsed = (draft: TrackDraft) => draft.record !== '' || draft.play !== ''

/** Whether the desk has a REAPER project to make: a track routed within its count. */
export const hasRecorderFile = (drafts: TrackDraft[], tracks: number) => drafts.slice(0, tracks).some(isUsed)

interface Named {
  base: string
  label: string
  stereo: boolean
}

function recordable({ model, channels, mixes }: RecorderDesk, field: 'record' | 'play'): Named[] {
  const strips = channels.map((channel) => ({
    base: `channel:${channel.id}`,
    label: `${field === 'record' ? 'Preamp · ' : ''}${stripLabel(model, channel)} ${channel.channel_name ?? ''}`.trim(),
    stereo: channel.width === 'stereo',
  }))
  if (field === 'play') return strips
  return [
    ...strips,
    ...mixes.filter((mix) => mix.kind !== 'dca' && mix.kind !== 'mute').map((mix) => ({ base: `mix:${mix.id}`, label: mixLabel(mix), stereo: mix.width === 'stereo' })),
  ]
}

/** An end in words: "Preamp · 5–6 Overheads · L". */
export function endLabel(context: RecorderDesk, field: 'record' | 'play', end: string): string {
  const named = end ? recordable(context, field).find((candidate) => candidate.base === baseOf(end)) : undefined
  if (!named) return '—'
  return named.stereo ? `${named.label} · ${sideOf(end) ? 'R' : 'L'}` : named.label
}

/**
 * What a track's select offers. Something stereo is offered whole first, but only where
 * the next track can take its R.
 */
export function endOptions(context: RecorderDesk, drafts: TrackDraft[], index: number, field: 'record' | 'play'): { value: string; label: string }[] {
  const next = index + 1 < context.tracks ? drafts[index + 1][field] : undefined
  return recordable(context, field).flatMap(({ base, label, stereo }) => {
    if (!stereo) return [{ value: `${base}:0`, label }]
    const sides = [
      { value: `${base}:0`, label: `${label} · L` },
      { value: `${base}:1`, label: `${label} · R` },
    ]
    return next === '' || next === `${base}:1` ? [{ value: `${base}:${BOTH}`, label: `${label} · L + R` }, ...sides] : sides
  })
}

/** A pick in a track's select. A playback takes the mode its channel already has: both sides share one. */
export function pickEnd(drafts: TrackDraft[], index: number, field: 'record' | 'play', value: string): TrackDraft[] {
  const both = value.endsWith(`:${BOTH}`)
  const base = value ? baseOf(value) : ''
  const sibling = field === 'play' && value ? drafts.find((draft, i) => i !== index && draft.play && baseOf(draft.play) === base) : undefined
  const mode = sibling?.mode ?? drafts[index].mode
  return drafts.map((draft, i) => {
    if (i !== index && !(both && i === index + 1)) return draft
    const end = both ? `${base}:${i === index ? 0 : 1}` : value
    return field === 'play' ? { ...draft, play: end, mode } : { ...draft, record: end }
  })
}

/** Soundcheck or source, for every track that plays into this one's channel. */
export function pickMode(drafts: TrackDraft[], index: number, mode: TrackDraft['mode']): TrackDraft[] {
  const base = baseOf(drafts[index].play)
  return drafts.map((draft) => (draft.play && baseOf(draft.play) === base ? { ...draft, mode } : draft))
}

/** Whether this track carries its channel's mode select: the first one that plays into it. */
export const ownsMode = (drafts: TrackDraft[], index: number) =>
  drafts[index].play !== '' && drafts.findIndex((draft) => draft.play !== '' && baseOf(draft.play) === baseOf(drafts[index].play)) === index

/** The stereo channels with one side recorded, and which side is missing. */
export function oneSided(channels: InputChannel[], drafts: TrackDraft[], tracks: number): Map<number, 'L' | 'R'> {
  const recorded = new Set(drafts.slice(0, tracks).map((draft) => draft.record))
  const missing = new Map<number, 'L' | 'R'>()
  for (const channel of channels) {
    if (channel.width !== 'stereo') continue
    const left = recorded.has(`channel:${channel.id}:0`)
    const right = recorded.has(`channel:${channel.id}:1`)
    if (left !== right) missing.set(channel.id, left ? 'R' : 'L')
  }
  return missing
}

/** "R not recorded" for a track whose channel misses its other side, else undefined. */
export function missingNote(missing: Map<number, 'L' | 'R'>, draft: TrackDraft): string | undefined {
  const [kind, id] = draft.record.split(':')
  const side = kind === 'channel' ? missing.get(Number(id)) : undefined
  return side && `${side} not recorded`
}

/** Whether a side of the desk's Main LR has no record track yet. */
export function mainUnrecorded(mixes: DeskMix[], drafts: TrackDraft[], tracks: number): boolean {
  const main = mixes.find((mix) => mix.kind === 'main' && mix.slot === 1)
  if (!main) return false
  const sides = main.width === 'stereo' ? [0, 1] : [0]
  return !sides.every((side) => drafts.slice(0, tracks).some((draft) => draft.record === `mix:${main.id}:${side}`))
}
