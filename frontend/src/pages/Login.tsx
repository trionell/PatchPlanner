import { Cable } from 'lucide-react'
import { Navigate, useSearchParams } from 'react-router'
import { loginUrl } from '../api/auth'
import { useCurrentUser } from '../hooks/useCurrentUser'
import { buttonClasses } from '../components/ui/buttonVariants'
import { LoginRefusal } from '../components/LoginRefusal'
import { LegalLinks } from '../components/legal/LegalLinks'
import { deletedNote } from '../lib/account'

/** A refusal is about the account, so the way on is another one. */
const ACCOUNT_REFUSALS = new Set(['not_allowed', 'suspended'])

export function LoginPage() {
  const { user, isLoading } = useCurrentUser()
  const [searchParams] = useSearchParams()
  const error = searchParams.get('error')
  const refused = error !== null && ACCOUNT_REFUSALS.has(error)
  const note = signInNote(searchParams)

  if (!isLoading && user) {
    return <Navigate to="/" replace />
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-zinc-950 text-zinc-100">
      <div className="w-full max-w-sm space-y-6 px-6 text-center">
        <div className="flex flex-col items-center gap-3">
          <div className="rounded-md bg-amber-500/15 p-3 text-amber-400">
            <Cable className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-2xl font-semibold text-zinc-100">PatchPlanner</h1>
            <p className="mt-1 text-sm text-zinc-400">AVL event planning</p>
          </div>
        </div>
        {/* An act the person chose is a note, not a refusal: the neutral box (patterns.md §5). */}
        {note && (
          <p className="rounded-[5px] border border-zinc-800 bg-zinc-950/60 px-4 py-3 text-sm text-zinc-300">{note}</p>
        )}
        {error && (
          <p className="rounded-md border border-red-800 bg-red-950/50 px-4 py-3 text-sm text-red-300">
            <LoginRefusal error={error} email={searchParams.get('email')} />
          </p>
        )}
        {/*
          An anchor, because it navigates to an OAuth URL — but wearing the
          primary button's own classes rather than a copy of them (Slice 29).
          After a refusal it asks Google for the account chooser, or Google would
          sign the refused account straight back in.
        */}
        <a href={refused ? `${loginUrl}?prompt=select_account` : loginUrl} className={`${buttonClasses()} w-full`}>
          {refused ? 'Sign in with another Google account' : 'Sign in with Google'}
        </a>
        {/* Signing in no longer accepts anything by itself, so the page does not say
            "by signing in you agree": the accept step asks, explicitly. */}
        <LegalLinks className="flex flex-wrap justify-center gap-x-4 text-xs" linkClassName="py-1 text-zinc-500 hover:text-zinc-300" />
      </div>
    </div>
  )
}

/** What `/login` says after a decline or a delete, both of which sign the person out. */
function signInNote(params: URLSearchParams): string | null {
  const declined = params.get('declined')
  if (declined === 'new') return 'You declined the terms, so you are signed out, and no account was kept.'
  if (declined === 'kept')
    return 'You declined the new terms, so you are signed out. Your account and your events are kept. Sign in again to accept.'
  const deleted = params.get('deleted')
  if (deleted) return deletedNote(deleted)
  return null
}
