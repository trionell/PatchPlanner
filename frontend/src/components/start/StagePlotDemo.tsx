import { useLayoutEffect, useRef, useState } from 'react'
import { getStagePlotIcon, iconGlyph, iconViewBox } from '../../lib/stagePlotIcons'
import type { StagePlotView } from '../../types'
import { useWidth } from './hooks'
import { Segmented } from './Segmented'

/** Centimetres: x from stage right, y from upstage, z from the floor. */
interface Item {
  id: string
  icon?: string
  x: number
  y: number
  z: number
  w: number
  d: number
  h: number
}

const STAGE_W = 800
const STAGE_D = 520
const TRIM = 420

const RISER: Item = { id: 'riser', x: 275, y: 40, z: 0, w: 250, d: 200, h: 40 }

/** Icon, centre x, centre y, z. The sizes are the app's own defaults. */
const PLACED: [string, number, number, number][] = [
  ['drums', 400, 140, 40],
  ['person', 150, 250, 0],
  ['keyboard', 640, 240, 0],
  ['person', 640, 190, 0],
  ['person', 400, 370, 0],
  ['mic', 400, 415, 0],
  ['monitor', 400, 480, 0],
  ['monitor', 140, 440, 0],
  ['speaker', 45, 470, 0],
  ['speaker', 755, 470, 0],
  ['truss', 300, 320, TRIM],
  ['truss', 500, 320, TRIM],
  ['fixture', 240, 320, TRIM - 35],
  ['fixture', 345, 320, TRIM - 35],
  ['fixture', 455, 320, TRIM - 35],
  ['fixture', 560, 320, TRIM - 35],
]

const ITEMS: Item[] = [
  RISER,
  ...PLACED.flatMap(([icon, x, y, z], i): Item[] => {
    const size = getStagePlotIcon(icon)?.defaults
    if (!size) return []
    const { width_cm: w, depth_cm: d, height_cm: h } = size
    return [{ id: `${icon}-${i}`, icon, x: x - w / 2, y: y - d / 2, z, w, d, h }]
  }),
]

type Box = [x: number, y: number, w: number, h: number]

/** Every view shares one frame, 8 m by 5.2 m, so an item can travel between them. */
const SIDE_INSET = (STAGE_W - STAGE_D) / 2

function boxOf(item: Item, view: StagePlotView): Box {
  const { x, y, z, w, d, h } = item
  if (view === 'top') return [x, y, w, d]
  if (view === 'front') return [x, STAGE_D - z - h, w, h]
  return [SIDE_INSET + STAGE_D - y - d, STAGE_D - z - h, d, h]
}

/** Nearest the viewer is drawn last. */
function drawOrder(view: StagePlotView): Item[] {
  if (view === 'top') return [...ITEMS].sort((a, b) => a.z - b.z)
  if (view === 'front') return [...ITEMS].sort((a, b) => a.y + a.d - (b.y + b.d))
  return [...ITEMS].sort((a, b) => a.x - b.x)
}

const SEEN_FROM: Record<StagePlotView, string> = {
  top: 'Seen from above, audience at the bottom',
  front: 'Seen from the audience',
  side: 'Seen from the side, audience to the left',
}

const range = (end: number) => Array.from({ length: Math.floor(end / 100) + 1 }, (_, i) => i * 100)

