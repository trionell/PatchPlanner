import type { CSSProperties } from 'react'

/** Name, scribble colour, and how far down the fader sits, in percent. */
const STRIPS: [string, string, number][] = [
  ['Kick', '#f87171', 30],
  ['Snare', '#f87171', 36],
  ['Bass', '#60a5fa', 28],
  ['Guitar', '#4ade80', 44],
  ['Keys L', '#c084fc', 48],
  ['Keys R', '#c084fc', 48],
  ['Vocal', '#facc15', 18],
  ['Choir', '#22d3ee', 52],
]

export function DeskDemo() {
  return (
    <>
      <div className="sp-strips">
        {STRIPS.map(([name, color, y], i) => (
          <div className="sp-strip" key={name}>
            <div className="sp-scribble" style={{ background: color }}>
              <small>{i + 1}</small>
              {name}
            </div>
            <div aria-hidden="true" className="sp-throw">
              <div className="sp-fader" style={{ '--y': `${y}%`, '--w': `${(i * 0.07).toFixed(2)}s` } as CSSProperties} />
              <div className="sp-vu">
                <i className="sp-meter" style={{ '--t': `${(0.8 + i * 0.13).toFixed(2)}s`, '--d': `${-i * 0.5}s` } as CSSProperties} />
              </div>
            </div>
          </div>
        ))}
      </div>
      <div className="sp-files">
        <div>
          <h3>X32 and M32</h3>
          <span>A scene file, .scn</span>
        </div>
        <div>
          <h3>Waves eMotion LV1</h3>
          <span>A session file, .emo</span>
        </div>
      </div>
    </>
  )
}
