import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Cable } from 'lucide-react'
import { acceptTerms, declineTerms, getAccount } from '../api/account'
import { getLegalDoc, legalTitles, type LegalDoc, type LegalDocName } from '../api/legal'
import { useAccountExport } from '../hooks/useAccountExport'
import { useIsMobile } from '../hooks/useIsMobile'
import { formatDate } from '../lib/admin'
import { formatLegalDate } from '../lib/legalMarkdown'
import { cn } from '../lib/utils'
import type { CurrentUser } from '../types'
import { DocRow } from './account/AccountCards'
import { DeleteAccountDialog } from './account/DeleteAccountDialog'
import { InlineText, TEXT_LINK } from './legal/LegalText'
import { parseInline } from '../lib/legalMarkdown'
import { Button } from './ui/Button'
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from './ui/Card'

/**
 * Between sign-in and the app (patterns.md §5): RootGate renders this in place of
 * every app route while the account has not accepted the versions in force, and the
 * API refuses everything this step does not need.
 */
export function AcceptStep({ user }: { user: CurrentUser }) {
  return <AcceptStepFor user={user} />
}

export function Ground({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-[100svh] flex-col items-center justify-center gap-6 bg-zinc-950 px-4 py-8 text-zinc-100">
      <div className="flex flex-col items-center gap-3">
        <div className="rounded-md bg-amber-500/15 p-3 text-amber-400">
          <Cable className="h-6 w-6" />
        </div>
        <span className="text-2xl font-semibold">PatchPlanner</span>
      </div>
      {children}
    </div>
  )
}

/**
 * What the step says and does when an invite link brought the person here
 * (Slice 62): one line naming the event, and a primary that accepts and joins.
 * `onAccepted` joins and opens the event once the answer is stored.
 */
export interface AcceptJoin {
  eventName: string
  role: 'contributor' | 'viewer'
  onAccepted: () => Promise<void>
}

/** The step on Login's ground — RootGate's, and a link's landing's (Slice 62). */
export function AcceptStepFor({ user, join }: { user: CurrentUser; join?: AcceptJoin }) {
  const terms = useQuery({ queryKey: ['legal', 'terms'], queryFn: ({ signal }) => getLegalDoc('terms', signal) })
  const privacy = useQuery({ queryKey: ['legal', 'privacy'], queryFn: ({ signal }) => getLegalDoc('privacy', signal) })
  if (!terms.data || !privacy.data) {
    return terms.isError || privacy.isError ? (
      <Ground>
        <p className="text-sm text-zinc-400">The terms could not be loaded. Reload the page to try again.</p>
      </Ground>
    ) : null
  }
  return <AcceptCard user={user} terms={terms.data} privacy={privacy.data} join={join} />
}

