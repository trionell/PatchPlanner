import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { useIsMobile } from '../../../hooks/useIsMobile'
import { hiddenSummary, jackKeys, portSpans, type PortBox, type PortGroup } from '../../../lib/hiddenPorts'
import type { HiddenPort, PortChange, PortSide } from '../../../types'
import { Button } from '../../ui/Button'
import { Note } from './InspectorRail'
import { MICRO_LABEL, PORT_KEY, PORT_KEY_HIDDEN, PORT_KEY_PATCHED, PORT_KEY_SHOWN } from './tokens'

const HEADING: Record<PortSide, string> = { both: 'Jacks', in: 'In', out: 'Out', link: 'Links' }
const ONE: Record<PortSide, string> = { both: 'Jack', in: 'In', out: 'Out', link: 'Link' }

/** Keys a row: most stageboxes are laid out in eights, and six is what 44 px leaves a phone. */
const ACROSS = { desk: 8, hand: 6 }

/** How finely a drag is followed, in px: well under a key's width and height. */
const SWEEP_STEP = 8

interface Sweep {
  side: PortSide
  hidden: boolean
  ports: Set<number>
}

/**
 * Which of a box's jacks its panel draws (components.md §3): a key a jack, in the
 * inspector of a stagebox, a stage multi, a device or a desk's own jack panel. A
 * stereo jack is one key for both its ports, and keys count jacks (device-jacks).
 *
 * A patched jack's key is locked, so no cable can lose an end. A viewer gets the hidden
 * numbers as text and no control.
 */
