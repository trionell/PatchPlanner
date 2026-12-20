import { useState } from 'react'
import { isBillable, pickItem, plural, type Patch } from '../../../lib/matrix'
import { itemLabel } from '../../../lib/utils'
import type { InventoryItem } from '../../../types'
import { Button } from '../../ui/Button'
import { Dialog } from '../../ui/Dialog'
import { Select } from '../../ui/Select'
import { pickableItems } from '../graph/cableEnds'

/** One item for a whole run or block. What it takes off the rental order is said here, before it is picked. */
export function MatrixCablePicker({ patch, groups, cableItems, nameOf, onCancel, onPick }: {
  patch: Patch
  groups: string[]
  cableItems: InventoryItem[]
  nameOf: (id: number) => string
  onCancel: () => void
  onPick: (item: number | undefined, label: string) => void
}) {
  const units = groups.map((group) => patch.units.get(group) ?? []).filter((points) => points.length > 0 && isBillable(patch, points[0]))
  const items = pickableItems(cableItems, units.every((points) => points[0].shape === 'y') ? 'y' : 'mono')
  const already = new Set(units.map((points) => points[0].item))
  const shared = already.size === 1 ? [...already][0] : undefined
  const [selected, setSelected] = useState<number | undefined>(shared)
  const lost = pickItem(patch, new Set(groups), selected).effects.items
  return (
    <Dialog open onClose={onCancel} title="Pick a cable">
      <div className="space-y-4">
        <p className="text-sm text-zinc-400">
          One item for <span className="text-zinc-200">{plural(units.length, 'cable')}</span>.
        </p>
        <Select aria-label="Cable" value={selected ?? ''} onChange={(event) => setSelected(event.target.value ? Number(event.target.value) : undefined)}>
          <option value="">No cable picked</option>
          {items.map((item) => (
            <option key={item.id} value={item.id}>{itemLabel(item)}</option>
          ))}
        </Select>
        {lost.length > 0 && (
          <p className="text-sm text-amber-300">The rental order loses {lost.map(({ id, count }) => `${count} × ${nameOf(id)}`).join(', ')}.</p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onCancel}>Cancel</Button>
          <Button disabled={selected === shared && already.size === 1} onClick={() => onPick(selected, selected === undefined ? '' : nameOf(selected))}>
            Pick for {units.length}
          </Button>
        </div>
      </div>
    </Dialog>
  )
}
