import type { Invite, InviteCreated, InvitePreview, InviteState } from '../types'
import { request } from './client'

export interface NewInvite {
  role: 'contributor' | 'viewer'
  expiresDays: 1 | 7 | 30
  singleUse: boolean
  lockedEmail: string
}

export const listInvites = (eventId: number) => request<Invite[]>(`/events/${eventId}/invites`)

export const createInvite = (eventId: number, invite: NewInvite) =>
  request<InviteCreated>(`/events/${eventId}/invites`, { method: 'POST', body: JSON.stringify(invite) })

export const revokeInvite = (eventId: number, inviteId: number) =>
  request<void>(`/events/${eventId}/invites/${inviteId}`, { method: 'DELETE' })

/** Answers signed out too: the server reads the session itself and never 401s. */
export const getInvite = (token: string) => request<InvitePreview>(`/invites/${encodeURIComponent(token)}`)

export interface JoinResult {
  state: InviteState
  eventId?: number
}

export const joinInvite = (token: string) =>
  request<JoinResult>(`/invites/${encodeURIComponent(token)}/join`, { method: 'POST' })
