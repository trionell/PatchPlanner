import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { Stagebox, StageMulti } from '../../types'
import { StageboxSection } from './StageboxSection'
import { StageMultiSection } from './StageMultiSection'

const render = (node: ReactNode) => renderToStaticMarkup(<QueryClientProvider client={new QueryClient()}>{node}</QueryClientProvider>)

const box: Stagebox = {
  id: 1, event_id: 1, name: 'SB 1', input_count: 16, output_count: 8, connection_type: 'analog',
  position_x: 0, position_y: 0, input_position_x: 0, input_position_y: 0,
}
const multi: StageMulti = {
  id: 1, event_id: 1, name: 'Multi A', length_m: 30, channels: 24, connector_type: 'xlr',
  returns: 0, position_x: 0, position_y: 0, input_position_x: 0, input_position_y: 0,
}
const boxes = (readOnly: boolean) =>
  render(<StageboxSection eventId={1} stageboxes={[box]} audioItems={[]} inputCables={[]} outputCables={[]} readOnly={readOnly} />)
const multis = (readOnly: boolean) =>
  render(<StageMultiSection eventId={1} stageMultis={[multi]} stageboxCount={0} audioItems={[]} inputCables={[]} outputCables={[]} readOnly={readOnly} />)

describe('Duplicate on stageboxes and stage multis (device-duplicate)', () => {
  it('is offered before Edit to a planner', () => {
    for (const html of [boxes(false), multis(false)]) {
      expect(html).toContain('>Duplicate</button>')
      expect(html.indexOf('>Duplicate<')).toBeLessThan(html.indexOf('>Edit<'))
    }
  })

  it('is hidden when the event is read-only', () => {
    for (const html of [boxes(true), multis(true)]) expect(html).not.toContain('Duplicate')
  })
})
