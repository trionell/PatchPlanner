import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { applyCableBatch } from '../api/audioPatch'
import { ApiError } from '../api/client'
import { cableChanges, countCables, isBillable, isMoved, newGroups, pickItem, plural, readPatch, samePatch, tableOf, writePatch, type CableBatch, type Patch } from '../lib/matrix'
import type { MatrixModel, MatrixTable, PatchCable, TableId } from '../lib/matrixModel'
import { IDLE_SESSION, STALE, boxesOf, reconcile, says, type Session, type Step } from '../lib/matrixSession'
import type { AudioPatchResponse } from '../types'

export type Act = (patch: Patch, session: Session, table: MatrixTable) => Step

/**
 * Where a matrix's rows are saved (desk-routing-matrix D1): the audio tabs send
 * cables, Desk Routing sends routes written as cable rows.
 */
export interface MatrixSaver {
  apply: (batch: CableBatch) => Promise<PatchCable[]>
  /** Puts the saved rows in the cache before the refetch lands. */
  stored: (saved: PatchCable[]) => void
  /** Refetches what a save can change, even after a refusal. */
  refresh: () => void
}

/** The audio tabs' saver: the graph's cables. */
export function useCableSaver(eventId: number, graph: 'input' | 'output'): MatrixSaver {
  const queryClient = useQueryClient()
  return useMemo(
    () => ({
      apply: (batch) => applyCableBatch(eventId, graph, batch),
      stored: (saved) => queryClient.setQueryData<AudioPatchResponse>(['audio-patch', eventId], (old) => old && { ...old, [`${graph}_cables`]: saved }),
      refresh: () => {
        /* The stored marks change with a patch, since a patched jack is shown. */
        void queryClient.invalidateQueries({ queryKey: ['audio-patch', eventId] })
        void queryClient.invalidateQueries({ queryKey: ['rental-summary', eventId] })
      },
    }),
    [eventId, graph, queryClient],
  )
}

/**
 * The matrix's state and its one way to save (matrix-view D6). What an act means is
 * in lib/matrixSession; this holds the result, sends the batch and remembers what
 * Put back returns to.
 */
