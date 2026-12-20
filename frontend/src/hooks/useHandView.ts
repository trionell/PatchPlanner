import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { clampCell, colHead, fitCell, nameScroll, rowHead, scrollTo, stepCell, stillShift, WORKING_SIZE, type Axis, type HeldName } from '../lib/matrixAxis'
import type { LineDir } from '../lib/matrixModel'

/** Where a table was left: the size of a line, and the scroll in lines. */
interface Place {
  cell: number
  fit: boolean
  x: number
  y: number
}

const HOME: Place = { cell: WORKING_SIZE, fit: false, x: 0, y: 0 }

function recall(key: string): Place {
  try {
    const place = JSON.parse(window.localStorage.getItem(key) ?? 'null') as Place | null
    return place && [place.cell, place.x, place.y].every(Number.isFinite) ? place : HOME
  } catch {
    return HOME
  }
}

function remember(key: string, place: Place) {
  try {
    window.localStorage.setItem(key, JSON.stringify(place))
  } catch {
    // A view that is not remembered opens at the start, which is no loss.
  }
}

/**
 * How the matrix is held: its zoom, its scroll, and where both were last time.
 *
 * Every length in the grid is a count of lines times `--s`, so a pinch writes one
 * number on the scroller and moves the scroll in the same frame. React hears about the
 * size as well, but only what depends on it being small draws again.
 */
