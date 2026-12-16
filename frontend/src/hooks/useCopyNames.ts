import { useRef } from 'react'
import { nextCopyName } from '../lib/utils'

/**
 * Names for duplicates in one Rig drawer list (device-duplicate). The list only
 * grows when the refetch after a create lands, so names already sent are held
 * here until they show up — or quick presses would all send `IEM 2`, to the
 * same spot. `ahead` is how many copies are still on their way, for the stagger.
 */
export function useCopyNames(listed: string[]) {
  const sent = useRef<string[]>([])
  return (name: string) => {
    sent.current = sent.current.filter((held) => !listed.includes(held))
    const next = nextCopyName(name, [...listed, ...sent.current])
    const ahead = sent.current.length
    sent.current.push(next)
    return { name: next, ahead }
  }
}
