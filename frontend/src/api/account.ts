import type { Acceptance, CurrentUser } from '../types'
import { API_BASE, ApiError, get, request } from './client'

export interface SharedMember {
  name: string
  email: string
  role: 'contributor' | 'viewer'
}

export interface SharedEvent {
  id: number
  name: string
  startDate: string
  members: SharedMember[]
}

export interface AccountSummary {
  user: CurrentUser
  acceptance: Acceptance | null
  events: number
  inventories: number
  sharedWith: number
  memberOf: number
  sharedEvents: SharedEvent[]
  canDelete: boolean
}

export const getAccount = (signal?: AbortSignal) => get<AccountSummary>('/account', signal)

export const acceptTerms = (termsVersion: number, privacyVersion: number) =>
  request<Acceptance>('/account/acceptance', { method: 'POST', body: JSON.stringify({ termsVersion, privacyVersion }) })

export const declineTerms = () => request<{ deleted: boolean }>('/account/decline', { method: 'POST' })

export const deleteAccount = () => request<{ events: number; inventories: number }>('/account', { method: 'DELETE' })

/**
 * Fetches the export and hands it to the browser as a download, so the button can
 * say Preparing… until the file is complete. Resolves to the saved file's name.
 */
export async function downloadAccountExport(): Promise<string> {
  const response = await fetch(`${API_BASE}/account/export`, { credentials: 'include' })
  if (!response.ok) {
    let message = `Request failed with status ${response.status}`
    try {
      const body = (await response.json()) as { error?: string }
      if (body.error) message = body.error
    } catch {
      // not JSON
    }
    throw new ApiError(message, response.status, undefined)
  }
  const disposition = response.headers.get('Content-Disposition') ?? ''
  const name = /filename="([^"]+)"/.exec(disposition)?.[1] ?? 'patchplanner-export.zip'
  const blob = await response.blob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
  return name
}
