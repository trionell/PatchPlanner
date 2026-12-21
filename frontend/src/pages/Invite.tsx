import { useState, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Cable } from 'lucide-react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { loginUrl } from '../api/auth'
import { ApiError } from '../api/client'
import { getInvite, joinInvite } from '../api/invites'
import { AcceptStepFor } from '../components/AcceptStep'
import { LegalLinks } from '../components/legal/LegalLinks'
import { Button } from '../components/ui/Button'
import { buttonClasses } from '../components/ui/buttonVariants'
import { useCurrentUser } from '../hooks/useCurrentUser'
import { formatEventDates } from '../lib/dashboard'
import { expiryDate, ROLE_ARTICLE, roleAbility } from '../lib/invites'
import type { CurrentUser, Event, InvitePreview } from '../types'

/**
 * A link's landing, `/invite/<token>` (Slice 62, mockup §07–§08). Outside
 * `RootGate`, as `/terms` is: it has to answer someone signed out, and RootGate
 * sends a signed-out visitor to `/login`, which would lose the link.
 *
 * The order is sign in, then the terms (a new account only), then join. A
 * signed-out person joins with no second press: the server carries the link
 * through Google and joins on the way back. A signed-in person always sees what
 * they are joining before anything happens.
 */
export function InvitePage() {
  const { token = '' } = useParams()
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { user, isLoading } = useCurrentUser()
  const preview = useQuery({ queryKey: ['invite', token], queryFn: () => getInvite(token), retry: false })
  const [joining, setJoining] = useState(false)
  const [joinError, setJoinError] = useState<string | null>(null)

  if (isLoading || preview.isLoading) return null
  if (!preview.data) {
    return (
      <InviteGround>
        <p className="rounded-md border border-red-800 bg-red-950/50 px-4 py-3 text-sm text-red-300">
          The link could not be read. Reload the page to try again.
        </p>
      </InviteGround>
    )
  }

  const join = async () => {
    setJoining(true)
    setJoinError(null)
    try {
      const result = await joinInvite(token)
      await queryClient.invalidateQueries({ queryKey: ['auth', 'me'] })
      await queryClient.invalidateQueries({ queryKey: ['events'] })
      navigate(`/events/${result.eventId}`)
    } catch (e) {
      setJoining(false)
      // 409 carries the state the link is in now: show that page instead. An
      // answer to the terms may just have been stored, so re-read the account too.
      // The session ended while the page was open: show the signed-out page,
      // which keeps the link.
      if (e instanceof ApiError && e.status === 401) {
        await queryClient.invalidateQueries({ queryKey: ['auth', 'me'] })
        return
      }
      if (e instanceof ApiError && e.status === 409) {
        await queryClient.invalidateQueries({ queryKey: ['auth', 'me'] })
        await queryClient.invalidateQueries({ queryKey: ['invite', token] })
        return
      }
      setJoinError(e instanceof Error ? e.message : 'Could not join.')
      throw e
    }
  }

  const p = preview.data
  // A new account, or a changed version: the terms come before the join.
  if (user?.needsAcceptance && p.state === 'live' && p.event && p.role) {
    return (
      <AcceptStepFor
        user={user}
        join={{ eventName: p.event.name, role: p.role, onAccepted: () => join() }}
      />
    )
  }

  return (
    <InviteLanding
      error={searchParams.get('error')}
      errorEmail={searchParams.get('email')}
      joinError={joinError}
      joining={joining}
      onJoin={() => void join().catch(() => {})}
      preview={p}
      token={token}
      user={user}
    />
  )
}

/** Login's ground, brand mark and 384 px column (patterns.md §5). */
function InviteGround({ children, signedOut }: { children: ReactNode; signedOut?: boolean }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-zinc-950 py-8 text-zinc-100">
      <div className="w-full max-w-sm space-y-6 px-4 text-center">
        <div className="flex flex-col items-center gap-3">
          <div className="rounded-md bg-amber-500/15 p-3 text-amber-400">
            <Cable className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-2xl font-semibold text-zinc-100">PatchPlanner</h1>
            <p className="mt-1 text-sm text-zinc-400">AVL event planning</p>
          </div>
        </div>
        {children}
        {signedOut && (
          <LegalLinks className="flex flex-wrap justify-center gap-x-4 text-xs" linkClassName="py-1 text-zinc-500 hover:text-zinc-300" />
        )}
      </div>
    </div>
  )
}

const NOTE = 'rounded-[5px] border border-zinc-800 bg-zinc-950/60 px-4 py-3 text-left text-sm text-zinc-300'
const REFUSAL = 'rounded-md border border-red-800 bg-red-950/50 px-4 py-3 text-left text-sm text-red-300'
const TEXT_LINK = 'text-sm text-zinc-400 underline decoration-zinc-700 underline-offset-[3px] hover:text-zinc-200'

const DEAD: Record<string, { title: string; body: (p: InvitePreview) => string }> = {
  expired: {
    title: 'This link has expired',
    body: (p) =>
      `It stopped working${p.expiresAt ? ` on ${expiryDate(p.expiresAt)}` : ''}. Ask the person who sent it for a new one.`,
  },
  revoked: { title: 'This link was turned off', body: () => 'Someone on the event revoked it. Ask the person who sent it for a new one.' },
  used: {
    title: 'This link was already used',
    body: () => 'It worked once, and someone joined with it. If that was not you, ask the person who sent it for a new one.',
  },
  unknown: {
    title: 'This link does not work',
    body: () => 'Check that you copied all of it, or ask the person who sent it for a new one.',
  },
}

