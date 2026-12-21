import type { ReactNode } from 'react'
import type { Matrix } from '../../../hooks/useMatrix'
import { hiddenLines, patchedCount, type Axis } from '../../../lib/matrixAxis'
import { headOf, isMoved, missedAlong, nextFit, plural, refusal, type Plan } from '../../../lib/matrix'
import type { Line, LineDir } from '../../../lib/matrixModel'
import { accept, back, blockWords, directionWord, dropBlock, bothOnLine, halfCarriesBoth, halfText, leaveHalf, patchRun, pressSquare, unpatchBlock, type BoxHit } from '../../../lib/matrixSession'
import { readSquare, squareText } from '../../../lib/matrixSquares'
import { cn } from '../../../lib/utils'
import { Button } from '../../ui/Button'
import { MatrixQuestion } from './MatrixQuestion'

export interface Aim {
  from: string
  to: string
}

/** A 44 px button of the bar. `go` is the one that changes the patch. */
function BarButton({ kind = 'plain', className, ...props }: { kind?: 'plain' | 'go' | 'red' } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return <Button type="button" variant={kind === 'go' ? 'default' : 'outline'} className={cn('h-11 min-w-[72px] flex-none px-2.5 text-sm font-medium', kind === 'red' && 'text-red-400', className)} {...props} />
}

function Say({ lead, more, children }: { lead?: ReactNode; more?: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex min-h-12 items-center gap-2 [[data-sideways]_&]:flex-wrap [[data-sideways]_&]:content-start">
      <div className="min-w-0 flex-1 [[data-sideways]_&]:basis-full">
        {lead && <div className="text-zinc-200">{lead}</div>}
        {more && <div className="text-xs text-zinc-400">{more}</div>}
      </div>
      {children}
    </div>
  )
}
const Acts = ({ children }: { children: ReactNode }) => <div className="flex gap-2 pb-1 pt-0.5 [&>*]:flex-auto [[data-sideways]_&]:flex-wrap">{children}</div>
const Warn = ({ children }: { children: ReactNode }) => <span className="text-amber-300">{children}</span>

/**
 * What the phone says and asks, above the zoom. Everything that changes the patch is
 * a button here and nowhere in the grid (patterns.md §7i).
 */
