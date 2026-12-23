import type { CSSProperties, ReactNode } from 'react'
import { LINE_ART, type LineArtKind } from '../../lib/startPage'
import { cn } from '../../lib/utils'
import { useOnScreen } from './hooks'

/** Which of a drawing's lines carry a slow glint of light. */
const LIT_LINES = [2, 7, 12]

function LineArt({ kind, side }: { kind: LineArtKind; side: 'left' | 'right' | 'all' }) {
  const lines = LINE_ART[kind]
  return (
    <svg aria-hidden="true" className={`sp-bg sp-bg-${side}`} preserveAspectRatio="xMidYMid slice" viewBox="0 0 800 600">
      {lines.map((d, i) => (
        <path d={d} key={i} />
      ))}
      {LIT_LINES.map((line, i) => (
        <path
          className="sp-glint"
          d={lines[line]}
          key={`glint-${line}`}
          pathLength={1}
          style={{ '--t': `${11 + i * 4}s`, '--d': `${-i * 5}s` } as CSSProperties}
        />
      ))}
    </svg>
  )
}

/**
 * One band of the page. Its motion runs only while it is on screen, and
 * `sp-unseen` holds the lights down until it has been scrolled to.
 */
export function Section({
  id,
  className,
  art,
  artSide = 'all',
  children,
}: {
  id?: string
  className?: string
  art?: LineArtKind
  artSide?: 'left' | 'right' | 'all'
  children: ReactNode
}) {
  const [ref, { onScreen, seen }] = useOnScreen<HTMLElement>()
  return (
    <section
      className={cn('sp-section', className, !onScreen && 'sp-off', !seen && 'sp-unseen')}
      id={id}
      ref={ref}
    >
      {art && <LineArt kind={art} side={artSide} />}
      <div className="sp-wrap">{children}</div>
    </section>
  )
}