export function useHandView({ scrollerRef, cols, rows, storageKey, search }: { scrollerRef: RefObject<HTMLElement | null>; cols: Axis; rows: Axis; storageKey: string; search: string }) {
  const [zoom, setZoom] = useState<{ cell: number; fit: boolean }>({ cell: WORKING_SIZE, fit: false })
  const live = useRef({ ...HOME })
  const before = useRef<Place>(HOME)
  const was = useRef<{ cols: Axis; rows: Axis; storageKey: string; search: string } | null>(null)
  const name = useRef<(HeldName & { dir: LineDir }) | null>(null)
  const tail = useRef({ x: 0, y: 0 })

  /** Writes a size and a scroll at once. `x` and `y` are pixels. */
  const put = useCallback(
    (cell: number, fit: boolean, x: number, y: number, room = { x: 0, y: 0 }) => {
      const el = scrollerRef.current
      if (!el) return
      tail.current = room
      el.style.setProperty('--s', `${cell}px`)
      el.style.setProperty('--rh', `${rowHead(cell)}px`)
      el.style.setProperty('--hh', `${colHead(cell)}px`)
      el.style.setProperty('--tx', `${room.x}px`)
      el.style.setProperty('--ty', `${room.y}px`)
      el.scrollTo({ left: x, top: y, behavior: 'instant' })
      live.current = { cell, fit, x: el.scrollLeft, y: el.scrollTop }
      setZoom((now) => (now.cell === cell && now.fit === fit ? now : { cell, fit }))
    },
    [scrollerRef],
  )
  const fitNow = useCallback(() => {
    const el = scrollerRef.current
    return el ? fitCell(el.clientWidth, el.clientHeight, cols.size, rows.size) : WORKING_SIZE
  }, [scrollerRef, cols, rows])

  /* A change of table goes back to where that one was. A change of lines keeps the rest still. */
  useLayoutEffect(() => {
    const el = scrollerRef.current
    const old = was.current
    was.current = { cols, rows, storageKey, search }
    if (!el) return
    const { cell, fit, x, y } = live.current
    const held = name.current
    name.current = null
    if (!old || old.storageKey !== storageKey) {
      const place = recall(storageKey)
      before.current = HOME
      // What fits is only known once the grid is laid out.
      if (place.fit) put(fitNow(), true, 0, 0)
      else put(place.cell, false, place.x * place.cell, place.y * place.cell)
      return
    }
    if (old.search !== search) {
      put(cell, fit, 0, 0)
      return
    }
    if (old.cols === cols && old.rows === rows) return
    if (fit && fitNow() < cell - 0.05) {
      put(fitNow(), true, 0, 0)
      return
    }
    const left = (held?.dir === 'in' ? nameScroll(cols, 'in', cell, held) : undefined) ?? Math.max(0, x + stillShift(old.cols, cols, x / cell) * cell)
    const top = (held?.dir === 'out' ? nameScroll(rows, 'out', cell, held) : undefined) ?? Math.max(0, y + stillShift(old.rows, rows, y / cell) * cell)
    /* Empty room at the end, so that folding the last box does not pull the grid along. */
    put(cell, fit, left, top, {
      x: Math.max(0, left + el.clientWidth - rowHead(cell) - cols.size * cell),
      y: Math.max(0, top + el.clientHeight - colHead(cell) - rows.size * cell),
    })
  }, [scrollerRef, cols, rows, storageKey, search, put, fitNow])

  useEffect(() => {
    const el = scrollerRef.current
    if (!el) return
    let timer = 0
    const save = () => {
      window.clearTimeout(timer)
      const { cell, fit, x, y } = live.current
      if (!search) remember(storageKey, { cell, fit, x: x / cell, y: y / cell })
    }
    const onScroll = () => {
      live.current = { ...live.current, x: el.scrollLeft, y: el.scrollTop }
      const { cell } = live.current
      const room = {
        x: Math.min(tail.current.x, Math.max(0, el.scrollLeft + el.clientWidth - rowHead(cell) - cols.size * cell)),
        y: Math.min(tail.current.y, Math.max(0, el.scrollTop + el.clientHeight - colHead(cell) - rows.size * cell)),
      }
      if (room.x !== tail.current.x || room.y !== tail.current.y) {
        tail.current = room
        el.style.setProperty('--tx', `${room.x}px`)
        el.style.setProperty('--ty', `${room.y}px`)
      }
      window.clearTimeout(timer)
      timer = window.setTimeout(save, 300)
    }
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      el.removeEventListener('scroll', onScroll)
      save()
    }
  }, [scrollerRef, cols, rows, storageKey, search])

  /* At fit, the whole table stays in view when the bars or the phone change shape. */
  useEffect(() => {
    const el = scrollerRef.current
    if (!el) return
    const observer = new ResizeObserver(() => {
      const { cell, fit } = live.current
      const next = fitNow()
      if (fit && Math.abs(next - cell) > 0.05) put(next, true, 0, 0)
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [scrollerRef, fitNow, put])

  /** Zooms about a point of the screen, or so that `lines` end up there. */
  const zoomTo = useCallback(
    (size: number, px: number, py: number, lines?: { x: number; y: number }) => {
      const { cell, x, y } = live.current
      const next = clampCell(size, fitNow())
      const at = lines ?? { x: (x + px - rowHead(cell)) / cell, y: (y + py - colHead(cell)) / cell }
      put(next, false, at.x * next + rowHead(next) - px, at.y * next + colHead(next) - py)
    },
    [fitNow, put],
  )

  /* Two fingers: the point between them stays between them. Touch events, because a
     browser that has begun to scroll cancels the pointers but not the touches. */
  useEffect(() => {
    const el = scrollerRef.current
    if (!el) return
    let pinch: { spread: number; cell: number; lines: { x: number; y: number } } | null = null
    const between = (event: TouchEvent) => {
      const rect = el.getBoundingClientRect()
      const [a, b] = [event.touches[0], event.touches[1]]
      return { x: (a.clientX + b.clientX) / 2 - rect.left, y: (a.clientY + b.clientY) / 2 - rect.top, spread: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) }
    }
    const start = (event: TouchEvent) => {
      pinch = null
      if (event.touches.length !== 2) return
      event.preventDefault()
      const { x, y, spread } = between(event)
      const { cell } = live.current
      pinch = { spread, cell, lines: { x: (el.scrollLeft + x - rowHead(cell)) / cell, y: (el.scrollTop + y - colHead(cell)) / cell } }
    }
    const move = (event: TouchEvent) => {
      if (!pinch || event.touches.length !== 2) return
      if (event.cancelable) event.preventDefault()
      const { x, y, spread } = between(event)
      zoomTo((pinch.cell * spread) / pinch.spread, x, y, pinch.lines)
    }
    const end = (event: TouchEvent) => {
      if (event.touches.length < 2) pinch = null
    }
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return
      event.preventDefault()
      const rect = el.getBoundingClientRect()
      zoomTo(live.current.cell * Math.exp(-event.deltaY / 200), event.clientX - rect.left, event.clientY - rect.top)
    }
    /* Safari's own pinch. */
    const gesture = (event: Event) => event.preventDefault()
    el.addEventListener('touchstart', start, { passive: false })
    el.addEventListener('touchmove', move, { passive: false })
    el.addEventListener('touchend', end)
    el.addEventListener('touchcancel', end)
    el.addEventListener('wheel', wheel, { passive: false })
    el.addEventListener('gesturestart', gesture)
    return () => {
      el.removeEventListener('touchstart', start)
      el.removeEventListener('touchmove', move)
      el.removeEventListener('touchend', end)
      el.removeEventListener('touchcancel', end)
      el.removeEventListener('wheel', wheel)
      el.removeEventListener('gesturestart', gesture)
    }
  }, [scrollerRef, zoomTo])

  /** One zoom step, about the aimed square when it is in view. */
  const step = (direction: 1 | -1, aim?: { x: number; y: number }) => {
    const el = scrollerRef.current
    if (!el) return
    const { cell, x, y } = live.current
    const fit = fitNow()
    const next = stepCell(cell, fit, direction)
    if (next === undefined) return
    const head = { x: rowHead(cell), y: colHead(cell) }
    const point = aim && { x: head.x + (aim.x + 0.5) * cell - x, y: head.y + (aim.y + 0.5) * cell - y }
    const seen = point && point.x > head.x && point.x < el.clientWidth && point.y > head.y && point.y < el.clientHeight
    const about = seen ? point : { x: (head.x + el.clientWidth) / 2, y: (head.y + el.clientHeight) / 2 }
    zoomTo(next, about.x, about.y)
    if (next === fit) put(next, true, live.current.x, live.current.y)
  }

  /** Brings lines into view between the heads and the edges. */
  const ensure = useCallback(
    (xs: number[], ys: number[], { centred = false, pad }: { centred?: boolean; pad?: number } = {}) => {
      const el = scrollerRef.current
      if (!el) return
      const { cell } = live.current
      const margin = pad ?? Math.min(cell, 24)
      const left = !xs.length ? el.scrollLeft : scrollTo(el.scrollLeft, el.clientWidth - rowHead(cell), Math.min(...xs) * cell, (Math.max(...xs) + 1) * cell, margin, centred)
      const top = !ys.length ? el.scrollTop : scrollTo(el.scrollTop, el.clientHeight - colHead(cell), Math.min(...ys) * cell, (Math.max(...ys) + 1) * cell, margin, centred)
      el.scrollTo({ left, top, behavior: 'instant' })
      live.current = { ...live.current, x: el.scrollLeft, y: el.scrollTop }
    },
    [scrollerRef],
  )

  /** The whole table, and back to the size and place before it, or to the aimed square. */
  const seeAll = (aim?: { x: number; y: number }) => {
    const { cell, fit, x, y } = live.current
    if (!fit) {
      before.current = { cell, fit, x: x / cell, y: y / cell }
      put(fitNow(), true, 0, 0)
      return
    }
    const place = before.current
    put(place.cell, false, place.x * place.cell, place.y * place.cell)
    if (aim) ensure([aim.x], [aim.y], { centred: true })
  }

  /** Called just before a box folds or opens, so its name stays where the finger is. */
  const holdName = (key: string, dir: LineDir, tap?: number) => {
    const group = (dir === 'out' ? rows : cols).groups.find((candidate) => candidate.box.key === key)
    if (!group) return
    const { cell, x, y } = live.current
    name.current = { key, dir, tap: tap === undefined ? undefined : tap - (dir === 'out' ? colHead(cell) : rowHead(cell)), start: group.start * cell - (dir === 'out' ? y : x) }
  }

  return { ...zoom, step, seeAll, ensure, holdName }
}
