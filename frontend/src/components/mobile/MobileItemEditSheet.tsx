import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { updateItem } from '../../api/inventories'
import { canonicalProfile } from '../../lib/jacks'
import type { ConnectorProfile, InventoryItem } from '../../types'
import { ConnectorProfileEditor, type ConnectorOption } from '../event/ConnectorProfileEditor'
import { Button } from '../ui/Button'
import { FieldStack } from '../ui/GearList'
import { Input } from '../ui/Input'
import { Sheet } from '../ui/Sheet'

/**
 * One catalog item, edited on a phone (device-jacks, components §5). The rows
 * of the phone catalog list opened nothing before; an audio item's connector
 * profile is the reason they open now, so the profile editor is here in its
 * list form — the matrix does not fit a thumb.
 *
 * The same fields the desktop row editor edits, less the category: moving an
 * item between categories is a desk job, done once.
 */
export function MobileItemEditSheet({
  inventoryId,
  item,
  connectors,
  onClose,
}: {
  inventoryId: number
  item: InventoryItem
  connectors: ConnectorOption[]
  onClose: () => void
}) {
  const queryClient = useQueryClient()
  const [name, setName] = useState(item.name)
  const [description, setDescription] = useState(item.description ?? '')
  const [quantity, setQuantity] = useState(item.quantity_available)
  const [price, setPrice] = useState(item.price_ex_vat)
  const [profile, setProfile] = useState<ConnectorProfile | undefined>(item.profile)
  const [error, setError] = useState<string | null>(null)

  const profileChanged = (profile ? canonicalProfile(profile) : '') !== (item.profile ? canonicalProfile(item.profile) : '')
  const save = useMutation({
    mutationFn: () =>
      updateItem(inventoryId, item.id, {
        name: name.trim(),
        description,
        quantity_available: quantity,
        price_ex_vat: price,
        ...(profileChanged ? { profile: profile ?? null } : {}),
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['inventory-items', inventoryId] })
      onClose()
    },
    /* Open, intact, error above the fields — the loading-bay rule (patterns.md §7d). */
    onError: (err: Error) => setError(err.message),
  })

  return (
    <Sheet
      open
      onClose={onClose}
      title={item.name}
      subtitle={item.category_name}
      footer={
        <Button className="w-full" disabled={save.isPending || name.trim() === ''} onClick={() => save.mutate()}>
          {save.isPending ? 'Saving…' : 'Save item'}
        </Button>
      }
    >
      {error && <div className="rounded-md border border-red-800 bg-red-950/50 px-3 py-2 text-sm text-red-300">{error}</div>}
      <FieldStack label="Name" width="grow">
        <Input value={name} onChange={(event) => setName(event.target.value)} />
      </FieldStack>
      <FieldStack label="Description" width="grow">
        <Input value={description} placeholder="optional" onChange={(event) => setDescription(event.target.value)} />
      </FieldStack>
      <div className="flex gap-2.5">
        <FieldStack label="Qty" width="grow">
          <Input type="number" min={0} value={quantity} onChange={(event) => setQuantity(Math.max(0, Number(event.target.value)))} />
        </FieldStack>
        <FieldStack label="Price" width="grow">
          <Input type="number" min={0} value={price} onChange={(event) => setPrice(Math.max(0, Number(event.target.value)))} />
        </FieldStack>
      </div>
      {item.category_type === 'audio' && <ConnectorProfileEditor value={profile} onChange={setProfile} connectors={connectors} phone />}
    </Sheet>
  )
}
