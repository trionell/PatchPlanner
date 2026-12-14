import type { HTMLAttributes, ReactNode, TdHTMLAttributes, ThHTMLAttributes } from 'react'
import { cn } from '../../lib/utils'
import { MICRO_LABEL } from './Label'

/**
 * The audio sheets' own table (Slice 25 US3).
 *
 * Deliberately *not* a change to `ui/Table`: six other tabs rendered that one and
 * FR-039 required them unchanged. This is the mockup's density — headings as mono
 * micro-labels on a darker ground, one-line rows, striping you have to look for —
 * which would be wrong on an equipment list and is right on a patch sheet a planner
 * reads two hundred rows of.
 *
 * Those six converted over Waves 3–5, ROADMAP D4 took the last one anywhere, and
 * `ui/Table` was deleted with it. **This is now the application's only table**, at
 * either tier: a navigation-tier one is this component with the navigation tier's
 * padding, which `SheetHeadCell` was already being imported for (tokens.md §3).
 * There is no second component to pick wrong any more.
 *
 * Sizes are the mockup's ratios at this app's 14px base, not its 11px pixel values
 * (see specs/025-patch-visual-language/research.md R11).
 */

export function SheetTable({ className, ...props }: HTMLAttributes<HTMLTableElement>) {
  return <table className={cn('w-full border-collapse', className)} {...props} />
}

export function SheetHead({ className, ...props }: HTMLAttributes<HTMLTableSectionElement>) {
  return <thead className={cn('bg-zinc-950/60', className)} {...props} />
}

export function SheetHeadCell({ className, ...props }: ThHTMLAttributes<HTMLTableCellElement>) {
  return (
    <th
      className={cn(
        MICRO_LABEL,
        'whitespace-nowrap border-b border-zinc-800 px-2 py-1.5 text-left font-medium',
        className,
      )}
      {...props}
    />
  )
}

export function SheetBody({ className, ...props }: HTMLAttributes<HTMLTableSectionElement>) {
  return <tbody className={cn(className)} {...props} />
}

interface SheetRowProps extends HTMLAttributes<HTMLTableRowElement> {
  /** Alternate rows carry a barely-there tint — an aid, never a pattern. */
  striped?: boolean
  /** This row's editor is open, so the two read as one block. */
  open?: boolean
  /** This row is being dragged. */
  lifted?: boolean
}

export function SheetRow({ className, striped, open, lifted, ...props }: SheetRowProps) {
  return (
    <tr
      className={cn(
        'border-b border-zinc-800/60',
        striped && !open && 'bg-white/[0.014]',
        open ? 'border-b-0 bg-amber-500/[0.04] hover:bg-amber-500/[0.04]' : lifted ? 'bg-amber-500/10' : 'group/row hover:bg-zinc-800/40',
        className,
      )}
      {...props}
    />
  )
}

export function SheetCell({ className, ...props }: TdHTMLAttributes<HTMLTableCellElement>) {
  return <td className={cn('px-2 py-1 align-middle text-xs text-zinc-200', className)} {...props} />
}

/** A numeric cell. Tabular figures are what make a column of numbers a column. */
export function NumCell({ className, ...props }: TdHTMLAttributes<HTMLTableCellElement>) {
  return <SheetCell className={cn('font-mono tabular-nums text-zinc-400', className)} {...props} />
}

/**
 * The row's tape colour, as a bar immediately before its name — which is where a
 * technician looks, because it is where the tape is on the actual channel strip.
 * It used to be an inset shadow on the number cell, which reads as a table
 * decoration rather than as a property of the channel.
 */
export function TapeBar({ color }: { color?: string }) {
  return (
    <span
      aria-hidden
      className="mr-1.5 inline-block h-3.5 w-[3px] shrink-0 rounded-sm align-middle"
      style={{ backgroundColor: color ?? '#3f3f46' }}
    />
  )
}

/**
 * A bus membership. Smaller than the app's `Badge`, which is sized for a card
 * header — at two or three per row on two hundred rows, a full-size badge is what
 * makes a sheet look like a form.
 */
export function Pill({ className, ...props }: HTMLAttributes<HTMLSpanElement>) {
  return (
    <span
      className={cn('inline-flex items-center rounded-full px-1.5 py-px text-[10px] font-medium', className)}
      {...props}
    />
  )
}

/** 48 V is a red bar, never a dot — every circle on the patch surfaces is a port. */
export function PhantomBar() {
  return (
    <span
      title="48 V phantom power on"
      aria-label="48 V on"
      className="inline-block h-[3px] w-2 rounded-sm bg-red-500 align-middle shadow-[0_0_5px_rgba(239,68,68,0.65)]"
    />
  )
}

/**
 * What a row is dragged by, inside the number cell so the sheet gains no column. Shown at
 * rest because a touch screen has no hover. `hidden` keeps its width, so opening a row or
 * typing a search does not shift the numbers.
 */
export function RowGrip({ hidden, lifted, className, ...props }: HTMLAttributes<HTMLSpanElement> & { hidden?: boolean; lifted?: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        '-my-1 mr-1 inline-grid h-[25px] w-4 touch-none select-none place-items-center align-middle',
        hidden ? 'invisible' : 'cursor-grab',
        lifted ? 'text-amber-300' : 'text-zinc-600 group-hover/row:text-zinc-300',
        className,
      )}
      {...props}
    >
      <svg width="8" height="12" viewBox="0 0 8 12" fill="currentColor" className="pointer-events-none">
        {[2, 6, 10].flatMap((y) => [2, 6].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1" />))}
      </svg>
    </span>
  )
}

/** Where a dragged row will land, laid over the row rule so that nothing moves. */
export function DropLine({ y, labelX, children }: { y: number; labelX: number; children: ReactNode }) {
  return (
    <div className="pointer-events-none absolute inset-x-0 z-10 -mt-px h-0.5 bg-amber-500" style={{ top: y }}>
      <span
        className="absolute -top-2.5 inline-flex h-[22px] items-center gap-1.5 whitespace-nowrap rounded-md border border-amber-500 bg-zinc-900 px-2 text-[11px] text-zinc-100"
        style={{ left: labelX }}
      >
        {children}
      </span>
    </div>
  )
}

/** A run of free numbers, on the rule between its neighbours. Only while a row is held. */
export function GapMarker({ y, target, children }: { y: number; target: boolean; children: ReactNode }) {
  return (
    <span
      className={cn(
        'pointer-events-none absolute right-3 z-20 inline-flex h-4 -translate-y-1/2 items-center rounded-full border bg-zinc-900 px-1.5 font-mono text-[10px] tabular-nums',
        target ? 'border-amber-500 text-amber-300' : 'border-zinc-700 text-zinc-400',
      )}
      style={{ top: y }}
    >
      {children}
    </span>
  )
}
