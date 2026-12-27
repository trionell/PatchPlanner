import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { DeskMix, DeskModel, InputChannel } from '../../../types'
import type { TrackDraft } from '../../../lib/recorder'
import { RecorderFillDialog } from './RecorderFillDialog'
import { RecorderTable } from './RecorderTable'

const none = () => undefined
const half: TrackDraft[] = [
  { record: 'channel:2:0', play: 'channel:2:0', mode: 'soundcheck' },
  { record: '', play: '', mode: 'soundcheck' },
]
const table = (props: Partial<Parameters<typeof RecorderTable>[0]> = {}) =>
  renderToStaticMarkup(
    <RecorderTable
      declared
      desk={{ id: 9 }}
      model={{ engine: 'x32', label: 'M32' } as DeskModel}
      channels={[{ id: 2, channel_number: 5, channel_name: 'Overheads', width: 'stereo' } as InputChannel]}
      mixes={[]}
      tracks={2}
      saved={half}
      editing={null}
      readOnly={false}
      onEdit={none}
      onSave={none}
      onFill={none}
      onMain={none}
      onExport={none}
      {...props}
    />,
  )

describe('RecorderTable', () => {
  it('says which side is not recorded', () => {
    expect(table()).toContain('R not recorded')
    expect(table({ phone: true })).toContain('R not recorded')
  })

  it('offers the export where there is a file to make', () => {
    expect(table()).toContain('Export to REAPER')
    expect(table({ editing: half })).not.toContain('Export to REAPER')
    expect(table({ saved: [half[1], half[1]] })).not.toContain('Export to REAPER')
    expect(table({ declared: false })).not.toContain('Export to REAPER')
  })

  it('offers Main LR until both its sides are recorded', () => {
    const mixes = [{ id: 4, kind: 'main', slot: 1, width: 'stereo', name: 'LR' } as DeskMix]
    const lr = (side: number): TrackDraft => ({ record: `mix:4:${side}`, play: '', mode: 'soundcheck' })
    expect(table({ mixes })).toContain('Record Main LR')
    expect(table({ mixes, saved: [lr(0), half[1]] })).toContain('Record Main LR')
    expect(table({ mixes, saved: [lr(0), lr(1)] })).not.toContain('Record Main LR')
    expect(table({ mixes, readOnly: true })).not.toContain('Record Main LR')
  })

  it('gives a viewer the export and nothing else', () => {
    const html = table({ readOnly: true })
    expect(html).toContain('Export to REAPER')
    expect(html.match(/<button/g)).toHaveLength(1)
  })

  it('marks a track past the count, and edits only those within it', () => {
    const past = [...half, half[0]]
    expect(table({ saved: past })).toContain('over')
    expect(table({ saved: past, editing: past })).not.toContain('Track 3 records')
  })

  it('leaves the phone its panel for the actions', () => {
    const html = table({ phone: true })
    expect(html).not.toContain('<button')
    expect(html).toContain('min-h-[44px]')
  })
})

describe('RecorderFillDialog', () => {
  it('names what moves and says it on the button', () => {
    const html = renderToStaticMarkup(<RecorderFillDialog fill={{ applied: false, moved: [{ name: 'Bass', from: 3, to: 4 }], added: 1 }} oneSided={1} pending={false} onBack={none} onAgree={none} />)
    expect(html).toContain('Bass 3 → 4')
    expect(html).toContain('Move 1, add 1')
    expect(html).toContain('1 track.')
  })
})
