/**
 * The order of the Sources panel. A move names the source it goes before, `null` for last,
 * which is also what the server takes.
 */
export interface SourceMove {
  id: number
  beforeId: number | null
}

export function applyMove<T extends { id: number }>(sources: T[], move: SourceMove): T[] {
  const moved = sources.find((source) => source.id === move.id)
  const rest = sources.filter((source) => source.id !== move.id)
  const at = move.beforeId == null ? rest.length : rest.findIndex((source) => source.id === move.beforeId)
  if (!moved || at < 0) return sources
  return [...rest.slice(0, at), moved, ...rest.slice(at)]
}

/** The move that puts a source at a place counted from 1, or null when it is there already. */
export function moveToPlace(sources: { id: number }[], id: number, place: number): SourceMove | null {
  const target = Math.min(Math.max(place, 1), sources.length) - 1
  if (sources.findIndex((source) => source.id === id) === target) return null
  const rest = sources.filter((source) => source.id !== id)
  return { id, beforeId: rest[target]?.id ?? null }
}

/** The move that drops a source on the line above row `line`, or null on either side of itself. */
export function moveToLine(sources: { id: number }[], id: number, line: number): SourceMove | null {
  const from = sources.findIndex((source) => source.id === id)
  if (from < 0 || line === from || line === from + 1) return null
  return { id, beforeId: sources[line]?.id ?? null }
}
