import type { Question } from '../../../lib/matrixSession'
import { cn } from '../../../lib/utils'
import { Button } from '../../ui/Button'

const SHOWN = 3

/** One consequence: three of them, then a count that opens the rest. */
function Consequence({ word, tone, entries, roomy }: { word: string; tone: string; entries: string[]; roomy: boolean }) {
  if (entries.length === 0) return null
  return (
    <div className={cn('grid gap-2', roomy ? 'grid-cols-[78px_minmax(0,1fr)] [[data-sideways]_&]:grid-cols-1 [[data-sideways]_&]:gap-0' : 'grid-cols-[84px_minmax(0,1fr)]')}>
      <span className={cn('font-medium', tone)}>{word}</span>
      <div>
        {entries.slice(0, SHOWN).map((entry) => (
          <div key={entry}>{entry}</div>
        ))}
        {entries.length > SHOWN && (
          <details>
            <summary className={cn('cursor-pointer text-zinc-400', roomy && 'flex min-h-11 items-center')}>and {entries.length - SHOWN} more</summary>
            {entries.slice(SHOWN).map((entry) => (
              <div key={entry}>{entry}</div>
            ))}
          </details>
        )}
      </div>
    </div>
  )
}

/**
 * What a matrix action changes beyond the squares acted on, asked once (patterns.md
 * §5). The form is CascadePrompt's. `roomy` is the phone's: stacked, 44 px answers.
 */
export function MatrixQuestion({ question, itemLabel, onAccept, onBack, note, pending = false, roomy = false }: {
  question: Question
  itemLabel: (id: number) => string
  onAccept: () => void
  onBack: () => void
  note?: string
  pending?: boolean
  roomy?: boolean
}) {
  const { effects } = question
  return (
    <div
      role="group"
      aria-label="This also changes"
      className={cn(
        'flex w-full gap-x-3 gap-y-2 rounded-md border border-amber-500/40 bg-amber-500/[0.06] px-2.5 py-2 text-zinc-300',
        roomy ? 'min-h-0 flex-col text-[13px]' : 'flex-wrap items-start text-xs',
      )}
    >
      <div className={cn('flex min-w-0 flex-col gap-1', roomy ? 'max-h-[220px] min-h-0 overflow-auto overscroll-contain [[data-sideways]_&]:max-h-none' : 'max-h-40 flex-[1_1_320px] overflow-y-auto')}>
        {note && <p className="text-amber-300">{note}</p>}
        <strong className="font-semibold text-amber-100">This also changes</strong>
        <Consequence word="Removed" tone="text-red-400" entries={effects.removed} roomy={roomy} />
        <Consequence word="Moved" tone="text-amber-300" entries={effects.moved} roomy={roomy} />
        <Consequence word="Changed" tone="text-amber-300" entries={effects.changed} roomy={roomy} />
        <Consequence word="Rental order" tone="text-amber-300" entries={effects.items.map(({ id, count }) => `loses ${count} × ${itemLabel(id)}`)} roomy={roomy} />
      </div>
      <div className={cn('flex flex-none gap-1.5', roomy ? '[[data-sideways]_&]:flex-col' : 'ml-auto')}>
        <Button size={roomy ? 'md' : 'xs'} variant="outline" className={roomy ? 'h-11 flex-1 whitespace-nowrap [[data-sideways]_&]:flex-none' : undefined} disabled={pending} autoFocus={!roomy} onClick={onAccept}>
          {question.verb}
        </Button>
        <Button size={roomy ? 'md' : 'xs'} variant="ghost" className={roomy ? 'h-11 flex-1 border-zinc-700 [[data-sideways]_&]:flex-none' : undefined} disabled={pending} onClick={onBack}>
          Back
        </Button>
      </div>
    </div>
  )
}
