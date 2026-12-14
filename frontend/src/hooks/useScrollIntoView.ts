import { useEffect, useRef } from 'react'

/** Brings a notice a save just raised into view: on a phone the button that raised it is at the other end of the sheet. */
export function useScrollIntoView(shown: boolean) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (shown) ref.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [shown])
  return ref
}
