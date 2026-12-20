import { useEffect, useState } from 'react'
import { useIsMobile } from './useIsMobile'

function useMedia(query: string): boolean {
  const [matches, setMatches] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches)
  useEffect(() => {
    const list = window.matchMedia(query)
    const onChange = () => setMatches(list.matches)
    list.addEventListener('change', onChange)
    return () => list.removeEventListener('change', onChange)
  }, [query])
  return matches
}

/**
 * Whether the matrix is in a hand, and whether that hand holds it sideways. The one
 * surface with a second test beside `useIsMobile`: a large phone on its side is wider
 * than 767 px, and 500 px of height is too little for the desk's form (tokens.md §7).
 */
export function useHandForm(): { hand: boolean; sideways: boolean } {
  const isMobile = useIsMobile()
  const short = useMedia('(max-height: 499px)')
  const landscape = useMedia('(orientation: landscape)')
  return { hand: isMobile || short, sideways: short && landscape }
}
