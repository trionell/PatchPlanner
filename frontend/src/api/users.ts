import type { CurrentUser } from '../types'
import { request } from './client'

// GET /users returns the same shape as /auth/me — the people the caller already
// shares an event with, for the Sharing drawer's picker (Slice 62).
export const listUsers = () => request<CurrentUser[]>('/users')