export function HandBar({ m, plan, aim, box, selecting, named, info, cols, rows, searching, itemLabel, onStopSelecting, onGoTo, onPickFor, onShowHidden }: {
  m: Matrix
  plan: Plan | null
  /** The aimed square, when it is drawn. */
  aim: Aim | null
  box: BoxHit | null
  selecting: boolean
  /** The box whose name was tapped last. */
  named: { key: string; dir: LineDir } | null
  info: string
  cols: Axis
  rows: Axis
  searching: boolean
  itemLabel: (id: number) => string
  onStopSelecting: () => void
  onGoTo: (by: number) => void
  onPickFor: (groups: string[]) => void
  onShowHidden: (key: string, dir: LineDir) => void
}) {
  const { session, patch, table } = m
  const { move } = session
  const note = session.note && <Warn>{session.note}</Warn>

  if (session.ask) {
    return <MatrixQuestion question={session.ask} itemLabel={itemLabel} note={session.note} pending={m.saving} roomy onAccept={() => m.act((_, now) => accept(now))} onBack={() => m.setSession(back(session))} />
  }

  if (selecting) {
    const cancel = <BarButton onClick={onStopSelecting}>Cancel</BarButton>
    if (!box) return <Say lead="Tap one corner, then the opposite one" more={note || 'A finger still scrolls, two still zoom.'}>{cancel}</Say>
    if (session.block && plan) {
      const words = blockWords(patch, session, plan)
      const { block } = session
      const moved = isMoved(move)
      const fit = words.bad ? nextFit(patch, new Set(block.groups), move, session.along) : undefined
      const count = block.groups.length
      return (
        <>
          <Say
            lead={<><b className="font-medium text-zinc-100">{words.after ? `${words.before} → ${words.after}` : words.before}</b>{words.after ? ', ' : ' '}{words.stays}</>}
            more={words.bad ? <><Warn>Cannot land here.</Warn> {words.bad}</> : note || (words.also ? <><Warn>Also:</Warn> {words.also}. It asks first.</> : moved ? undefined : `${plural(count, table.noun)} selected. The arrows move ${count === 1 ? 'it' : 'them'}.`)}
          />
          {moved && words.behind > 0 && (
            <label className="flex min-h-11 items-center gap-2.5 text-zinc-300">
              <input type="checkbox" className="h-[22px] w-[22px] flex-none accent-amber-500" checked={session.along} onChange={(event) => m.setSession({ ...session, along: event.target.checked, note: '' })} />
              <span>Take the {plural(words.behind, words.behindNoun)} on the other side along.{!session.along && !words.bad && missedAlong(patch, plan, move)}</span>
            </label>
          )}
          <Acts>
            {cancel}
            {moved && !words.bad && <BarButton kind="go" disabled={m.saving} onClick={() => m.act((now, s, t) => dropBlock(now, t, s))}>Move {words.count}</BarButton>}
            {moved && fit !== undefined && <BarButton onClick={() => onGoTo(fit)}>Go to {Math.abs(fit)} {directionWord(move.end, fit)}</BarButton>}
            {!moved && table.noun === 'cable' && <BarButton onClick={() => onPickFor(block.groups)}>Pick cable…</BarButton>}
            {!moved && <BarButton kind="red" disabled={m.saving} onClick={() => m.act((now, s, t) => unpatchBlock(now, t, s))}>Unpatch {count}</BarButton>}
          </Acts>
        </>
      )
    }
    const { run } = box
    return (
      <>
        <Say lead={box.block ? 'Nothing selected' : box.text} more={note} />
        <Acts>
          {cancel}
          {run.length > 0 && <BarButton kind="go" disabled={m.saving} onClick={() => m.act((now, s, t) => patchRun(now, t, s, run))}>Patch {run.length}</BarButton>}
        </Acts>
      </>
    )
  }

  if (session.half) {
    const { half } = session
    const text = halfText(patch, half, 'Aim at')
    const ready = aim && !(aim.from === half.from && aim.to === half.to) && !refusal(patch, patch.model.lines.get(aim.from) as Line, patch.model.lines.get(aim.to) as Line)
    return (
      <>
        <Say lead={<>{text.lead} <b className="font-medium text-zinc-100">{text.stereo}</b>{text.rest}</>} more={note} />
        <Acts>
          <BarButton onClick={() => m.setSession(back(session))}>Cancel</BarButton>
          {halfCarriesBoth(patch, half) && (
            <BarButton disabled={m.saving} onClick={() => m.act((now, s, t) => bothOnLine(now, t, s))}>
              Carry L+R on {patch.model.lines.get(half.left)?.name}
            </BarButton>
          )}
          <BarButton disabled={m.saving} onClick={() => m.act((now, s, t) => leaveHalf(now, t, s))}>Leave R not landed</BarButton>
          {ready && <BarButton kind="go" disabled={m.saving} onClick={() => m.act((now, s, t) => pressSquare(now, t, s, aim.from, aim.to))}>Patch R</BarButton>}
        </Acts>
      </>
    )
  }

  if (session.message || info) {
    return (
      <div className="flex min-h-12 items-center gap-2 [[data-sideways]_&]:flex-wrap">
        {!info && m.canPutBack && <BarButton onClick={m.putBack}>Put back</BarButton>}
        <div className="min-w-0 flex-1 text-xs text-zinc-300 [[data-sideways]_&]:-order-1 [[data-sideways]_&]:basis-full">{info || session.message}</div>
        {!info && m.fresh.length > 0 && <BarButton onClick={() => onPickFor(m.fresh)}>Pick cable…</BarButton>}
      </div>
    )
  }

  const group = named && (named.dir === 'out' ? rows : cols).groups.find((candidate) => candidate.box.key === named.key)
  if (group && named) {
    const hidden = hiddenLines(patch, group.box, named.dir).length
    const state = searching ? 'Clear the search to fold it' : group.folded ? 'Folded' : 'Open'
    return (
      <Say lead={<b className="font-medium text-zinc-100">{group.box.name}</b>} more={note || `${state} · ${patchedCount(patch, group.box, named.dir)} of ${group.total} patched`}>
        {hidden > 0 && !searching && <BarButton onClick={() => onShowHidden(named.key, named.dir)}>{m.shown.has(named.key) && !group.folded ? 'Hide again' : `Show ${hidden} hidden`}</BarButton>}
      </Say>
    )
  }

  const read = aim && readSquare(patch, aim.from, aim.to)
  if (aim && read) {
    const head = headOf(patch, read.from)
    const feeds = table.noun === 'route' && read.alsoFeeds.length > 0 && `${read.point ? 'also' : 'already'} feeds ${read.alsoFeeds.length > 2 ? `${read.alsoFeeds.length} others` : read.alsoFeeds.join(', ')}`
    /* A route never has an item, and here there is no room to say so every time. */
    const state = read.point && table.noun === 'route' ? '' : squareText(patch, table, aim.from, aim.to, itemLabel)
    const said = read.closed ? [read.closed] : [head.derived && head.text, state, feeds].filter(Boolean)
    return (
      <Say lead={<b className="font-medium text-zinc-100">{read.from.name} → {read.to.name}</b>} more={note || <>{said.join(' · ')}{read.halfLanded && <> · <Warn>R not landed</Warn></>}</>}>
        {!m.readOnly && !read.closed && (
          <BarButton kind={read.point ? 'red' : 'go'} className="min-w-[88px]" disabled={m.saving} onClick={() => m.act((now, s, t) => pressSquare(now, t, s, aim.from, aim.to))}>
            {read.point ? 'Unpatch' : 'Patch'}
          </BarButton>
        )}
      </Say>
    )
  }
  return <Say lead={m.readOnly ? 'Tap a square to read it' : 'Tap a square to aim at it'} more={note || 'Tap a box name ▾ to fold or open it.'} />
}