/** Every state but the accept step, given the preview: separate so it renders in a test. */
export function InviteLanding({
  preview: p,
  token,
  user,
  error,
  errorEmail,
  joining,
  joinError,
  onJoin,
}: {
  preview: InvitePreview
  token: string
  user: CurrentUser | null
  error: string | null
  errorEmail: string | null
  joining: boolean
  joinError: string | null
  onJoin: () => void
}) {
  const signIn = `${loginUrl}?invite=${encodeURIComponent(token)}`
  const chooser = `${signIn}&prompt=select_account`
  const signedInAs = user && (
    <p className="text-sm text-zinc-400">
      Signed in as <b className="font-medium text-zinc-100">{user.email}</b>
    </p>
  )
  const anotherAccount = (
    <a className={`${buttonClasses()} w-full`} href={chooser}>
      Sign in with another Google account
    </a>
  )

  // The two refusals about the account itself, sent back by sign-in: no account
  // was made, so nobody is signed in, and the red box names the email (Slice 60).
  // A dead link says so first: a refusal about the account is beside the
  // point when the link would not have let anyone in.
  const dead = DEAD[p.state]
  if (error === 'not_allowed' && !dead) {
    return (
      <InviteGround signedOut={!user}>
        <p className={REFUSAL}>
          Sign-up is closed, and <b className="font-semibold text-red-200">{errorEmail ?? 'this Google account'}</b> is
          not on the list.
          {p.state === 'live' && p.expiresAt ? ` This link still works when sign-up opens, until ${expiryDate(p.expiresAt)}.` : ''}
        </p>
        {anotherAccount}
      </InviteGround>
    )
  }
  if ((error === 'wrong_account' && !dead) || p.state === 'wrong_account') {
    const email = p.signedInEmail ?? errorEmail
    return (
      <InviteGround signedOut={!user}>
        <p className={REFUSAL}>
          This link is for <b className="font-semibold text-red-200">{p.lockedEmailMasked ?? 'another account'}</b>.
          {email && (
            <>
              {' '}
              You are signed in as <b className="font-semibold text-red-200">{email}</b>.
            </>
          )}
        </p>
        {anotherAccount}
      </InviteGround>
    )
  }

  if (dead) {
    return (
      <InviteGround signedOut={!user}>
        {signedInAs}
        <div className={NOTE}>
          <b className="mb-1 block font-medium text-zinc-100">{dead.title}</b>
          {dead.body(p)}
        </div>
        <Link className={`${buttonClasses({ variant: 'outline' })} w-full`} to={user ? '/events' : '/'}>
          {user ? 'Go to your events' : 'Go to PatchPlanner'}
        </Link>
      </InviteGround>
    )
  }

  if (p.state === 'member' && p.event) {
    const role = p.memberRole === 'owner' ? 'the owner' : p.memberRole === 'viewer' ? 'a viewer' : 'a contributor'
    return (
      <InviteGround>
        {signedInAs}
        <div className={NOTE}>
          <b className="mb-1 block font-medium text-zinc-100">
            You are already on {p.event.name} as {role}
          </b>
          This link does not change your role. To get more, ask a contributor on the event.
        </div>
        <Link className={`${buttonClasses()} w-full`} to={`/events/${p.event.id}`}>
          Open the event
        </Link>
      </InviteGround>
    )
  }

  // Live.
  const event = p.event
  const role = p.role ?? 'viewer'
  const dates = event
    ? formatEventDates({ id: event.id, name: event.name, startDate: event.startDate, endDate: event.endDate } as Event).long
    : undefined
  return (
    <InviteGround signedOut={!user}>
      {signedInAs}
      <div className={NOTE}>
        <b className="block font-medium text-zinc-100">
          {p.inviterName ? `${p.inviterName} invited you to ${event?.name}` : `You are invited to ${event?.name}`}
        </b>
        {dates && <span className="block text-xs text-zinc-500">{dates}</span>}
        <p className="mt-2">
          As {ROLE_ARTICLE[role]} you {roleAbility(role)}.
          {p.expiresAt && <> The link works until {expiryDate(p.expiresAt)}.</>}
          {p.lockedEmailMasked && (
            <>
              {' '}
              It works only for the Google account <b className="font-medium text-zinc-100">{p.lockedEmailMasked}</b>.
            </>
          )}
        </p>
      </div>
      {joinError && <p className={REFUSAL}>{joinError}</p>}
      {user ? (
        <div className="space-y-3">
          <Button className="w-full" disabled={joining} onClick={onJoin}>
            Join as {ROLE_ARTICLE[role]}
          </Button>
          <p>
            <a className={TEXT_LINK} href={chooser}>
              Not you? Sign in with another Google account
            </a>
          </p>
        </div>
      ) : (
        <a className={`${buttonClasses()} w-full`} href={signIn}>
          Sign in with Google and join
        </a>
      )}
    </InviteGround>
  )
}

