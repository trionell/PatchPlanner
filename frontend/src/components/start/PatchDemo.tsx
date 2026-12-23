import { Fragment, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'
import {
  INPUT_COUNT, OPENING_PATCH, patchOrder, patchStatus, plug, SOURCES, type DemoPatch,
} from '../../lib/startPage'
import { useWidth } from './hooks'
import { Segmented } from './Segmented'

/*
 * The hero: a patch with one gap, small enough to finish in two clicks. It is
 * not the app's flow canvas or its matrix — those load, save and undo, and a
 * six-line example needs none of it.
 */

type View = 'flow' | 'sheet' | 'matrix'

const INPUTS = Array.from({ length: INPUT_COUNT }, (_, i) => i)

interface EditProps {
  patch: DemoPatch
  onPlug: (source: number, input: number | null) => void
}

interface FlowProps extends EditProps {
  armed: number | null
  onArm: (source: number | null) => void
  /** Set once the visitor has changed something: cables no longer draw in one by one. */
  touched: boolean
}

function cable(x1: number, y1: number, x2: number, y2: number, move = true) {
  const k = Math.max(18, (x2 - x1) / 2)
  return `${move ? `M${x1},${y1}` : ''}C${x1 + k},${y1} ${x2 - k},${y2} ${x2},${y2}`
}

const onActivate = (act: () => void) => (e: KeyboardEvent) => {
  if (e.key !== 'Enter' && e.key !== ' ') return
  e.preventDefault()
  act()
}

function Flow({ patch, onPlug, armed, onArm, touched }: FlowProps) {
  const [ref, measured] = useWidth<HTMLDivElement>(840)
  const [ghost, setGhost] = useState('')
  const drag = useRef<{ source: number; x: number; y: number; moved: boolean } | null>(null)

  const width = Math.max(300, measured)
  const small = width < 560
  const pitch = small ? 44 : 39 // a phone's inputs are tapped, so they get the full 44
  const height = small ? 422 : 396
  const margin = small ? 12 : 24
  const sourceW = small ? 92 : 176
  const boxW = small ? 66 : 150
  const deskW = small ? 90 : 176
  const boxX = (width - boxW) / 2 - (small ? 2 : 0)
  const deskX = width - margin - deskW
  const jackX = margin + sourceW
  const sourceY = (i: number) => 78 + i * 50
  const inputY = (i: number) => 70 + i * pitch

  function pressSource(i: number) {
    onArm(armed === i ? null : i)
  }

  function pressInput(i: number) {
    if (armed != null) return onPlug(armed, i)
    const holder = patch.indexOf(i)
    if (holder >= 0) return onPlug(holder, null)
    const gap = patch.indexOf(null)
    if (gap >= 0) onPlug(gap, i)
  }

  function endDrag() {
    drag.current = null
    setGhost('')
  }

  function onPointerDown(e: PointerEvent<SVGSVGElement>) {
    drag.current = null
    // A finger on the drawing is scrolling the page; it plugs by tapping.
    if (e.pointerType === 'touch') return
    const source = (e.target as Element).closest<SVGElement>('[data-source]')
    if (source) drag.current = { source: Number(source.dataset.source), x: e.clientX, y: e.clientY, moved: false }
  }

  function onPointerMove(e: PointerEvent<SVGSVGElement>) {
    const d = drag.current
    if (!d) return
    if (e.buttons === 0) return endDrag()
    if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) <= 6) return
    d.moved = true
    const r = e.currentTarget.getBoundingClientRect()
    setGhost(cable(jackX, sourceY(d.source), e.clientX - r.left, e.clientY - r.top))
  }

  function onPointerUp(e: PointerEvent<SVGSVGElement>) {
    const d = drag.current
    if (!d?.moved) return
    setGhost('')
    const input = document.elementFromPoint(e.clientX, e.clientY)?.closest<SVGElement>('[data-input]')
    if (input) onPlug(d.source, Number(input.dataset.input))
  }

  /** The browser sends a click after a drag as well; that one is not a press. */
  function press(act: () => void) {
    const dragged = drag.current?.moved
    drag.current = null
    if (!dragged) act()
  }

  return (
    <div ref={ref}>
      <svg
        aria-label="Example patch"
        className="sp-flow"
        height={height}
        onPointerDown={onPointerDown}
        onPointerLeave={endDrag}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        role="group"
        viewBox={`0 0 ${width} ${height}`}
      >
        <g fill="#a1a1aa" fontSize="14">
          <text x={margin} y="28">{small ? 'Stage' : 'On stage'}</text>
          <text x={boxX} y="28">{small ? 'Box' : 'Stagebox'}</text>
          <text x={deskX} y="28">Desk</text>
        </g>
        <g fill="#1f2028" stroke="#3f3f46">
          <rect height={INPUT_COUNT * pitch + 16} rx="10" width={boxW} x={boxX} y="42" />
          <rect height={INPUT_COUNT * pitch + 16} rx="10" width={deskW} x={deskX} y="42" />
        </g>

        {SOURCES.map(({ name }, i) => {
          const input = patch[i]
          if (input == null) return null
          const toBox = cable(jackX, sourceY(i), boxX, inputY(input))
          // Keyed by where it lands, so plugging mounts a new path and it draws itself in.
          return (
            <g fill="none" key={`${name}-${input}`} pointerEvents="none">
              <path d={toBox} opacity=".5" stroke="#000" strokeWidth="7" />
              <path
                className="sp-draw"
                d={toBox}
                pathLength={1}
                stroke="#f59e0b"
                strokeLinecap="round"
                strokeWidth="3"
                style={{ animationDelay: touched ? '0s' : `${i * 0.12}s` }}
              />
              <path d={cable(boxX + boxW, inputY(input), deskX, sourceY(i))} stroke="#d97706" strokeDasharray="5 5" strokeWidth="2" />
            </g>
          )
        })}

        {SOURCES.map(({ name, mic, color }, i) => {
          const y = sourceY(i)
          const input = patch[i]
          const on = input != null
          const meterX = deskX + deskW - (small ? 11 : 20)
          return (
            <Fragment key={name}>
              <g
                aria-label={`${name}, ${on ? `plugged into input ${input + 1}` : 'not plugged in'}`}
                aria-pressed={armed === i}
                className="sp-jack"
                data-source={i}
                onClick={() => press(() => pressSource(i))}
                onKeyDown={onActivate(() => pressSource(i))}
                role="button"
                tabIndex={0}
              >
                <rect fill="#18181b" height="42" rx="8" stroke={armed === i ? '#f59e0b' : on ? '#3f3f46' : '#ef4444'} width={sourceW} x={margin} y={y - 21} />
                {/* Fills the gaps between boxes, and reaches past the jack. */}
                <rect fill="transparent" height="50" width={sourceW + 12} x={margin} y={y - 25} />
                <text fill="#f4f4f5" fontSize={small ? 14.5 : 15.5} fontWeight="600" x={margin + (small ? 10 : 14)} y={y + (small ? 5 : -1)}>{name}</text>
                {!small && <text fill="#a1a1aa" fontSize="13" x={margin + 14} y={y + 15}>{mic}</text>}
                <circle className="sp-ring" cx={jackX} cy={y} fill="#09090b" r="9" stroke={on ? '#f59e0b' : '#ef4444'} strokeWidth="2.5" />
                {on ? <circle cx={jackX} cy={y} fill="#f59e0b" r="4" /> : <circle className="sp-ping" cx={jackX} cy={y} fill="none" r="9" stroke="#ef4444" />}
              </g>
              <g pointerEvents="none">
                <rect fill={on ? color : '#3f3f46'} height="26" rx="2" width="4" x={deskX + (small ? 14 : 18)} y={y - 13} />
                <text fill={on ? '#f4f4f5' : '#71717a'} fontSize={small ? 14 : 15.5} x={deskX + (small ? 24 : 32)} y={y + 5}>{small ? name : `${i + 1}\u2002${name}`}</text>
                <circle cx={deskX} cy={y} fill={on ? '#f59e0b' : '#09090b'} r="5" stroke="#71717a" />
                <rect fill="#27272a" height="26" rx="2" width={small ? 4 : 6} x={meterX} y={y - 13} />
                {on && (
                  <rect
                    className="sp-meter"
                    fill="#22c55e"
                    height="26"
                    rx="2"
                    style={{ '--t': `${(0.9 + i * 0.17).toFixed(2)}s`, '--d': `${-i * 0.4}s` } as CSSProperties}
                    width={small ? 4 : 6}
                    x={meterX}
                    y={y - 13}
                  />
                )}
              </g>
            </Fragment>
          )
        })}

        {INPUTS.map((i) => {
          const holder = patch.indexOf(i)
          const used = holder >= 0
          const lit = used || armed != null
          const y = inputY(i)
          return (
            <g
              aria-label={`Stagebox input ${i + 1}, ${used ? `used by ${SOURCES[holder].name}` : 'free'}`}
              className="sp-jack"
              data-input={i}
              key={i}
              onClick={() => press(() => pressInput(i))}
              onKeyDown={onActivate(() => pressInput(i))}
              role="button"
              tabIndex={0}
            >
              <rect fill="transparent" height={pitch} width={boxW + 14} x={boxX - 14} y={y - pitch / 2} />
              <circle className="sp-ring" cx={boxX} cy={y} fill="#09090b" r="9" stroke={lit ? '#f59e0b' : '#71717a'} strokeWidth="2.5" />
              {used && <circle cx={boxX} cy={y} fill="#f59e0b" r="4" />}
              <text fill={lit ? '#f4f4f5' : '#a1a1aa'} fontSize="14.5" x={boxX + 20} y={y + 5}>{small ? i + 1 : `In ${i + 1}`}</text>
              <circle cx={boxX + boxW} cy={y} fill={used ? '#f59e0b' : '#09090b'} r="5" stroke="#71717a" />
            </g>
          )
        })}

        {SOURCES.map(({ name }, i) => {
          const input = patch[i]
          if (input == null) return null
          const path = `${cable(jackX, sourceY(i), boxX, inputY(input))}L${boxX + boxW},${inputY(input)}${cable(boxX + boxW, inputY(input), deskX, sourceY(i), false)}`
          return (
            <circle
              className="pp-pulse-dot sp-pulse"
              key={`${name}-${input}`}
              pointerEvents="none"
              r="4.5"
              style={{
                offsetPath: `path('${path}')`,
                animationDuration: `${(2.4 + i * 0.13).toFixed(2)}s`,
                animationDelay: `${(0.5 + (touched ? 0 : i * 0.4)).toFixed(2)}s`,
              }}
            />
          )
        })}
        <path d={ghost} fill="none" pointerEvents="none" stroke="#fbbf24" strokeLinecap="round" strokeWidth="3" />
      </svg>
    </div>
  )
}

