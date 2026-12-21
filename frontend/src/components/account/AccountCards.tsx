import type { ReactNode } from 'react'
import { Download } from 'lucide-react'
import { Link } from 'react-router'
import type { AccountSummary } from '../../api/account'
import type { ExportState } from '../../hooks/useAccountExport'
import { deleteCardSentence, plural } from '../../lib/account'
import { formatDate } from '../../lib/admin'
import { cn } from '../../lib/utils'
import { TEXT_LINK } from '../legal/LegalText'
import { Button } from '../ui/Button'
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '../ui/Card'

const FINE = 'text-xs text-zinc-500'
const RED_GHOST = 'text-red-400 hover:bg-red-500/10 hover:text-red-300'

function Section({ title, children, footer }: { title: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm text-zinc-400">{children}</CardContent>
      {footer && <CardFooter className="flex-wrap">{footer}</CardFooter>}
    </Card>
  )
}

/** One document with its version and a way to read it: the accept step's row too. */
export function DocRow({ name, meta, to, badge }: { name: string; meta: string; to: string; badge?: ReactNode }) {
  return (
    <div className="flex min-h-14 items-center gap-3 border-b border-zinc-800/60 py-1.5">
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-sm font-medium text-zinc-100">{name}</span>
        <span className="text-xs text-zinc-500">{meta}</span>
      </span>
      {badge}
      <Link to={to} className={cn(TEXT_LINK, 'whitespace-nowrap text-sm')}>
        Read
      </Link>
    </div>
  )
}

/**
 * The account page's four cards, in the order a person reads them: who you are, what
 * you agreed to, your data, deleting (mockup §07). Navigation tier throughout.
 */
export function AccountCards({
  summary,
  exportState,
  onDownload,
  onDelete,
  phone,
}: {
  summary: AccountSummary
  exportState: ExportState
  onDownload: () => void
  onDelete: () => void
  phone: boolean
}) {
  const { user, acceptance } = summary
  const accepted = (version: number | undefined) =>
    acceptance && version ? `Version ${version}, accepted ${formatDate(acceptance.acceptedAt)}` : 'Not accepted yet'
  const memberLine =
    summary.memberOf === 0
      ? null
      : summary.memberOf === 1
        ? 'For the event another person owns that you are a member of, only your membership is included. Export what you need from that event itself.'
        : `For the ${summary.memberOf} events other people own that you are a member of, only your membership is included. Export what you need from those events themselves.`

  return (
    <div className="flex w-full max-w-2xl flex-col gap-4">
      <Section title="Your account">
        <div className="flex items-center gap-3">
          {user.pictureUrl ? (
            <img src={user.pictureUrl} alt="" referrerPolicy="no-referrer" className="h-10 w-10 rounded-full" />
          ) : (
            <span className="h-10 w-10 rounded-full bg-zinc-700" />
          )}
          <span className="flex min-w-0 flex-col">
            <span className="font-medium text-zinc-100">{user.name}</span>
            <span className="truncate">{user.email}</span>
          </span>
        </div>
        <div className="flex flex-col border-t border-zinc-800">
          <div className="flex min-h-10 items-center justify-between gap-3 border-b border-zinc-800/60">
            <span>Signed up</span>
            <span className="text-zinc-100">{formatDate(user.createdAt)}</span>
          </div>
          <div className="flex min-h-10 items-center justify-between gap-3 border-b border-zinc-800/60">
            <span>Signs in with</span>
            <span className="text-zinc-100">Google</span>
          </div>
        </div>
        <p className={FINE}>
          Your name, email address and picture come from your Google account. They update the next time you sign in.
        </p>
      </Section>

      <Section title="Terms">
        <div className="flex flex-col border-t border-zinc-800">
          <DocRow name="Terms of Service" meta={accepted(acceptance?.termsVersion)} to="/terms" />
          <DocRow name="Privacy Policy" meta={accepted(acceptance?.privacyVersion)} to="/privacy" />
        </div>
      </Section>

      <Section
        title="Your data"
        footer={
          <>
            {exportState.status === 'done' && <span className="mr-auto text-xs text-zinc-400">Saved {exportState.name}</span>}
            {exportState.status === 'error' && <span className="mr-auto text-xs text-red-400">{exportState.message}</span>}
            <Button onClick={onDownload} disabled={exportState.status === 'busy'} className={cn('gap-2', phone && 'h-11 w-full')}>
              <Download className="h-4 w-4" />
              {exportState.status === 'busy' ? 'Preparing…' : 'Download my data'}
            </Button>
          </>
        }
      >
        <p>
          Download everything you have put into PatchPlanner as one ZIP file of JSON: your account, the{' '}
          <b className="font-medium text-zinc-100">{plural(summary.events, 'event')}</b> you own and your{' '}
          <b className="font-medium text-zinc-100">{plural(summary.inventories, 'inventory', 'inventories')}</b>.
        </p>
        {memberLine && <p>{memberLine}</p>}
      </Section>

      {summary.canDelete ? (
        <Section
          title="Delete account"
          footer={
            <Button variant="ghost" onClick={onDelete} className={cn(RED_GHOST, phone && 'h-11 w-full')}>
              Delete account…
            </Button>
          }
        >
          <p>{deleteCardSentence(summary)}</p>
        </Section>
      ) : (
        // Absent, not disabled (P7): an admin's account cannot be deleted here, and the
        // card says what to do instead.
        <Section title="Delete account">
          <p>
            You are an admin, and an admin account cannot be deleted, not even by its owner. Revoke admin in the
            database first, and take your email out of <code className="text-zinc-300">PATCHPLANNER_ADMIN_EMAILS</code>, or
            your next sign-in makes you an admin again.
          </p>
        </Section>
      )}
    </div>
  )
}
