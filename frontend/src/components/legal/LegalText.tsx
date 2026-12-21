import { Link } from 'react-router'
import type { Block, Inline } from '../../lib/legalMarkdown'
import { cn } from '../../lib/utils'
import { MICRO_LABEL } from '../ui/Label'

/**
 * A link in running text: the ink it sits in raised to zinc-100 and underlined,
 * never amber (tokens.md §2). Amber is focus and action (P4), and in a legal text
 * it would read as emphasis.
 */
export const TEXT_LINK =
  'text-zinc-100 underline decoration-zinc-600 underline-offset-[3px] transition-colors hover:decoration-zinc-300'

export function InlineText({ parts }: { parts: Inline[] }) {
  return (
    <>
      {parts.map((part, i) => {
        if (part.kind === 'strong')
          return (
            <strong key={i} className="font-semibold text-zinc-100">
              {part.text}
            </strong>
          )
        if (part.kind === 'em') return <em key={i}>{part.text}</em>
        if (part.kind === 'link')
          return part.href.startsWith('/') ? (
            <Link key={i} to={part.href} className={TEXT_LINK}>
              {part.text}
            </Link>
          ) : (
            <a key={i} href={part.href} className={TEXT_LINK}>
              {part.text}
            </a>
          )
        return <span key={i}>{part.text}</span>
      })}
    </>
  )
}

/**
 * The reading page's text (patterns.md, the reading page): 14 px on a 24 px line.
 * Tables keep their columns on the desk; on a phone each row stacks, its first cell
 * as the title and each other cell under its column's micro-label, because three
 * columns do not fit 343 px.
 */
export function LegalText({ blocks, stacked }: { blocks: Block[]; stacked: boolean }) {
  return (
    <>
      {blocks.map((block, i) => {
        switch (block.kind) {
          case 'h2':
            return (
              <h2 key={i} id={block.id} className="mb-2 mt-8 scroll-mt-6 text-base font-semibold text-zinc-100">
                <InlineText parts={block.text} />
              </h2>
            )
          case 'h3':
            return (
              <h3 key={i} className="mb-2 mt-6 text-sm font-semibold text-zinc-100">
                <InlineText parts={block.text} />
              </h3>
            )
          case 'p':
            return (
              <p key={i} className="mb-3">
                <InlineText parts={block.text} />
              </p>
            )
          case 'ul':
            return (
              <ul key={i} className="mb-3 list-disc pl-5">
                {block.items.map((item, j) => (
                  <li key={j} className="mb-1.5">
                    <InlineText parts={item} />
                  </li>
                ))}
              </ul>
            )
          case 'table':
            return stacked ? (
              <div key={i} className="mb-4 mt-1 border-t border-zinc-800">
                {block.rows.map((row, j) => (
                  <div key={j} className="flex flex-col gap-2 border-b border-zinc-800/60 py-3 leading-5">
                    <div className="font-medium text-zinc-100">
                      <InlineText parts={row[0] ?? []} />
                    </div>
                    {row.slice(1).map((cell, k) => (
                      <div key={k}>
                        <div className={MICRO_LABEL}>{block.headPlain[k + 1]}</div>
                        <InlineText parts={cell} />
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            ) : (
              <div key={i} className="mb-4 mt-1 overflow-x-auto">
                <table className="w-full border-collapse text-sm leading-5">
                  <thead>
                    <tr>
                      {block.head.map((cell, k) => (
                        <th
                          key={k}
                          className={cn(MICRO_LABEL, 'whitespace-nowrap border-b border-zinc-800 bg-zinc-950/60 px-3 py-2 text-left font-medium')}
                        >
                          <InlineText parts={cell} />
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {block.rows.map((row, j) => (
                      <tr key={j}>
                        {row.map((cell, k) => (
                          <td
                            key={k}
                            className={cn(
                              'border-b border-zinc-800/60 p-3 align-top',
                              k === 0 ? 'min-w-[150px] text-zinc-100' : 'text-zinc-300',
                            )}
                          >
                            <InlineText parts={cell} />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
        }
        return null
      })}
    </>
  )
}
