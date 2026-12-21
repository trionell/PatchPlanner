import type { ReactNode } from 'react'
import { isMoved, missedAlong, nextFit, plural, type Plan } from '../../../lib/matrix'
import { readSquare, squareText } from '../../../lib/matrixSquares'
import { accept, back, blockWords, directionWord, dropBlock, bothOnLine, halfCarriesBoth, halfText, leaveHalf, unpatchBlock } from '../../../lib/matrixSession'
import type { Matrix } from '../../../hooks/useMatrix'
import { cn } from '../../../lib/utils'
import { Button } from '../../ui/Button'
import { Legend } from './MatrixMarks'
import { MatrixQuestion } from './MatrixQuestion'

/** "down 3" the way the button says it. */
const reach = (end: 'from' | 'to', by: number) => `${Math.abs(by)} ${directionWord(end, by)}`

/**
 * The line that closes the grid: it reads the square under the pointer, carries a
 * held block's controls, and asks.
 */
export function MatrixLine({ m, plan, hover, boxText, itemLabel, onStep, onGoTo, onPickFor, onLeave }: {
  m: Matrix
  plan: Plan | null
  hover: { from: string; to: string } | null
  /** What a box being drawn will do. */
  boxText?: string
  itemLabel: (id: number) => string
  onStep: (end: 'from' | 'to', by: 1 | -1) => void
  onGoTo: (by: number) => void
  onPickFor: (groups: string[]) => void
  /** Focus goes back to the grid, so the keyboard keeps working. */
  onLeave: () => void
}) {
  const { session, patch, table } = m
  const holding = !!session.block || !!session.half
  const frame = (content: ReactNode) => (
    <div
      role="status"
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        event.stopPropagation()
        m.setSession(back(session))
        onLeave()
      }}
      className={cn('flex min-h-[33px] flex-none flex-wrap items-center gap-x-3 gap-y-1.5 border-t bg-zinc-950/60 px-3 py-[7px] text-[11px] text-zinc-400', holding && !session.ask ? 'border-amber-500' : 'border-zinc-800')}
    >
      {content}
    </div>
  )
  const leave = () => {
    m.setSession(back(session))
    onLeave()
  }

  if (session.ask) {
    return frame(<MatrixQuestion question={session.ask} itemLabel={itemLabel} pending={m.saving} onAccept={() => m.act((_, now) => accept(now))} onBack={leave} />)
  }

  if (session.block && plan) {
    const words = blockWords(patch, session, plan)
    const { move, block } = session
    const moved = isMoved(move)
    const groups = new Set(block.groups)
    const fit = words.bad && !move.box ? nextFit(patch, groups, move, session.along) : undefined
    const arrow = (end: 'from' | 'to', by: 1 | -1, glyph: string) => (
      <Button key={glyph} size="xs" variant="outline" className="h-[26px] w-[26px] px-0" aria-label={`Move ${directionWord(end, by)} one`} onClick={() => onStep(end, by)}>
        {glyph}
      </Button>
    )
    const along = words.behind > 0 && (
      <label className="flex cursor-pointer items-center gap-1.5">
        <input type="checkbox" className="accent-amber-500" checked={session.along} onChange={(event) => m.setSession({ ...session, along: event.target.checked })} />
        <span>
          Take the {plural(words.behind, words.behindNoun)} on the other side of these jacks along.
          {!session.along && !words.bad && missedAlong(patch, plan, move)}
        </span>
      </label>
    )
    return frame(
      <>
        <span>
          <b className="font-medium text-zinc-100">{words.after ? `${words.before} → ${words.after}` : words.before}</b>
          {words.after ? ', ' : ' '}
          {words.stays}
        </span>
        <span className="inline-flex items-center gap-[3px]"><span className="text-[10px]">{table.corner.row}</span>{arrow('from', -1, '▲')}{arrow('from', 1, '▼')}</span>
        <span className="inline-flex items-center gap-[3px]"><span className="text-[10px]">{table.corner.col}</span>{arrow('to', -1, '◀')}{arrow('to', 1, '▶')}</span>
        <span className="ml-auto flex flex-wrap items-center gap-1.5">
          {moved && !words.bad && <Button size="xs" className="h-[26px]" disabled={m.saving} onClick={() => m.act((now, s, t) => dropBlock(now, t, s))}>Move {words.count}</Button>}
          {!moved && table.noun === 'cable' && <Button size="xs" variant="outline" className="h-[26px]" onClick={() => onPickFor(block.groups)}>Pick cable…</Button>}
          {!moved && <Button size="xs" variant="outline" className="h-[26px] text-red-400" onClick={() => m.act((now, s, t) => unpatchBlock(now, t, s))}>Unpatch {block.groups.length}</Button>}
          <Button size="xs" variant="ghost" className="h-[26px]" onClick={leave}>Back</Button>
        </span>
        {(words.bad || session.note || along || words.also) && (
          <span className="flex basis-full flex-wrap items-center gap-x-[18px] gap-y-1 text-zinc-300">
            {words.bad ? (
              <span>
                <span className="text-amber-300">Cannot land here.</span> {words.bad}{' '}
                {fit !== undefined && <Button size="xs" variant="outline" className="h-[26px]" onClick={() => onGoTo(fit)}>Go to {reach(move.end, fit)}, which fits</Button>}
              </span>
            ) : null}
            {along}
            {session.note && <span className="text-amber-300">{session.note}</span>}
            {words.also && <span><span className="text-amber-300">Also:</span> {words.also}. It asks first.</span>}
          </span>
        )}
      </>,
    )
  }

  const saved = (
    <>
      {m.fresh.length > 0 && <Button size="xs" variant="outline" className="h-[26px]" onClick={() => onPickFor(m.fresh)}>Pick cable…</Button>}
      {m.canPutBack && <Button size="xs" variant="outline" className="h-[26px]" onClick={m.putBack}>Put back</Button>}
    </>
  )

  if (session.half) {
    const text = halfText(patch, session.half, 'Click')
    return frame(
      <>
        <span>{text.lead} <b className="font-medium text-zinc-100">{text.stereo}</b>{text.rest}</span>
        {session.note && <span className="text-amber-300">{session.note}</span>}
        <span className="ml-auto flex items-center gap-1.5">
          {halfCarriesBoth(patch, session.half) && (
            <Button size="xs" variant="outline" className="h-[26px]" onClick={() => m.act((now, s, t) => bothOnLine(now, t, s))}>
              Carry L+R on {patch.model.lines.get(session.half.left)?.name}
            </Button>
          )}
          <Button size="xs" variant="outline" className="h-[26px]" onClick={() => m.act((now, s, t) => leaveHalf(now, t, s))}>Leave R not landed</Button>
          <Button size="xs" variant="ghost" className="h-[26px]" onClick={leave}>{table.noun === 'route' ? 'Cancel' : 'Cancel the Y'}</Button>
        </span>
      </>,
    )
  }

  const read = hover && readSquare(patch, hover.from, hover.to)
  return frame(
    <>
      {boxText ? (
        <b className="font-medium text-zinc-100">{boxText}</b>
      ) : session.note ? (
        <span className="text-amber-300">{session.note}</span>
      ) : session.message ? (
        <span className="text-zinc-300">{session.message}</span>
      ) : read && hover ? (
        <>
          <b className="font-medium text-zinc-100">{read.from.name} → {read.to.name}</b>
          <span>{squareText(patch, table, hover.from, hover.to, itemLabel)}</span>
        </>
      ) : (
        <span>{m.readOnly ? 'Point at a square to read it.' : `Click a square to patch it. Drag a box over ${table.noun}s to move them, or over empty squares to patch a run.`}</span>
      )}
      {/* Beside the words and not in place of them, so that the pointer's way here does not take them off. */}
      <span className="ml-auto flex flex-wrap items-center gap-x-3 gap-y-1.5">
        {saved}
        <Legend graph={patch.model.graph} stereo={table.noun === 'cable'} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px]" />
      </span>
    </>,
  )
}
