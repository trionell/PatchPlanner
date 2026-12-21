import { useState } from 'react'
import { downloadAccountExport } from '../api/account'

export type ExportState = { status: 'idle' } | { status: 'busy' } | { status: 'done'; name: string } | { status: 'error'; message: string }

/** Download my data, as a state the button and the line beside it read. */
export function useAccountExport() {
  const [state, setState] = useState<ExportState>({ status: 'idle' })
  const start = async () => {
    if (state.status === 'busy') return
    setState({ status: 'busy' })
    try {
      setState({ status: 'done', name: await downloadAccountExport() })
    } catch (error) {
      setState({ status: 'error', message: error instanceof Error ? error.message : 'The download failed.' })
    }
  }
  return { state, start }
}
