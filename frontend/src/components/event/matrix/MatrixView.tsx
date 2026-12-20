import { useMemo, useState } from 'react'
import { useDeskModels, deskModelOf } from '../../../hooks/useDeskModels'
import { useMatrix } from '../../../hooks/useMatrix'
import { buildInputMatrix, buildOutputMatrix, isEmptyMatrix, type MatrixModel } from '../../../lib/matrixModel'
import type { AudioPatchResponse, InventoryItem } from '../../../types'
import { Button } from '../../ui/Button'
import { MatrixCablePicker } from './MatrixCablePicker'
import { MatrixGrid } from './MatrixGrid'

export interface MatrixViewProps {
  eventId: number
  graph: 'input' | 'output'
  data: AudioPatchResponse
  cableItems: InventoryItem[]
  itemLabelById: Map<number, string>
  search: string
  readOnly: boolean
  onOpenRig?: () => void
}

/** The third view of an audio tab (patterns.md §4d): every desk, like Flow. */
export function MatrixView(props: MatrixViewProps) {
  const { graph, data, readOnly, onOpenRig } = props
  const { models } = useDeskModels()
  const model = useMemo(
    () =>
      graph === 'input'
        ? buildInputMatrix({
            sources: data.input_sources,
            channels: data.input_channels,
            devices: data.input_devices,
            stageboxes: data.stageboxes,
            stageMultis: data.stage_multis,
            consoles: data.consoles,
            cables: data.input_cables,
            hiddenPorts: data.hidden_ports,
            modelOf: (desk) => deskModelOf(models, desk),
          })
        : buildOutputMatrix({
            outputs: data.outputs,
            devices: data.output_devices,
            stageboxes: data.stageboxes,
            stageMultis: data.stage_multis,
            consoles: data.consoles,
            cables: data.output_cables,
            hiddenPorts: data.hidden_ports,
          }),
    [graph, data, models],
  )

  if (isEmptyMatrix(model)) {
    return (
      <div className="flex min-h-[320px] grow flex-col items-center justify-center gap-3 p-6 text-center text-sm text-zinc-500">
        <p>
          Nothing to patch yet.
          {!readOnly && (graph === 'input' ? ' Add a desk or a stagebox in Rig, and channels in the Sheet.' : ' Add a desk, a stagebox or speakers in Rig, and outputs in the Sheet.')}
        </p>
        {!readOnly && onOpenRig && (
          <Button size="xs" variant="outline" onClick={onOpenRig}>
            Open Rig
          </Button>
        )}
      </div>
    )
  }
  return <FilledMatrix {...props} model={model} />
}

function FilledMatrix({ eventId, graph, data, model, cableItems, itemLabelById, search, readOnly }: MatrixViewProps & { model: MatrixModel }) {
  const m = useMatrix({ eventId, model, cables: graph === 'input' ? data.input_cables : data.output_cables, readOnly })
  const [picking, setPicking] = useState<string[] | null>(null)
  const nameOf = (id: number) => itemLabelById.get(id) ?? 'Unknown item'
  return (
    <>
      <MatrixGrid m={m} search={search} itemLabel={nameOf} onPickFor={setPicking} />
      {picking && (
        <MatrixCablePicker
          patch={m.patch}
          groups={picking}
          cableItems={cableItems}
          nameOf={nameOf}
          onCancel={() => setPicking(null)}
          onPick={(item, label) => {
            m.pick(picking, item, label)
            setPicking(null)
          }}
        />
      )}
    </>
  )
}