/** The step itself, given both texts: separate so it renders in a test. */
export function AcceptCard({
  user,
  terms,
  privacy,
  join,
}: {
  user: CurrentUser
  terms: LegalDoc
  privacy: LegalDoc
  join?: AcceptJoin
}) {
  const isMobile = useIsMobile()
  const queryClient = useQueryClient()
  const download = useAccountExport()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)
  const account = useQuery({ queryKey: ['account'], queryFn: ({ signal }) => getAccount(signal), enabled: deleting })

  const previous = user.acceptance ?? null
  const changed = (name: LegalDocName, doc: LegalDoc) =>
    previous != null && (name === 'terms' ? previous.termsVersion : previous.privacyVersion) < doc.version
  const changedDocs = (['terms', 'privacy'] as const).filter((n) => changed(n, n === 'terms' ? terms : privacy))

  const accept = async () => {
    setBusy(true)
    setError(null)
    try {
      await acceptTerms(terms.version, privacy.version)
      if (join) {
        await join.onAccepted()
        return
      }
      await queryClient.invalidateQueries({ queryKey: ['auth', 'me'] })
    } catch (e) {
      setBusy(false)
      setError(e instanceof Error ? e.message : 'Could not record your answer.')
    }
  }
  const decline = async () => {
    setBusy(true)
    try {
      const { deleted } = await declineTerms()
      window.location.href = `/login?declined=${deleted ? 'new' : 'kept'}`
    } catch (e) {
      setBusy(false)
      setError(e instanceof Error ? e.message : 'Could not sign you out.')
    }
  }

  const docMeta = (name: LegalDocName, doc: LegalDoc) => {
    if (previous == null || changed(name, doc)) return `Version ${doc.version}, effective ${formatLegalDate(doc.effective)}`
    return `Version ${doc.version}, unchanged`
  }
  const badge = <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-xs font-medium text-amber-300">changed</span>

  return (
    <Ground>
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>{previous ? 'The terms have changed' : 'Before you start'}</CardTitle>
          <p className="text-sm text-zinc-400">
            Signed in as <b className="font-medium text-zinc-100">{user.email}</b>.
            {previous &&
              ` You accepted Terms of Service version ${previous.termsVersion} and Privacy Policy version ${previous.privacyVersion} on ${formatDate(previous.acceptedAt)}.`}
          </p>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm text-zinc-400">
          {previous == null && <p>PatchPlanner has terms of service and a privacy policy. Read them, then accept them to continue.</p>}
          {changedDocs.map((name) => {
            const doc = name === 'terms' ? terms : privacy
            return doc.changes.length > 0 ? (
              <div key={name} className="rounded-[5px] border border-amber-500/40 bg-amber-500/[0.05] px-3 py-2.5 text-zinc-300">
                <b className="mb-1 block font-medium text-zinc-100">
                  What changes in {legalTitles[name]} version {doc.version}, from {formatLegalDate(doc.effective)}
                </b>
                <ul className="list-disc space-y-1 pl-[18px]">
                  {doc.changes.map((item, i) => (
                    <li key={i}>
                      <InlineText parts={parseInline(item)} />
                    </li>
                  ))}
                </ul>
              </div>
            ) : null
          })}
          {changedDocs.some((name) => (name === 'terms' ? terms : privacy).changes.length > 0) && (
            <p className="text-xs text-zinc-500">This is a summary. The full text is what you accept.</p>
          )}
          <div className="flex flex-col border-t border-zinc-800">
            <DocRow name="Terms of Service" meta={docMeta('terms', terms)} to="/terms" badge={changed('terms', terms) ? badge : undefined} />
            <DocRow
              name="Privacy Policy"
              meta={docMeta('privacy', privacy)}
              to="/privacy"
              badge={changed('privacy', privacy) ? badge : undefined}
            />
          </div>
          {previous && (
            // Export and erasure do not depend on accepting new terms (mockup §05).
            <div className="border-t border-zinc-800 pt-3">
              {user.isAdmin
                ? 'If you decline, you are signed out and your account is kept. You can take your data first.'
                : 'If you decline, you are signed out and your account is kept. You can take your data or delete your account first.'}
              <div className="mt-2 flex flex-wrap gap-x-5 gap-y-2">
                <button type="button" className={TEXT_LINK} onClick={download.start} disabled={download.state.status === 'busy'}>
                  {download.state.status === 'busy' ? 'Preparing…' : 'Download my data'}
                </button>
                {/* No admin acts on an admin, self included: absent, as on the account page. */}
                {!user.isAdmin && (
                  <button
                    type="button"
                    className="text-red-400 underline decoration-red-800 underline-offset-[3px] hover:decoration-red-400"
                    onClick={() => setDeleting(true)}
                  >
                    Delete account…
                  </button>
                )}
              </div>
              {download.state.status === 'done' && <p className="mt-2 text-xs">Saved {download.state.name}</p>}
            </div>
          )}
          {join && (
            <p className="text-zinc-300">
              Then you join <b className="font-medium text-zinc-100">{join.eventName}</b> as {join.role === 'viewer' ? 'a viewer' : 'a contributor'}.
            </p>
          )}
          {error && <p className="text-red-400">{error}</p>}
        </CardContent>
        <CardFooter className={cn(isMobile && 'flex-col-reverse items-stretch')}>
          <Button variant="ghost" onClick={decline} disabled={busy} className={cn(isMobile && 'h-11')}>
            Decline and sign out
          </Button>
          <Button onClick={accept} disabled={busy} className={cn(isMobile && 'h-11')}>
            {join ? 'Accept and join' : 'Accept and continue'}
          </Button>
        </CardFooter>
      </Card>
      {deleting && account.data && (
        <DeleteAccountDialog
          summary={account.data}
          onCancel={() => setDeleting(false)}
          onDownload={download.start}
          exportState={download.state}
        />
      )}
    </Ground>
  )
}
