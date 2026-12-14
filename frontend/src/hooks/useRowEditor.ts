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
export function useRowEditor<Row, Draft>({ rows, idOf, draftOf, persist, canSave }: RowEditorOptions<Row, Draft>) {
  const [requestedId, setRequestedId] = useState<number | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  /** A save waiting for an answer, and the row that opens once it has one. */
  const [waiting, setWaiting] = useState<{ nextId: number | null } | null>(null)

  // Derived, not an effect: a row deleted while its editor is open takes the
  // editor with it on the very next render, with no intermediate frame showing
  // an editor for a row that no longer exists.
  const openRowItem = requestedId != null ? rows.find((row) => idOf(row) === requestedId) : undefined
  const openId = openRowItem ? requestedId : null
  const held = openId != null && waiting != null

  const show = (row: Row | undefined) => {
    setWaiting(null)
    setRequestedId(row ? idOf(row) : null)
    setDraft(row ? draftOf(row) : null)
  }

  /** Saves the open row, then opens `next`, unless the save has to ask first. */
  const saveThen = (next: Row | undefined) => {
    if (openRowItem && draft != null) {
      if (canSave && !canSave(openRowItem, draft)) {
        setWaiting({ nextId: next ? idOf(next) : null })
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

  /**
   * The question is answered: save, and go where the save was going. `adjust` is the next
   * row as this save leaves it, because the list has not been read back yet.
   */
  const proceed = (adjust: (row: Row) => Row = (row) => row) => {
    if (!openRowItem || draft == null) return
    persist(openRowItem, draft)
    const next = rows.find((row) => idOf(row) === waiting?.nextId)
    show(next && adjust(next))
  }
  /** Back to the fields, with everything typed intact. */
  const release = () => setWaiting(null)

  /** Opens a row on a draft of the sheet's making: a refused save, or a drop that has to ask. */
  const reopen = (row: Row, withDraft: Draft, hold = false) => {
    setRequestedId(idOf(row))
    setDraft(withDraft)
    setWaiting(hold ? { nextId: null } : null)
  }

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
