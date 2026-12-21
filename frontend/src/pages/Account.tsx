import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { getAccount } from '../api/account'
import { AccountCards } from '../components/account/AccountCards'
import { DeleteAccountDialog } from '../components/account/DeleteAccountDialog'
import { useAccountExport } from '../hooks/useAccountExport'
import { useIsMobile } from '../hooks/useIsMobile'

/**
 * `/account`: a page, not a drawer. A drawer accompanies a surface you are working
 * on (components.md §ui/Dialog), and nothing here accompanies anything.
 */
export function AccountPage() {
  const isMobile = useIsMobile()
  const query = useQuery({ queryKey: ['account'], queryFn: ({ signal }) => getAccount(signal) })
  const download = useAccountExport()
  const [deleting, setDeleting] = useState(false)

  const body = query.data ? (
    <AccountCards
      summary={query.data}
      exportState={download.state}
      onDownload={download.start}
      onDelete={() => setDeleting(true)}
      phone={isMobile}
    />
  ) : query.isError ? (
    <p className="text-sm text-red-400">The account could not be loaded.</p>
  ) : null

  return (
    <>
      {/* On a phone the page scrolls inside the shell's body, which has no panel to do it. */}
      <div className={isMobile ? '-mx-4 -my-4 min-h-0 flex-1 overflow-y-auto px-4 py-4' : undefined}>{body}</div>
      {deleting && query.data && (
        <DeleteAccountDialog
          summary={query.data}
          onCancel={() => setDeleting(false)}
          onDownload={download.start}
          exportState={download.state}
        />
      )}
    </>
  )
}
