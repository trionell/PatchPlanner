import type { CSSProperties } from 'react'
import { RIG } from '../../lib/startPage'
import { useWidth } from './hooks'

const COLOR = { wash: '#fbbf24', spot: '#7dd3fc' }
const ROW_H = 112

export function LightingDemo() {
  const [ref, measured] = useWidth<HTMLDivElement>(650)
  const width = Math.max(300, measured)
  const small = width < 560
  const perRow = small ? 6 : 12
  const rows = small ? 2 : 1
  const height = small ? 232 : 250
  const step = (width - 20) / perRow

  let zigzag = ''
  for (let x = 6; x < width - 20; x += 20) zigzag += `l10 18l10 -18`

  return (
    <div ref={ref}>
      <svg aria-label={`Example truss with ${RIG.length} fixtures, each with its number and DMX address`} className="sp-rig" height={height} role="img" viewBox={`0 0 ${width} ${height}`}>
        {Array.from({ length: rows }, (_, row) => {
          const y = 14 + row * ROW_H
          return <path d={`M4 ${y}H${width - 4}M4 ${y + 18}H${width - 4}M6 ${y}${zigzag}`} fill="none" key={row} stroke="#71717a" strokeWidth="2" />
        })}
        {RIG.map((fixture, i) => {
          const x = 10 + step * ((i % perRow) + 0.5)
          const y = 14 + Math.floor(i / perRow) * ROW_H
          const spot = fixture.kind === 'spot'
          const spread = spot ? 16 : 34
          const color = COLOR[fixture.kind]
          return (
            <g key={fixture.id}>
              {/* Two rows on a phone leave no floor to throw light on. */}
              {!small && (
                <path
                  className="sp-beam"
                  d={`M${x - 7} ${y + 58}L${x - spread} ${height}H${x + spread}L${x + 7} ${y + 58}Z`}
                  fill={color}
                  fillOpacity=".15"
                  style={{
                    transformOrigin: `${x}px ${y + 44}px`,
                    '--w': `${(i * 0.09).toFixed(2)}s`,
                    '--a': spot ? '9deg' : '3deg',
                    '--t': `${(spot ? 3.4 + i * 0.21 : 5 + i * 0.3).toFixed(2)}s`,
                    '--d': `${(-i * 0.7).toFixed(1)}s`,
                  } as CSSProperties}
                />
              )}
              <path d={`M${x - 9} ${y + 18}v14h18v-14`} fill="none" stroke="#a1a1aa" strokeWidth="2" />
              <rect fill="#27272a" height={spot ? 30 : 24} rx={spot ? 4 : 9} stroke={color} strokeWidth="2" width="20" x={x - 10} y={y + 30} />
              <g textAnchor="middle">
                <text fill="#f4f4f5" fontSize="14" x={x} y={y + 80}>{fixture.id}</text>
                <text fill="#a1a1aa" fontSize="13" x={x} y={y + 97}>1.{fixture.address}</text>
              </g>
            </g>
          )
        })}
      </svg>
      <div aria-hidden="true">
        <div className="sp-universe">
          {RIG.map((fixture, i) => (
            <i
              key={fixture.id}
              style={{
                '--w': `${(i * 0.09).toFixed(2)}s`,
                width: `${(fixture.channels / 512) * 100}%`,
                background: COLOR[fixture.kind],
              } as CSSProperties}
            />
          ))}
        </div>
        <div className="sp-ruler"><span>1</span><span>Universe 1</span><span>512</span></div>
      </div>
    </div>
  )
}
