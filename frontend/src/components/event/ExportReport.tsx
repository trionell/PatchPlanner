import { BOX_TINT } from '../../lib/deskPreview'

export interface ExportLine {
  word: string
  text: string
  items?: string[]
}

const WORD_INK: Record<string, string> = { 'Left out': 'text-red-300' }

/** What an export's file holds, as the server counted it while writing it (P6). */
export function ExportFigures({ figures }: { figures: { label: string; value: string }[] }) {
  return (
    <dl className="grid grid-cols-3 gap-x-3 gap-y-2">
      {figures.map((figure) => (
        <div key={figure.label}>
          <dt className="text-[11px] text-zinc-500">{figure.label}</dt>
          <dd className="font-mono text-xs tabular-nums text-zinc-100">{figure.value}</dd>
        </div>
      ))}
    </dl>
  )
}

/** Word-led lines, before an action (patterns.md §5). The box takes the tint of its worst line (A3). */
export function ExportLines({ lines }: { lines: ExportLine[] }) {
  return (
    <div className={`space-y-2 rounded-md border px-3 py-2.5 ${BOX_TINT[lines.some((line) => line.word === 'Left out') ? 'red' : 'amber']}`}>
      {lines.map((line, index) => (
        <div key={index}>
          <p className="text-zinc-300">
            <span className={`font-semibold ${WORD_INK[line.word] ?? 'text-amber-300'}`}>{line.word}</span> · {line.text}
          </p>
          {line.items && line.items.length > 0 && (
            <p className="text-xs text-zinc-400">
              {line.items.slice(0, 4).join(', ')}
              {line.items.length > 4 ? `, … ${line.items.length - 4} more` : ''}
            </p>
          )}
        </div>
      ))}
    </div>
  )
}
