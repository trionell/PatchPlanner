import type { DrawnRing, DrawnTag } from './cableGeometry'
import { cableStroke, type CableStyle } from './cableEnds'

/** A Y's L and R tags, and the open ring at the end of a leg not landed. */
export function CableTags({ tags, rings, zoom }: { tags: DrawnTag[]; rings: DrawnRing<CableStyle>[]; zoom: number }) {
  return (
    <>
      {rings.map((ring) => (
        <circle key={ring.key} cx={ring.x} cy={ring.y} r={3.5} fill="#18181b" {...cableStroke(ring.style, zoom)} strokeDasharray={undefined} />
      ))}
      {tags.map((tag) => (
        <text key={tag.key} x={tag.x} y={tag.y} textAnchor={tag.anchor} fontSize={9} fontFamily="ui-monospace, monospace" fill="#a1a1aa">
          {tag.text}
        </text>
      ))}
    </>
  )
}
