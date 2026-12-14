import { useState, type KeyboardEvent } from 'react'

interface RowEditorOptions<Row, Draft> {
  rows: Row[]
  idOf: (row: Row) => number
  /** The draft a row opens with. */
  draftOf: (row: Row) => Draft
  /** Writes a draft back. Called on save, and when another row is opened. */
  persist: (row: Row, draft: Draft) => void
  /**
   * False holds the save: the editor stays open, `held` is true, and the sheet asks its
   * question (Slice 50). Every way of saving passes through here, including opening
   * another row, so none of them can skip the question.
   */
  canSave?: (row: Row, draft: Draft) => boolean
  /**
   * The draft as it reads once `base`, the row it was typed on, has become `live`. For a
   * field other rows' saves can change: untouched, it follows the list.
   */
  rebase?: (draft: Draft, base: Row, live: Row) => Draft
}

interface Entry<Row, Draft> {
  id: number
  base: Row
  draft: Draft
  /** A save waiting for an answer, and the row that opens once it has one. */
  waiting?: { nextId: number | null }
  /** Put aside by `reopen`. Only these outlive the row on top of them. */
  parked?: boolean
}

/**
 * The sheet's in-place row editor, shared by both audio tabs (Slice 23
 * FR-013/FR-014): at most one row open at a time, opening another saves and
 * closes the first, `Esc` discards, `⌘↵`/`Ctrl↵` saves and moves to the next
 * row.
 *
 * "Opening another saves the first" is the rule that makes the sheet usable as
 * a list — you work down it without ever pressing Save — so it lives here
 * rather than in either sheet, where the two would drift.
 */
export function useRowEditor<Row, Draft>({ rows, idOf, draftOf, persist, canSave, rebase }: RowEditorOptions<Row, Draft>) {
  /* Nearly always one entry. A second sits under it when a refused save came back while
     another row was open: that row's draft waits here and returns when the top one closes. */
  const [entries, setEntries] = useState<Entry<Row, Draft>[]>([])

  // Derived, not an effect: a row deleted while its editor is open takes the
  // editor with it on the very next render, with no intermediate frame showing
  // an editor for a row that no longer exists.
  const open = entries.findLast((entry) => rows.some((row) => idOf(row) === entry.id))
  const openRowItem = open && rows.find((row) => idOf(row) === open.id)
  const openId = open?.id ?? null
  const draft = open && openRowItem ? (rebase ? rebase(open.draft, open.base, openRowItem) : open.draft) : null
  /* Derived too: a list read back can settle the question, and then nothing is being asked. */
  const held = openRowItem != null && draft != null && open?.waiting != null && canSave != null && !canSave(openRowItem, draft)

  const patchOpen = (patch: Partial<Entry<Row, Draft>>) => setEntries((list) => list.map((entry) => (entry.id === openId ? { ...entry, ...patch } : entry)))
  const setDraft = (next: Draft | ((draft: Draft) => Draft)) =>
    setEntries((list) =>
      list.map((entry) => {
        if (entry.id !== openId || !openRowItem) return entry
        const from = rebase ? rebase(entry.draft, entry.base, openRowItem) : entry.draft
        return { ...entry, base: openRowItem, draft: typeof next === 'function' ? (next as (draft: Draft) => Draft)(from) : next }
      }),
    )

  const show = (row: Row | undefined) =>
    setEntries((list) => {
      const rest = list.filter((entry) => entry.parked && entry.id !== openId)
      if (!row) return rest
      const id = idOf(row)
      return [...rest.filter((entry) => entry.id !== id), rest.find((entry) => entry.id === id) ?? { id, base: row, draft: draftOf(row) }]
    })

  /** Saves the open row, then opens `next`, unless the save has to ask first. */
  const saveThen = (next: Row | undefined) => {
    if (openRowItem && draft != null) {
      if (canSave && !canSave(openRowItem, draft)) {
        patchOpen({ waiting: { nextId: next ? idOf(next) : null } })
        return
      }
      persist(openRowItem, draft)
    }
    show(next)
  }

  const openRow = (row: Row) => {
    if (idOf(row) !== openId) saveThen(row)
  }
  const close = () => show(undefined)
  const save = () => saveThen(undefined)

  /** The question is answered: save, and go where the save was going. */
  const proceed = () => {
    if (!openRowItem || draft == null) return
    persist(openRowItem, draft)
    show(rows.find((row) => idOf(row) === open?.waiting?.nextId))
  }
  /** Back to the fields, with everything typed intact. */
  const release = () => patchOpen({ waiting: undefined })

  /**
   * Opens a row on a draft of the sheet's making: a refused save, or a drop that has to ask.
   * Called long after the save that was refused, so it reads nothing from this render.
   */
  const reopen = (row: Row, withDraft: Draft, hold = false) =>
    setEntries((list) => [
      ...list.filter((entry) => entry.id !== idOf(row)).map((entry) => ({ ...entry, parked: true })),
      { id: idOf(row), base: row, draft: withDraft, waiting: hold ? { nextId: null } : undefined },
    ])

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      if (held) release()
      else close()
      return
    }
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault()
      const index = rows.findIndex((row) => idOf(row) === openId)
      if (!held) saveThen(index >= 0 ? rows[index + 1] : undefined)
    }
  }

  return { openId, draft, setDraft, openRow, save, close, onKeyDown, held, proceed, release, reopen }
}