function Swatch({ color }: { color: string }) {
  return <i className="sp-swatch" style={{ background: color }} />
}

function Sheet({ patch, onPlug }: EditProps) {
  return (
    <table className="sp-sheet">
      <thead>
        <tr>
          <th>Channel</th>
          <th className="sp-wide">Mic</th>
          <th>Stagebox input</th>
          <th className="sp-wide">Cable</th>
        </tr>
      </thead>
      <tbody>
        {SOURCES.map(({ name, mic, color }, i) => (
          <tr key={name}>
            <td><Swatch color={color} />{i + 1}&ensp;{name}</td>
            <td className="sp-wide">{mic}</td>
            <td>
              <select
                aria-label={`Input for ${name}`}
                className={patch[i] == null ? 'sp-gap' : undefined}
                onChange={(e) => onPlug(i, e.target.value === '' ? null : Number(e.target.value))}
                value={patch[i] ?? ''}
              >
                <option value="">Not plugged in</option>
                {INPUTS.map((input) => (
                  <option key={input} value={input}>Input {input + 1}</option>
                ))}
              </select>
            </td>
            <td className="sp-wide">{patch[i] != null && 'XLR, 10 m'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function Matrix({ patch, onPlug }: EditProps) {
  return (
    <div className="sp-matrix">
      <table>
        <thead>
          <tr>
            <td />
            {INPUTS.map((input) => <th key={input} scope="col">{input + 1}</th>)}
          </tr>
        </thead>
        <tbody>
          {SOURCES.map(({ name, color }, i) => (
            <tr key={name}>
              <th scope="row"><Swatch color={color} />{name}</th>
              {INPUTS.map((input) => {
                const on = patch[i] === input
                return (
                  <td key={input}>
                    <button
                      aria-label={`${name} to input ${input + 1}`}
                      aria-pressed={on}
                      onClick={() => onPlug(i, on ? null : input)}
                      type="button"
                    />
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function PatchDemo({ paused, onPause }: { paused: boolean; onPause: (paused: boolean) => void }) {
  const [view, setView] = useState<View>('flow')
  const [armed, setArmed] = useState<number | null>(null)
  // The patch before the last change too: the order marks the lines that moved.
  const [{ patch, before, touched }, setState] = useState({ patch: OPENING_PATCH, before: OPENING_PATCH, touched: false })

  function onPlug(source: number, input: number | null) {
    setArmed(null)
    setState((s) => ({ patch: plug(s.patch, source, input), before: s.patch, touched: true }))
  }

  const was = patchOrder(before)
  const complete = armed == null && patch.every((input) => input != null)

  return (
    <div className="sp-demo">
      <div className="sp-bar">
        <Segmented
          label="Show the patch as"
          onChange={(next) => {
            setView(next)
            setArmed(null)
          }}
          options={[['flow', 'Flow'], ['sheet', 'Sheet'], ['matrix', 'Matrix']]}
          value={view}
        />
        <button
          className="sp-link"
          onClick={() => {
            setArmed(null)
            setState({ patch: OPENING_PATCH, before: OPENING_PATCH, touched: true })
          }}
          type="button"
        >
          Start over
        </button>
        <button className="sp-link sp-pause" onClick={() => onPause(!paused)} type="button">
          {paused ? 'Play motion' : 'Pause motion'}
        </button>
        <div className={complete ? 'sp-status sp-ok' : 'sp-status'} role="status">
          <i />
          <span>{patchStatus(patch, armed)}</span>
        </div>
      </div>
      <div className="sp-demo-body">
        <div className="sp-stage">
          {view === 'flow' && <Flow armed={armed} onArm={setArmed} onPlug={onPlug} patch={patch} touched={touched} />}
          {view === 'sheet' && <Sheet onPlug={onPlug} patch={patch} />}
          {view === 'matrix' && <Matrix onPlug={onPlug} patch={patch} />}
        </div>
        <aside className="sp-follow">
          <h3>The rental order follows</h3>
          <p>Each cable you plug in is added.</p>
          <ul>
            {patchOrder(patch).map(({ item, quantity }, i) => (
              <li key={item}>
                <span>{item}</span>
                <b className={quantity !== was[i].quantity ? 'sp-bump' : undefined} key={quantity}>{quantity}</b>
              </li>
            ))}
          </ul>
        </aside>
      </div>
    </div>
  )
}