export function StagePlotDemo() {
  const [view, setView] = useState<StagePlotView>('top')
  const [frame, width] = useWidth<HTMLDivElement>(600)
  const svg = useRef<SVGSVGElement>(null)
  const drawn = useRef<StagePlotView>('top')

  // Turning the plot moves each item from its box in the last view to its box in
  // this one, which is what says the three views are one set of items.
  useLayoutEffect(() => {
    const from = drawn.current
    drawn.current = view
    if (from === view || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    for (const item of ITEMS) {
      const [x, y, w, h] = boxOf(item, view)
      const [x0, y0, w0, h0] = boxOf(item, from)
      svg.current?.querySelector(`[data-item="${item.id}"]`)?.animate(
        [
          { transform: `translate(${x0 - (x * w0) / w}px, ${y0 - (y * h0) / h}px) scale(${w0 / w}, ${h0 / h})` },
          { transform: 'none' },
        ],
        { duration: 650, easing: 'cubic-bezier(.3,.8,.25,1)' },
      )
    }
  }, [view])

  // Lettering keeps a readable size on a phone, where the drawing is a third as wide.
  const font = Math.max(18, (14 * (STAGE_W + 124)) / Math.max(200, width))
  const pad = Math.max(62, font * 2.1)
  const left = view === 'side' ? SIDE_INSET : 0
  const right = view === 'side' ? SIDE_INSET + STAGE_D : STAGE_W
  const top = view === 'top' ? 0 : STAGE_D - TRIM

  return (
    <div className="sp-panel">
      <div className="sp-panel-head">
        <div>
          <h3>Main stage</h3>
          <small>{SEEN_FROM[view]}</small>
        </div>
        <Segmented label="View" onChange={setView} options={[['top', 'Top'], ['front', 'Front'], ['side', 'Side']]} value={view} />
      </div>
      <div ref={frame}>
        <svg
          aria-label="Example stage plot to scale: drums on a riser, keys, vocals, wedges, speakers and a truss with four lights"
          className="sp-plot"
          ref={svg}
          role="img"
          viewBox={`${-pad} -24 ${STAGE_W + pad * 2} ${STAGE_D + 46 + font * 1.9}`}
        >
          <g stroke="#27272a">
            {range(STAGE_W).map((x) => <path d={`M${x} 0V${STAGE_D}`} key={`x${x}`} />)}
            {range(STAGE_D).map((y) => <path d={`M0 ${view === 'top' ? y : STAGE_D - y}H${STAGE_W}`} key={`y${y}`} />)}
          </g>
          {view === 'top' ? (
            <rect fill="none" height={STAGE_D} stroke="#71717a" strokeWidth="3" width={STAGE_W} />
          ) : (
            <path d={`M-30 ${STAGE_D}H${STAGE_W + 30}`} stroke="#71717a" strokeWidth="4" />
          )}
          {drawOrder(view).map((item) => {
            const [x, y, w, h] = boxOf(item, view)
            return (
              <g data-item={item.id} key={item.id}>
                {item.icon ? (
                  <svg color="#d4d4d8" height={h} overflow="visible" preserveAspectRatio="none" viewBox={iconViewBox(item.icon, view)} width={w} x={x} y={y}>
                    {iconGlyph(item.icon, view)}
                  </svg>
                ) : (
                  <>
                    <rect fill="#1f2028" height={h} stroke="#a1a1aa" strokeWidth="2.5" width={w} x={x} y={y} />
                    {/* Phone-sized lettering would print over the drums. */}
                    {view === 'top' && font < 24 && <text fill="#d4d4d8" fontSize={font} x={x + 8} y={y + font + 3}>Riser 40 cm</text>}
                  </>
                )}
              </g>
            )
          })}
          <g stroke="#f59e0b" strokeWidth="2">
            <path d={`M${left} ${STAGE_D + 22}H${right}M${left} ${STAGE_D + 15}v14M${right} ${STAGE_D + 15}v14`} />
            <path d={`M-24 ${top}V${STAGE_D}M-31 ${top}h14M-31 ${STAGE_D}h14`} />
          </g>
          <g fill="#fcd34d" fontSize={font} textAnchor="middle">
            <text x={STAGE_W / 2} y={STAGE_D + font + 29}>{(right - left) / 100} m</text>
            <text transform={`rotate(-90 -34 ${(top + STAGE_D) / 2})`} x="-34" y={(top + STAGE_D) / 2}>{(STAGE_D - top) / 100} m</text>
          </g>
        </svg>
      </div>
    </div>
  )
}
