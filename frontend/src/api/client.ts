export const API_BASE = '/api/v1'
const BASE = API_BASE

/**
 * A failed request. `body` keeps the server's JSON so a refusal can carry more
 * than its sentence — a strip refusal's one-click fix (Slice 47).
 */
export class ApiError extends Error {
  status: number
  body: unknown
  constructor(message: string, status: number, body: unknown) {
    super(message)
    this.status = status
    this.body = body
  }
}

async function parseResponse<T>(response: Response): Promise<T> {
  if (!response.ok) {
    let message = `Request failed with status ${response.status}`
    let body: unknown
    try {
      body = await response.json()
      const data = body as { error?: string }
      if (data.error) message = data.error
    } catch {
      // no-op
    }
    throw new ApiError(message, response.status, body)
  }
  if (response.status === 204) {
    return undefined as T
  }
  return (await response.json()) as T
}

async function isTermsRefusal(response: Response): Promise<boolean> {
  try {
    const body = (await response.clone().json()) as { code?: string }
    return body.code === 'terms_not_accepted'
  } catch {
    return false
  }
}

export async function request<T>(path: string, init?: RequestInit) {
  // FormData bodies (multipart file uploads) must not get a manual
  // Content-Type — the browser sets one itself with the multipart
  // boundary, which a fixed 'application/json' would clobber.
  const isFormData = init?.body instanceof FormData
  const response = await fetch(`${BASE}${path}`, {
    credentials: 'include',
    headers: {
      ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
      ...(init?.headers ?? {}),
    },
    ...init,
  })
  // A 401 from any endpoint other than /auth/me means the session expired
  // mid-use; /auth/me's own 401 is the expected "not signed in" signal
  // useCurrentUser checks for, so it must not trigger this redirect.
  // A link's landing answers its own 401: a trip to /login would lose the link.
  if (response.status === 401 && !path.startsWith('/auth/') && !path.startsWith('/invites/')) {
    window.location.href = '/login'
  }
  // A version of the terms took effect while the app was open. Reloading keeps
  // the address, and the next /auth/me puts the accept step in front of it.
  if (response.status === 403 && (await isTermsRefusal(response))) {
    window.location.reload()
  }
  return parseResponse<T>(response)
}

/**
 * GET helper that forwards TanStack Query's AbortSignal, so a query that
 * gets invalidated again before its first fetch resolves properly
 * cancels the outdated request instead of leaving it in flight. Without
 * this, two overlapping GETs to the same query key can resolve out of
 * order — an old response landing after a newer one silently reverts a
 * just-saved change. The output graph invalidates ['audio-patch', id]
 * very frequently (every cable/device/position edit), which is exactly
 * the shape of traffic that triggers this.
 */
export function get<T>(path: string, signal?: AbortSignal) {
  return request<T>(path, { signal })
}
