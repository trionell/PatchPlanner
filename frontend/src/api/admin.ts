import { get, request } from './client'

/** One account as the admin console sees it: account data and counts, never content. */
export interface AdminUser {
  id: number
  email: string
  name: string
  createdAt: string
  lastLoginAt: string
  isAdmin: boolean
  status: 'active' | 'suspended'
  events: number
  inventories: number
  sharedEvents: number
  sharedWith: number
  memberOf: number
  sessions: number
}

export interface SignupEmail {
  email: string
  addedAt: string
  /** The adding admin's email, or empty when the server seeded it. */
  addedBy: string
}

export interface SignupState {
  mode: 'open' | 'closed'
  emails: SignupEmail[]
}

export interface AuditEntry {
  id: number
  at: string
  actorUserId?: number
  actorEmail: string
  kind: string
  subjectUserId?: number
  subjectEmail: string
  ip: string
}

/** A 422 from a batch add names every entry that blocked it. */
export interface AddRefusal {
  error: string
  invalid: string[]
  duplicate: string[]
}

export type AuditKind = 'all' | 'admin' | 'signin'

export const listAdminUsers = (signal?: AbortSignal) => get<AdminUser[]>('/admin/users', signal)
export const suspendUser = (id: number) => request<void>(`/admin/users/${id}/suspend`, { method: 'POST' })
export const reactivateUser = (id: number) => request<void>(`/admin/users/${id}/reactivate`, { method: 'POST' })
export const deleteUser = (id: number) => request<void>(`/admin/users/${id}`, { method: 'DELETE' })

export const getSignup = (signal?: AbortSignal) => get<SignupState>('/admin/signup', signal)
export const setSignupMode = (mode: SignupState['mode']) =>
  request<void>('/admin/signup/mode', { method: 'PUT', body: JSON.stringify({ mode }) })
export const addSignupEmails = (emails: string[]) =>
  request<void>('/admin/signup/emails', { method: 'POST', body: JSON.stringify({ emails }) })
export const removeSignupEmail = (email: string) =>
  request<void>(`/admin/signup/emails/${encodeURIComponent(email)}`, { method: 'DELETE' })

export const listAudit = (kind: AuditKind, email: string, signal?: AbortSignal) => {
  const query = new URLSearchParams({ kind })
  if (email.trim()) query.set('email', email.trim())
  return get<AuditEntry[]>(`/admin/audit?${query}`, signal)
}
