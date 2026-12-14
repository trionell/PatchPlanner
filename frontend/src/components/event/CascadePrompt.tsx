import type { MoveQuestion } from '../../lib/cascade'
import { cn } from '../../lib/utils'
import { Button } from '../ui/Button'

/**
 * A taken channel or output number, asked in place (Slice 50, patterns.md §2). The second
 * instance of what `AddressPrompt` is for Lighting, and amber for the same reason: a
 * question, not a verdict. There is no *place anyway*, because two rows cannot share a
 * strip, and *Step over* is never worded as *Make room*, because it breaks the order.
 *
 * `roomy` is the phone's form: stacked, 14 px, 44 px answers. The Flow rail takes `stacked`
 * alone, at the rail's own density.
 */
export function CascadePrompt({
  question,
  onAccept,
  onBack,
  pending = false,
  roomy = false,
  stacked = roomy,
}: {
  question: MoveQuestion
  onAccept: () => void
  onBack: () => void
  pending?: boolean
  roomy?: boolean
  stacked?: boolean
}) {
  const count = question.list.length
  const mono = cn('font-mono tabular-nums', roomy ? 'text-xs' : 'text-[11px]')
  const move = (from: string, to: string) => (
    <>
      {from} <span className="text-zinc-600">→</span> <span className="text-amber-300">{to}</span>
    </>
  )
  return (
    <div
      role="group"
      aria-label={question.over ? 'Step over' : 'Make room'}
      className={cn(
        'flex w-full gap-x-3 gap-y-2 rounded-md border border-amber-500/40 bg-amber-500/[0.06] px-2.5 py-2 text-zinc-300',
        roomy ? 'text-sm' : 'text-xs',
        stacked ? 'flex-col' : 'flex-wrap items-start',
      )}
    >
      <div className={cn('flex min-w-0 flex-col gap-1', !stacked && 'flex-[1_1_300px]')}>
        <p>
          <b className="font-semibold text-amber-100">{question.taken}</b> {question.text}
        </p>
        {count <= 3 ? (
          <p className={cn('flex flex-wrap gap-x-3.5 gap-y-0.5', mono)}>
            {question.list.map((row) => (
              <span key={row.id}>
                <span className="font-sans text-zinc-400">{row.name}</span> {move(row.from, row.to)}
              </span>
            ))}
          </p>
        ) : (
          <>
            <p className={cn('flex flex-wrap gap-x-3.5 gap-y-0.5', mono)}>
              {question.runs.map((run) => (
                <span key={run.from}>{move(run.from, run.to)}</span>
              ))}
            </p>
            <details>
              <summary className={cn('w-max cursor-pointer text-zinc-400', roomy && 'flex min-h-11 items-center before:mr-1.5 before:content-["▸"]')}>Show all {count}</summary>
              <ul className="mt-1 grid max-h-[200px] grid-cols-[repeat(auto-fill,minmax(210px,1fr))] gap-x-5 overflow-y-auto">
                {question.list.map((row) => (
                  <li key={row.id} className="flex items-center gap-1.5 border-b border-zinc-800/60 py-0.5">
                    <span className="min-w-0 flex-1 truncate">{row.name}</span>
                    <span className={mono}>{move(row.from, row.to)}</span>
                  </li>
                ))}
              </ul>
            </details>
          </>
        )}
      </div>
      <div className={cn('flex gap-1.5', !stacked && 'ml-auto')}>
        <Button size={roomy ? 'md' : 'xs'} variant="outline" className={roomy ? 'h-11 flex-1' : undefined} disabled={pending} autoFocus={!roomy} onClick={onAccept}>
          {question.over ? 'Step over' : 'Make room'} · moves {count}
        </Button>
        <Button size={roomy ? 'md' : 'xs'} variant="ghost" className={roomy ? 'h-11' : undefined} disabled={pending} onClick={onBack}>
          Back
        </Button>
      </div>
    </div>
  )
}