export function PortKeys({
  box,
  groups,
  marks,
  colorOf,
  onChange,
  readOnly,
}: {
  box: PortBox
  groups: PortGroup[]
  marks: HiddenPort[]
  /** The colour of the run on a patched jack. */
  colorOf: (side: PortSide, port: number) => string | undefined
  onChange: (change: PortChange) => void
  readOnly: boolean
}) {
  const isMobile = useIsMobile()
  const [sweep, setSweep] = useState<Sweep | null>(null)
  /** The one key in each list that Tab reaches; the arrows move it. */
  const [tabStop, setTabStop] = useState<Partial<Record<PortSide, number>>>({})
  const rootRef = useRef<HTMLDivElement>(null)
  const stopRef = useRef<(() => void) | null>(null)
  /** A sweep ends in a click on a key, which must not toggle that key back. */
  const swept = useRef(false)
  useEffect(() => () => stopRef.current?.(), [])

  if (groups.length === 0) return null
  const summary = hiddenSummary(groups)
  const total = groups.reduce((sum, group) => sum + group.count, 0)

  if (readOnly) {
    if (!summary) return null
    return (
      <Note label="Hidden jacks">
        <span className="text-[11px] leading-snug text-zinc-400">
          {summary.count} of {total}, all unpatched
        </span>
        {groups
          .filter((group) => group.hidden.size > 0)
          .map((group) => (
            <span key={group.side} className="font-mono text-[11px] text-zinc-400">
              {group.side === 'both' ? '' : `${HEADING[group.side]} `}
              {portSpans(group.hidden)}
            </span>
          ))}
      </Note>
    )
  }

  const set = (ports: PortChange['ports'], hidden: boolean) => {
    if (ports.length > 0) onChange({ graph: box.graph, kind: box.kind, ref_id: box.id, ports, hidden })
  }
  const unpatched = groups.flatMap((group) =>
    jackKeys(group)
      .filter((key) => !key.patched && !key.hidden)
      .flatMap((key) => key.ports.map((port) => ({ side: group.side, port }))),
  )
  /** The ports of the jack a key stands for, by its first port. */
  const jackOf = (group: PortGroup, port: number) => group.jacks.find((ports) => ports.includes(port)) ?? [port]
  // Every mark the box has, also those past a count that was lowered: after *Show all*
  // nothing of it may come back hidden.
  const everyMark = marks.filter((mark) => mark.graph === box.graph && mark.kind === box.kind && mark.ref_id === box.id).map(({ side, port }) => ({ side, port }))

  const startSweep = (group: PortGroup, port: number, event: ReactPointerEvent) => {
    swept.current = false
    // A finger dragging here scrolls the sheet.
    if (isMobile || event.pointerType === 'touch' || event.button !== 0 || jackOf(group, port).some((p) => group.patched.has(p))) return
    stopRef.current?.()
    const current: Sweep = { side: group.side, hidden: !group.hidden.has(port), ports: new Set([port]) }
    let x = event.clientX
    let y = event.clientY
    const portAt = (left: number, top: number): number | undefined => {
      const key = document.elementFromPoint(left, top)?.closest<HTMLElement>('[data-port-key-side]')
      return key && rootRef.current?.contains(key) && key.dataset.portKeySide === group.side ? Number(key.dataset.portNumber) : undefined
    }
    const listeners = new AbortController()
    const options = { signal: listeners.signal }
    const end = () => {
      listeners.abort()
      stopRef.current = null
      setSweep(null)
    }
    stopRef.current = () => listeners.abort()
    window.addEventListener(
      'pointermove',
      (move) => {
        if (move.pointerId !== event.pointerId) return
        // Every key on the way, not only the one each event lands on: a quick drag
        // reports positions further apart than a key is wide.
        const steps = Math.ceil(Math.hypot(move.clientX - x, move.clientY - y) / SWEEP_STEP)
        const before = current.ports.size
        for (let step = 1; step <= steps; step++) {
          const over = portAt(x + ((move.clientX - x) * step) / steps, y + ((move.clientY - y) * step) / steps)
          if (over !== undefined && !jackOf(group, over).some((p) => group.patched.has(p))) current.ports.add(over)
        }
        x = move.clientX
        y = move.clientY
        if (current.ports.size === before) return
        swept.current = true
        setSweep({ ...current, ports: new Set(current.ports) })
      },
      options,
    )
    window.addEventListener(
      'pointerup',
      (up) => {
        if (up.pointerId !== event.pointerId) return
        end()
        if (swept.current) set([...current.ports].flatMap((swiped) => jackOf(group, swiped).map((port) => ({ side: group.side, port }))), current.hidden)
      },
      options,
    )
    // Outlives the sweep, which Esc can end with the button still down: the click that
    // follows is swallowed, and a later Space on a key is not.
    window.addEventListener('pointerup', () => setTimeout(() => (swept.current = false)), { once: true })
    window.addEventListener('pointercancel', (cancel) => cancel.pointerId === event.pointerId && end(), options)
    window.addEventListener(
      'keydown',
      (key) => {
        if (key.key !== 'Escape' || !swept.current) return
        key.preventDefault()
        key.stopPropagation()
        end()
      },
      { ...options, capture: true },
    )
  }

  const toggle = (group: PortGroup, index: number, key: { ports: number[]; hidden: boolean; patched: boolean }) => {
    if (swept.current) return
    setTabStop((stops) => ({ ...stops, [group.side]: index }))
    if (!key.patched) set(key.ports.map((port) => ({ side: group.side, port })), !key.hidden)
  }

  const across = isMobile ? ACROSS.hand : ACROSS.desk
  // Arrows walk the keys, so a stereo jack is one step.
  const walk = (group: PortGroup, index: number, event: KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: across, ArrowUp: -across }[event.key]
    if (step === undefined) return
    event.preventDefault()
    const next = index + step
    const keys = group.jacks
    if (next < 0 || next >= keys.length) return
    setTabStop((stops) => ({ ...stops, [group.side]: next }))
    rootRef.current?.querySelector<HTMLElement>(`[data-port-key-side="${group.side}"][data-port-number="${keys[next][0]}"]`)?.focus()
  }

  const button = isMobile ? 'h-11 flex-1 text-sm' : 'h-7 px-2.5 text-xs'
  const small = isMobile ? 'text-xs' : 'text-[10px]'
  return (
    <div ref={rootRef} className="flex flex-col gap-2.5">
      <div className="flex gap-1.5">
        <Button variant="outline" className={button} disabled={unpatched.length === 0} onClick={() => set(unpatched, true)}>
          Hide unpatched
        </Button>
        <Button variant="outline" className={button} disabled={!summary} onClick={() => set(everyMark, false)}>
          Show all
        </Button>
      </div>
      {groups.map((group) => (
        <div key={group.side} className="flex flex-col gap-1.5">
          <div className="flex items-baseline justify-between">
            <span className={MICRO_LABEL}>{HEADING[group.side]}</span>
            <span className={`font-mono text-zinc-500 ${small}`}>
              {jackKeys(group).filter((key) => !key.hidden).length} of {group.jacks.length} shown
            </span>
          </div>
          <div role="group" aria-label={HEADING[group.side]} className={`grid select-none ${isMobile ? 'grid-cols-6 gap-1.5' : 'grid-cols-8 gap-[3px]'}`}>
            {jackKeys(group).map((key, index) => {
              const port = key.ports[0]
              const patched = key.patched
              const hidden = sweep?.side === group.side && sweep.ports.has(port) ? sweep.hidden : key.hidden
              // Numbered by jack, so an HP amp's eight stereo outputs read 1 to 8.
              const number = `${index + 1}`
              const name = `${ONE[group.side]} ${number}`
              return (
                <button
                  key={port}
                  type="button"
                  role="checkbox"
                  aria-checked={!hidden}
                  aria-disabled={patched || undefined}
                  aria-label={patched ? `${name}, patched, always shown` : name}
                  title={`${name}: ${patched ? 'patched, always shown' : hidden ? 'hidden' : 'shown'}`}
                  tabIndex={index === Math.min(tabStop[group.side] ?? 0, group.jacks.length - 1) ? 0 : -1}
                  data-port-key-side={group.side}
                  data-port-number={port}
                  className={`${PORT_KEY} ${isMobile ? 'h-11 text-[13px]' : 'h-6 text-[10px]'} ${patched ? PORT_KEY_PATCHED : hidden ? PORT_KEY_HIDDEN : PORT_KEY_SHOWN}`}
                  onPointerDown={(event) => startSweep(group, port, event)}
                  onClick={() => toggle(group, index, key)}
                  onKeyDown={(event) => walk(group, index, event)}
                >
                  {number}
                  {patched && <PatchedDot color={colorOf(group.side, port)} />}
                </button>
              )
            })}
          </div>
        </div>
      ))}
      <div className={`flex flex-wrap items-center gap-x-2.5 gap-y-1 text-zinc-400 ${small}`}>
        {(
          [
            ['shown', PORT_KEY_SHOWN],
            ['hidden', PORT_KEY_HIDDEN],
            ['patched, always shown', PORT_KEY_PATCHED],
          ] as const
        ).map(([meaning, look]) => (
          <span key={meaning} className="flex items-center gap-1">
            <span aria-hidden className={`${PORT_KEY} pointer-events-none h-4 w-5 text-[9px] leading-none ${look}`}>
              5{look === PORT_KEY_PATCHED && <PatchedDot />}
            </span>
            {meaning}
          </span>
        ))}
      </div>
      {(box.kind === 'stage_multi' || box.kind === 'console_local') && (
        <p className="text-[11px] leading-snug text-zinc-400">Changes the {box.graph === 'input' ? 'Inputs' : 'Outputs'} graph only.</p>
      )}
    </div>
  )
}

function PatchedDot({ color }: { color?: string }) {
  return <span aria-hidden className="h-[5px] w-[5px] shrink-0 rounded-full bg-amber-500" style={color ? { backgroundColor: color } : undefined} />
}