export function useMatrix({
  eventId,
  model,
  cables: stored,
  readOnly,
  hand,
  saver,
  tableId: heldTable,
  onTable,
}: {
  eventId: number
  model: MatrixModel
  cables: PatchCable[]
  readOnly: boolean
  hand: boolean
  saver: MatrixSaver
  /** A table the page picks; the matrix's own choice otherwise. */
  tableId?: TableId
  onTable?: (id: TableId) => void
}) {
  const queryClient = useQueryClient()
  /* A save answers with the cables before the query that holds them has re-rendered. */
  const [answer, setAnswer] = useState<{ over: PatchCable[]; cables: PatchCable[] } | null>(null)
  const cables = answer?.over === stored ? answer.cables : stored
  const patch = useMemo(() => readPatch(model, cables), [model, cables])

  const [ownTable, setOwnTable] = useState<TableId>(model.tables[0].id)
  const tableId = heldTable ?? ownTable
  const table = tableOf(model, tableId)
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set())
  const [shown, setShown] = useState<ReadonlySet<string>>(new Set())

  const [held, setHeld] = useState<{ session: Session; patch: Patch }>({ session: IDLE_SESSION, patch })
  const session = useMemo(() => reconcile(held.session, held.patch, patch), [held, patch])
  const setSession = useCallback((next: Session) => setHeld({ session: next, patch }), [patch])

  const [undo, setUndo] = useState<{ before: PatchCable[]; after: PatchCable[] } | null>(null)
  const [fresh, setFresh] = useState<string[]>([])
  const [saving, setSaving] = useState(false)
  const waiting = useRef<Act[]>([])

  const send = useCallback(
    async (batch: CableBatch, text: string, undoable: boolean) => {
      if (batch.remove.length + batch.set.length + batch.add.length === 0) {
        setSession(says(text))
        return
      }
      setSaving(true)
      try {
        const saved = await saver.apply(batch)
        const after = readPatch(model, saved)
        setAnswer({ over: stored, cables: saved })
        setHeld({ session: says(text), patch: after })
        setUndo(undoable ? { before: batch.seen, after: saved } : null)
        const made = new Set(undoable ? newGroups(batch.seen, saved) : [])
        setFresh([...new Set(after.points.filter((point) => made.has(point.group) && point.item === undefined && isBillable(after, point)).map((point) => point.group))])
        await queryClient.cancelQueries({ queryKey: ['audio-patch', eventId] })
        saver.stored(saved)
      } catch (error) {
        waiting.current = []
        const stale = error instanceof ApiError && (error.body as { stale?: boolean } | undefined)?.stale
        const note = stale ? STALE : error instanceof Error ? error.message : 'Nothing was saved.'
        setHeld((now) => ({ ...now, session: { ...now.session, ask: null, message: '', note } }))
      } finally {
        setSaving(false)
        /* Refetched after a refusal too: that is what shows the patch as it is now. */
        saver.refresh()
      }
    },
    [eventId, model, queryClient, saver, setSession, stored],
  )

  const run = useCallback(
    (act: Act) => {
      const step = act(patch, session, table)
      const refused = step.save && model.check?.(step.save.next, patch)
      if (refused) {
        setSession({ ...step.session, ask: null, message: '', note: refused })
        return
      }
      setSession(step.session)
      if (step.save) void send(cableChanges(cables, writePatch(step.save.next, patch, cables)), step.save.text, true)
    },
    [cables, model, patch, send, session, setSession, table],
  )

  /* Quick clicks wait for the save before them: each is worked out on the patch it lands on. */
  const act = useCallback(
    (next: Act) => {
      if (readOnly) return
      if (saving) waiting.current.push(next)
      else run(next)
    },
    [readOnly, run, saving],
  )
  useEffect(() => {
    if (saving) return
    const next = waiting.current.shift()
    if (next) run(next)
  }, [run, saving])

  const canPutBack = !readOnly && !saving && undo !== null && samePatch(undo.after, cables)
  const putBack = () => {
    if (undo && canPutBack) void send(cableChanges(cables, undo.before), 'Put back as it was.', false)
  }

  /** One item for all of these cables; the caller has shown what it costs. */
  const pick = (groups: string[], item: number | undefined, label: string) =>
    act((now, current) => {
      const { next } = pickItem(now, new Set(groups), item)
      const n = countCables(next.points.filter((point) => groups.includes(point.group) && isBillable(next, point)))
      return { session: current, save: { next, text: item === undefined ? `No item on ${plural(n, 'cable')}.` : `Picked ${label} for ${plural(n, 'cable')}.` } }
    })

  /* A held block draws its boxes' hidden jacks. In a hand only once it moves, so that the
     lines stay put under a corner being dragged. */
  const { block, move } = session
  const reaching = hand && !isMoved(move) ? null : block

  const toggle = (set: ReadonlySet<string>, key: string) => {
    const next = new Set(set)
    if (!next.delete(key)) next.add(key)
    return next
  }

  return {
    patch,
    table,
    tables: model.tables,
    /** The page picks the table, so the matrix has no tabs of its own. */
    tablesHeld: heldTable !== undefined,
    selectTable: (id: TableId) => {
      if (onTable) onTable(id)
      else setOwnTable(id)
      setSession(IDLE_SESSION)
    },
    session,
    setSession,
    act,
    saving,
    readOnly,
    folded,
    toggleFold: (key: string) => setFolded((now) => toggle(now, key)),
    /** Boxes whose hidden jacks are drawn: asked for, or held in a block. */
    opened: useMemo(() => new Set([...shown, ...boxesOf(patch, reaching)]), [patch, reaching, shown]),
    shown,
    toggleHidden: (key: string) => setShown((now) => toggle(now, key)),
    canPutBack,
    putBack,
    /** The cables the last save made that have no item yet. */
    fresh: canPutBack ? fresh : [],
    pick,
  }
}

export type Matrix = ReturnType<typeof useMatrix>
