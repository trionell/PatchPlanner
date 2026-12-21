import { useState } from 'react'
import { deleteAccount, type AccountSummary } from '../../api/account'
import {
  eventDate,
  memberNames,
  memberSentence,
  ownsSentence,
  selfDeleteLabel,
  sharedSentence,
  unsharedSentence,
} from '../../lib/account'
import type { ExportState } from '../../hooks/useAccountExport'
import { TEXT_LINK } from '../legal/LegalText'
import { ConfirmDialog } from '../ui/ConfirmDialog'

/**
 * Delete your own account (Slice 61). Slice 60's sentences turned to the reader, and
 * unlike the admin's confirm it names every shared event and every person in it: the
 * reader owns them and already sees every name, and deleting takes those people's
 * access too (user's ruling 2026-12-21).
 */
export function DeleteAccountDialog({
  summary,
  onCancel,
  onDownload,
  exportState,
}: {
  summary: AccountSummary
  onCancel: () => void
  onDownload: () => void
  exportState: ExportState
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const confirm = async () => {
    setBusy(true)
    setError(null)
    try {
      const gone = await deleteAccount()
      // A full load, not a route change: every cached query belonged to the account.
      window.location.href = `/login?deleted=${gone.events},${gone.inventories}`
    } catch (e) {
      setBusy(false)
      setError(e instanceof Error ? e.message : 'The account could not be deleted.')
    }
  }

  return (
    <ConfirmDialog
      open
      pinned
      busy={busy}
      title="Delete your account?"
      confirmLabel={selfDeleteLabel(summary)}
      onCancel={onCancel}
      onConfirm={confirm}
    >
      <DeleteAccountText summary={summary} onDownload={onDownload} exportState={exportState} />
      {error && <p className="text-red-400">{error}</p>}
    </ConfirmDialog>
  )
}

/** The confirm's body, apart from the dialog so it renders in a test. */
export function DeleteAccountText({
  summary,
  onDownload,
  exportState = { status: 'idle' },
}: {
  summary: AccountSummary
  onDownload: () => void
  exportState?: ExportState
}) {
  const unshared = unsharedSentence(summary)
  const owns = ownsSentence(summary)
  const shared = sharedSentence(summary)
  const member = memberSentence(summary)
  return (
    <>
      <p>
        This deletes your account, <b className="font-medium text-zinc-100">{summary.user.email}</b>
        {owns ? `, and ${owns}.` : '. It owns no events and no inventories.'}
      </p>
      {shared && (
        <>
          <p>{shared}</p>
          <div className="rounded-[5px] border border-zinc-800 bg-zinc-950/60">
            {summary.sharedEvents.map((event) => (
              <div key={event.id} className="flex flex-col gap-0.5 border-b border-zinc-800/60 px-3 py-2 last:border-b-0">
                <span className="flex justify-between gap-3 font-medium text-zinc-100">
                  {event.name}
                  <span className="flex-none font-normal text-zinc-500">{eventDate(event)}</span>
                </span>
                <span>{memberNames(event)}</span>
              </div>
            ))}
          </div>
          {unshared && <p>{unshared}</p>}
          <p>They are not told. If they need anything from these events, tell them first.</p>
        </>
      )}
      {member && <p>{member}</p>}
      <p>
        You are signed out everywhere, and this cannot be undone.{' '}
        <button
          type="button"
          onClick={onDownload}
          className={TEXT_LINK}
        >
          Download your data first
        </button>{' '}
        if you want a copy.
      </p>
      {/* The dialog stays open while the copy builds, so it says when the copy is done. */}
      {exportState.status === 'busy' && <p className="text-xs">Preparing your data…</p>}
      {exportState.status === 'done' && <p className="text-xs">Saved {exportState.name}</p>}
      {exportState.status === 'error' && <p className="text-xs text-red-400">{exportState.message}</p>}
    </>
  )
}