const NUDGES = [
  ['to', -1, '◀', 'left'],
  ['from', -1, '▲', 'up'],
  ['from', 1, '▼', 'down'],
  ['to', 1, '▶', 'right'],
] as const

/** Zoom on the left, one step at a time on the right. */
export function HandTools({ cell, fit, nudges, onZoom, onSeeAll, onNudge, working }: { cell: number; fit: boolean; nudges?: 'Aim' | 'Move'; onZoom: (direction: 1 | -1) => void; onSeeAll: () => void; onNudge: (end: 'from' | 'to', by: 1 | -1) => void; working: number }) {
  const tool = 'flex h-11 w-11 items-center justify-center text-lg text-zinc-200'
  return (
    <div className="flex flex-wrap justify-between gap-1 border-t border-zinc-800 pt-[3px]">
      <div className="flex [[data-sideways]_&]:w-[180px] [[data-sideways]_&]:justify-between">
        <button type="button" className={tool} aria-label="Zoom out" onClick={() => onZoom(-1)}>−</button>
        <button type="button" className="flex h-11 w-[60px] flex-col items-center justify-center gap-px" onClick={onSeeAll}>
          <b className="font-mono text-xs font-normal leading-tight text-zinc-100">{fit ? 'Fit' : `${Math.round((cell / working) * 100)}%`}</b>
          <span className="text-xs leading-tight text-amber-400">{fit ? 'Go back' : 'See all'}</span>
        </button>
        <button type="button" className={tool} aria-label="Zoom in" onClick={() => onZoom(1)}>+</button>
      </div>
      {nudges && (
        <div className="-m-px flex divide-x divide-zinc-800 rounded-md border border-zinc-700 [[data-sideways]_&]:w-[180px] [[data-sideways]_&]:justify-between">
          {NUDGES.map(([end, by, glyph, word]) => (
            <button key={word} type="button" className={cn(tool, 'text-[13px]')} aria-label={`${nudges} ${word} one`} onClick={() => onNudge(end, by)}>
              {glyph}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
