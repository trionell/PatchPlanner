import { useMemo, useState, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronRight, List, Plus, Search, X } from 'lucide-react'
import {
  addSignupEmails,
  deleteUser,
  getSignup,
  listAdminUsers,
  listAudit,
  reactivateUser,
  removeSignupEmail,
  setSignupMode,
  suspendUser,
  type AddRefusal,
  type AdminUser,
  type AuditEntry,
  type AuditKind,
  type SignupState,
} from '../api/admin'
import { ApiError } from '../api/client'
import { CondensedListRow } from '../components/mobile/CondensedListRow'
import { MobileSegmented } from '../components/mobile/MobileSegmented'
import { Button } from '../components/ui/Button'
import { ConfirmDialog } from '../components/ui/ConfirmDialog'
import { Dialog } from '../components/ui/Dialog'
import { Input } from '../components/ui/Input'
import { MICRO_LABEL } from '../components/ui/Label'
import { MobilePanel } from '../components/ui/MobilePanel'
import { PatchPanel } from '../components/ui/PatchPanel'
import { Sheet } from '../components/ui/Sheet'
import { NumCell, Pill, SheetCell, SheetHead, SheetHeadCell, SheetRow, SheetTable } from '../components/ui/SheetTable'
import { Tab, TabList, TabPanel, Tabs } from '../components/ui/Tabs'
import { useCurrentUser } from '../hooks/useCurrentUser'
import { useIsMobile } from '../hooks/useIsMobile'
import {
  actorOf,
  dayKey,
  deleteLabel,
  deleteSentences,
  formatDate,
  formatDay,
  formatTime,
  isAdminAction,
  isRefusal,
  kindLabel,
  parseEmails,
  plural,
  subjectOf,
  visibleUsers,
} from '../lib/admin'
import { cn } from '../lib/utils'

type AdminTab = 'users' | 'signup' | 'audit'

/**
 * `/admin` (Slice 60): accounts, the sign-up switch and list, and the audit log, as
 * `ui/Tabs` over panels the way Inventories is built.
 *
 * An admin reads accounts and never what they hold: every number here is a count, and
 * no event or inventory is named anywhere on the page — the server sends none.
 */
export function AdminPage() {
  const isMobile = useIsMobile()
  const [tab, setTab] = useState<AdminTab>('users')
  const [auditEmail, setAuditEmail] = useState('')
  const column = isMobile ? 'flex min-h-0 flex-1 flex-col gap-3 space-y-0' : undefined

  // The open account's hand-off: the log, filtered to that email (patterns.md §2).
  const seeInLog = (email: string) => {
    setAuditEmail(email)
    setTab('audit')
  }

  return (
    <Tabs className={column} defaultValue="users" value={tab} onValueChange={(v) => setTab(v as AdminTab)}>
      <TabList className="flex-none">
        <Tab value="users">Users</Tab>
        <Tab value="signup">Sign-up</Tab>
        <Tab value="audit">Audit log</Tab>
      </TabList>
      <TabPanel className={column} value="users">
        <UsersTab onSeeInLog={seeInLog} />
      </TabPanel>
      <TabPanel className={column} value="signup">
        <SignupTab />
      </TabPanel>
      <TabPanel className={column} value="audit">
        <AuditTab email={auditEmail} onEmail={setAuditEmail} />
      </TabPanel>
    </Tabs>
  )
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong.'
}

/** The panel's verdict, as whole mono phrases — the shape Events' and Inventories' strips have. */
function Strip({ parts, children }: { parts: string[]; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-zinc-800 bg-zinc-950/60 px-3 py-2 text-[11px] text-zinc-400">
      {parts.map((part, index) => (
        <span key={part} className="flex items-center gap-3">
          {index > 0 && <span className="text-zinc-700">·</span>}
          <span className="font-mono tabular-nums">{part}</span>
        </span>
      ))}
      {children && (
        <>
          <span className="flex-1" />
          {children}
        </>
      )}
    </div>
  )
}

// ─── Users ────────────────────────────────────────────────────────────────

function useAccountActions(onNote: (id: number, text: string) => void) {
  const queryClient = useQueryClient()
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['admin'] })
  }
  const suspend = useMutation({
    mutationFn: (user: AdminUser) => suspendUser(user.id),
    onSuccess: (_, user) => {
      onNote(
        user.id,
        user.sessions > 0
          ? `Suspended. ${plural(user.sessions, 'session')} ended, so they are signed out everywhere.`
          : 'Suspended. They had no open session.',
      )
      refresh()
    },
  })
  const reactivate = useMutation({
    mutationFn: (user: AdminUser) => reactivateUser(user.id),
    onSuccess: (_, user) => {
      onNote(user.id, 'Reactivated. They can sign in again.')
      refresh()
    },
  })
  const remove = useMutation({ mutationFn: (user: AdminUser) => deleteUser(user.id), onSuccess: refresh })
  const error = suspend.error ?? reactivate.error ?? remove.error
  return { suspend, reactivate, remove, error }
}

/** Why an admin's row has no actions. The console cannot make or unmake one. */
function adminSentence(user: AdminUser, meId: number | undefined): string {
  return user.id === meId
    ? 'This is you. An admin cannot be suspended or deleted from the console, by anyone.'
    : `${user.name.split(' ')[0] || user.email} is an admin. An admin cannot be suspended or deleted from the console. Admins are named in PATCHPLANNER_ADMIN_EMAILS on the server.`
}

function UsersTab({ onSeeInLog }: { onSeeInLog: (email: string) => void }) {
  const isMobile = useIsMobile()
  const { user: me } = useCurrentUser()
  const usersQuery = useQuery({ queryKey: ['admin', 'users'], queryFn: ({ signal }) => listAdminUsers(signal) })
  const signupQuery = useQuery({ queryKey: ['admin', 'signup'], queryFn: ({ signal }) => getSignup(signal) })
  const [search, setSearch] = useState('')
  const [onlySuspended, setOnlySuspended] = useState(false)
  const [openId, setOpenId] = useState<number | null>(null)
  const [note, setNote] = useState<{ id: number; text: string } | null>(null)
  const [deleting, setDeleting] = useState<AdminUser | null>(null)
  const actions = useAccountActions((id, text) => setNote({ id, text }))

  const users = useMemo(() => usersQuery.data ?? [], [usersQuery.data])
  const visible = useMemo(() => visibleUsers(users, search, onlySuspended), [users, search, onlySuspended])
  const suspended = users.filter((u) => u.status === 'suspended').length
  const admins = users.filter((u) => u.isAdmin).length
  const open = users.find((u) => u.id === openId) ?? null
  const onList = (email: string) => !!signupQuery.data?.emails.some((e) => e.email.toLowerCase() === email.toLowerCase())

  const toggle = (id: number) => {
    setOpenId((current) => (current === id ? null : id))
    setNote(null)
  }

  const confirm = deleting && (
    <ConfirmDialog
      open
      title={`Delete ${deleting.email}?`}
      confirmLabel={deleteLabel(deleting)}
      onCancel={() => setDeleting(null)}
      onConfirm={() => {
        actions.remove.mutate(deleting)
        setDeleting(null)
        setOpenId(null)
      }}
    >
      {deleteSentences(deleting, onList(deleting.email)).map((sentence) => (
        <span key={sentence} className="mb-2 block last:mb-0">
          {sentence}
        </span>
      ))}
    </ConfirmDialog>
  )

  const error = usersQuery.error ?? actions.error
  const strip = (
    <Strip parts={[plural(users.length, 'account'), plural(admins, 'admin'), `${suspended} suspended`]}>
      {/* The strip's one control. Absent when there is nothing it could show. */}
      {suspended > 0 && (
        <Button size="xs" variant={onlySuspended ? 'secondary' : 'ghost'} onClick={() => setOnlySuspended((v) => !v)}>
          {onlySuspended ? 'Show all' : 'Show suspended'}
        </Button>
      )}
    </Strip>
  )

  if (isMobile) {
    return (
      <>
        <MobilePanel
          title="Users"
          search={search}
          onSearch={setSearch}
          searchPlaceholder="Find by email or name"
          strip={
            // On the phone the strip itself is the filter (patterns.md §7b).
            suspended > 0 ? (
              <button
                type="button"
                className="flex min-h-[44px] w-full flex-none items-center gap-2 border-t border-zinc-800 bg-zinc-950/60 px-3 text-left text-xs text-zinc-400"
                onClick={() => setOnlySuspended((v) => !v)}
              >
                <span className="flex-1">
                  {onlySuspended ? (
                    <>
                      Showing <b className="text-zinc-200">{suspended} suspended</b>
                    </>
                  ) : (
                    <>
                      {plural(users.length, 'account')} · <b className="text-zinc-200">{suspended} suspended</b>
                    </>
                  )}
                </span>
                {onlySuspended ? 'Show all' : <ChevronRight className="h-4 w-4" />}
              </button>
            ) : (
              <div className="flex-none border-t border-zinc-800 bg-zinc-950/60 px-3 py-3 text-xs text-zinc-400">{plural(users.length, 'account')} · none suspended</div>
            )
          }
        >
          {error && <p className="px-3 py-3 text-sm text-red-400">{errorText(error)}</p>}
          {usersQuery.isLoading && <p className="px-3 py-3 text-sm text-zinc-400">Loading accounts…</p>}
          {!usersQuery.isLoading && visible.length === 0 && (
            <p className="px-3 py-3 text-sm text-zinc-400">No account matches “{search.trim()}”.</p>
          )}
          {visible.map((u) => (
            <CondensedListRow
              key={u.id}
              className={u.status === 'suspended' ? 'opacity-60' : undefined}
              title={
                <>
                  {u.name || u.email}
                  {u.id === me?.id && <span className="font-normal text-zinc-500"> · you</span>}
                </>
              }
              subtitle={`${u.email} · ${plural(u.events, 'event')}`}
              trailing={
                (u.isAdmin || u.status === 'suspended') && (
                  <>
                    {u.isAdmin && <Pill className="bg-zinc-700 text-zinc-300">admin</Pill>}
                    {u.status === 'suspended' && <Pill className="bg-zinc-700 text-zinc-300">suspended</Pill>}
                  </>
                )
              }
              onClick={() => toggle(u.id)}
            />
          ))}
        </MobilePanel>
        {open && (
          <AccountSheet
            user={open}
            meId={me?.id}
            note={note?.id === open.id ? note.text : null}
            busy={actions.suspend.isPending || actions.reactivate.isPending}
            onClose={() => setOpenId(null)}
            onSeeInLog={() => onSeeInLog(open.email)}
            onSuspend={() => actions.suspend.mutate(open)}
            onReactivate={() => actions.reactivate.mutate(open)}
            onDelete={() => setDeleting(open)}
          />
        )}
        {confirm}
      </>
    )
  }

  return (
    <>
      <PatchPanel
        bar={
          <>
            <span className="mr-1 shrink-0 text-sm font-semibold text-zinc-100">Users</span>
            <SearchField value={search} onChange={setSearch} placeholder="Find by email or name" />
            <span className="flex-1" />
          </>
        }
      >
        {error && <p className="border-b border-zinc-800 px-3 py-2 text-xs text-red-400">{errorText(error)}</p>}
        {usersQuery.isLoading ? (
          <p className="px-5 py-8 text-sm text-zinc-400">Loading accounts…</p>
        ) : visible.length === 0 ? (
          <p className="px-5 py-8 text-sm text-zinc-400">No account matches “{search.trim()}”.</p>
        ) : (
          <SheetTable>
            <SheetHead>
              <tr>
                <SheetHeadCell>Name</SheetHeadCell>
                <SheetHeadCell>Email</SheetHeadCell>
                <SheetHeadCell>Signed up</SheetHeadCell>
                <SheetHeadCell>Last sign-in</SheetHeadCell>
                <SheetHeadCell className="text-right">Events</SheetHeadCell>
                <SheetHeadCell className="text-right">Inventories</SheetHeadCell>
                <SheetHeadCell>Status</SheetHeadCell>
              </tr>
            </SheetHead>
            <tbody>
              {visible.map((u, index) => (
                <AccountRows
                  key={u.id}
                  user={u}
                  striped={index % 2 === 1}
                  open={u.id === openId}
                  isMe={u.id === me?.id}
                  meId={me?.id}
                  note={note?.id === u.id ? note.text : null}
                  busy={actions.suspend.isPending || actions.reactivate.isPending}
                  onToggle={() => toggle(u.id)}
                  onSeeInLog={() => onSeeInLog(u.email)}
                  onSuspend={() => actions.suspend.mutate(u)}
                  onReactivate={() => actions.reactivate.mutate(u)}
                  onDelete={() => setDeleting(u)}
                />
              ))}
            </tbody>
          </SheetTable>
        )}
        {!usersQuery.isLoading && strip}
      </PatchPanel>
      {confirm}
    </>
  )
}

function SearchField({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <div className="relative min-w-[10rem] max-w-xs flex-1">
      <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
      <Input size="sm" className="pl-7" placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  )
}

interface AccountActionProps {
  user: AdminUser
  meId: number | undefined
  note: string | null
  busy: boolean
  onSeeInLog: () => void
  onSuspend: () => void
  onReactivate: () => void
  onDelete: () => void
}

/** The counts the columns leave out. Counts only: nothing here is named. */
function Facts({ user }: { user: AdminUser }) {
  const fact = (children: ReactNode) => <span className="text-zinc-400">{children}</span>
  const b = (text: string | number) => <b className="font-mono font-medium tabular-nums text-zinc-200">{text}</b>
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
      {fact(<>owns {b(plural(user.events, 'event'))}</>)}
      {user.events > 0 &&
        fact(
          <>
            {b(user.sharedEvents)} of them shared with {b(plural(user.sharedWith, 'person', 'people'))}
          </>,
        )}
      {fact(b(plural(user.inventories, 'inventory', 'inventories')))}
      {fact(
        <>
          member of {b(user.memberOf)} other {user.memberOf === 1 ? 'event' : 'events'}
        </>,
      )}
      {fact(<>{b(plural(user.sessions, 'session'))} open</>)}
    </div>
  )
}

/**
 * A sheet row and, when open, the row beneath it (patterns.md §2). This editor has no
 * field: an account is not the admin's to edit, only to suspend, reactivate or delete.
 */
function AccountRows({
  user,
  striped,
  open,
  isMe,
  onToggle,
  ...actions
}: AccountActionProps & { striped: boolean; open: boolean; isMe: boolean; onToggle: () => void }) {
  const suspended = user.status === 'suspended'
  return (
    <>
      <SheetRow striped={striped} open={open} className={cn('cursor-pointer', suspended && 'opacity-60')} onClick={onToggle}>
        <SheetCell className="font-medium text-zinc-100">
          {user.name || '—'}
          {isMe && <span className="ml-1.5 text-[11px] font-normal text-zinc-500">you</span>}
          {user.isAdmin && <Pill className="ml-1.5 bg-zinc-700 text-zinc-300">admin</Pill>}
        </SheetCell>
        <SheetCell>{user.email}</SheetCell>
        <NumCell>{formatDate(user.createdAt)}</NumCell>
        <NumCell>{formatDate(user.lastLoginAt)}</NumCell>
        <NumCell className={cn('text-right', user.events === 0 && 'text-zinc-600')}>{user.events}</NumCell>
        <NumCell className={cn('text-right', user.inventories === 0 && 'text-zinc-600')}>{user.inventories}</NumCell>
        <SheetCell>
          {suspended ? <Pill className="bg-zinc-700 text-zinc-300">suspended</Pill> : <span className="text-zinc-500">active</span>}
        </SheetCell>
      </SheetRow>
      {open && (
        <tr className="border-b border-zinc-800/60">
          <td colSpan={7} className="px-2 pb-2">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-r-md border-l-2 border-amber-500 bg-amber-500/[0.04] px-2.5 py-2">
              <Facts user={user} />
              {actions.note && <span className="text-xs text-amber-300">{actions.note}</span>}
              <Button size="xs" variant="ghost" onClick={actions.onSeeInLog}>
                <List className="mr-1.5 h-3.5 w-3.5" />
                See in audit log
              </Button>
              <span className="flex-1" />
              <RowActions {...actions} user={user} size="xs" />
            </div>
          </td>
        </tr>
      )}
    </>
  )
}

/** Suspend, or Reactivate with Delete kept apart from it; none at all on an admin. */
function RowActions({
  user,
  meId,
  busy,
  onSuspend,
  onReactivate,
  onDelete,
  size,
}: Pick<AccountActionProps, 'user' | 'meId' | 'busy' | 'onSuspend' | 'onReactivate' | 'onDelete'> & { size: 'xs' | 'lg' }) {
  if (user.isAdmin) return <span className="max-w-[60ch] text-xs text-zinc-400">{adminSentence(user, meId)}</span>
  if (user.status === 'active') {
    return (
      <Button size={size} variant="outline" disabled={busy} onClick={onSuspend} className={size === 'lg' ? 'w-full' : undefined}>
        Suspend
      </Button>
    )
  }
  if (size === 'lg') {
    return (
      <Button size="lg" variant="outline" disabled={busy} onClick={onReactivate} className="w-full">
        Reactivate
      </Button>
    )
  }
  return (
    <>
      <Button size="xs" variant="ghost" className="text-red-400 hover:text-red-300" onClick={onDelete}>
        Delete account…
      </Button>
      <span className="w-4" />
      <Button size="xs" variant="outline" disabled={busy} onClick={onReactivate}>
        Reactivate
      </Button>
    </>
  )
}

/** The phone's opened account: the drawer's job (patterns.md §7d), with no footer. */
function AccountSheet({ onClose, ...props }: AccountActionProps & { onClose: () => void }) {
  const { user } = props
  const kv = (heading: string, rows: [string, ReactNode][]) => (
    <div className="space-y-1">
      <span className={MICRO_LABEL}>{heading}</span>
      {rows.map(([k, v]) => (
        <div key={k} className="flex justify-between text-sm">
          <span className="text-zinc-400">{k}</span>
          <span className="font-mono tabular-nums text-zinc-200">{v}</span>
        </div>
      ))}
    </div>
  )
  return (
    <Sheet open onClose={onClose} title={user.name || user.email} subtitle={user.email}>
      <div className="space-y-4">
        {kv('Account', [
          ['Signed up', formatDate(user.createdAt)],
          ['Last sign-in', formatDate(user.lastLoginAt)],
          ['Status', user.status],
          ['Sessions open', user.sessions],
        ])}
        {kv('Owns', [
          ['Events', user.events],
          ['Shared with others', user.events > 0 ? `${user.sharedEvents} · ${plural(user.sharedWith, 'person', 'people')}` : '—'],
          ['Inventories', user.inventories],
        ])}
        {kv('Member of', [["Other people's events", user.memberOf]])}
        <button
          type="button"
          onClick={props.onSeeInLog}
          className="flex min-h-[52px] w-full items-center gap-3 border-y border-zinc-800/60 text-left text-sm text-zinc-200"
        >
          <List className="h-4 w-4 text-zinc-400" />
          <span className="flex-1">See in audit log</span>
          <ChevronRight className="h-4 w-4 text-zinc-500" />
        </button>
        {props.note && <p className="text-sm text-amber-300">{props.note}</p>}
        <RowActions {...props} size="lg" />
        {/* At the foot of the body, where a thumb at rest does not reach it. */}
        {!user.isAdmin && user.status === 'suspended' && (
          <Button size="lg" variant="ghost" className="w-full text-red-400 hover:text-red-300" onClick={props.onDelete}>
            Delete account…
          </Button>
        )}
      </div>
    </Sheet>
  )
}

// ─── Sign-up ──────────────────────────────────────────────────────────────

function SignupTab() {
  const isMobile = useIsMobile()
  const queryClient = useQueryClient()
  const signupQuery = useQuery({ queryKey: ['admin', 'signup'], queryFn: ({ signal }) => getSignup(signal) })
  const usersQuery = useQuery({ queryKey: ['admin', 'users'], queryFn: ({ signal }) => listAdminUsers(signal) })
  const [adding, setAdding] = useState(false)
  const [draft, setDraft] = useState('')
  const [addError, setAddError] = useState('')
  const [confirmOpen, setConfirmOpen] = useState(false)
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['admin'] })

  const mode = useMutation({ mutationFn: setSignupMode, onSuccess: refresh })
  const remove = useMutation({ mutationFn: removeSignupEmail, onSuccess: refresh })
  const add = useMutation({
    mutationFn: addSignupEmails,
    onSuccess: () => {
      setAdding(false)
      setDraft('')
      setAddError('')
      refresh()
    },
    onError: (error) => {
      const refusal = error instanceof ApiError ? (error.body as AddRefusal | undefined) : undefined
      if (refusal?.invalid || refusal?.duplicate) {
        setAddError(
          [
            refusal.invalid.length ? `Not an email: ${refusal.invalid.join(', ')}.` : '',
            refusal.duplicate.length ? `Already on the list: ${refusal.duplicate.join(', ')}.` : '',
          ]
            .filter(Boolean)
            .join(' '),
        )
      } else {
        setAddError(errorText(error))
      }
    },
  })

  const state: SignupState | undefined = signupQuery.data
  const emails = state?.emails ?? []
  const accounts = new Map((usersQuery.data ?? []).map((u) => [u.email.toLowerCase(), u]))
  const withAccount = emails.filter((e) => accounts.has(e.email.toLowerCase())).length
  const parsed = parseEmails(draft)

  const submit = () => {
    if (parsed.length === 0) {
      setAddError('Type at least one email.')
      return
    }
    add.mutate(parsed)
  }
  const cancelAdd = () => {
    setAdding(false)
    setDraft('')
    setAddError('')
  }

  const note = state && (
    <div className="flex flex-wrap items-center gap-3 border-b border-zinc-800 px-3 py-3">
      <p className="min-w-0 flex-1 text-sm text-zinc-400">
        {state.mode === 'closed' ? (
          <>
            <b className="font-semibold text-zinc-100">Sign-up is closed.</b> A Google account can make a PatchPlanner
            account only if its email is on this list. Accounts that exist keep signing in, and admins always can.
          </>
        ) : (
          <>
            <b className="font-semibold text-zinc-100">Sign-up is open.</b> Anyone with a Google account can make one.
            The list is kept, and decides again once you close sign-up.
          </>
        )}
      </p>
      <Button
        size={isMobile ? 'lg' : 'xs'}
        variant="outline"
        className={isMobile ? 'w-full' : undefined}
        disabled={mode.isPending}
        onClick={() => (state.mode === 'closed' ? setConfirmOpen(true) : mode.mutate('closed'))}
      >
        {state.mode === 'closed' ? 'Open sign-up…' : 'Close sign-up'}
      </Button>
    </div>
  )

  const adder = adding && (
    <div className="border-b border-zinc-800 px-3 py-2">
      <div className="flex flex-wrap items-end gap-2 rounded-r-md border-l-2 border-amber-500 bg-amber-500/[0.04] px-2.5 py-2">
        <label className="min-w-40 flex-1 space-y-1">
          <span className={MICRO_LABEL}>Emails</span>
          <Input
            autoFocus
            size={isMobile ? 'md' : 'sm'}
            placeholder="One or more, by comma, space or line"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') submit()
              if (e.key === 'Escape') cancelAdd()
            }}
          />
        </label>
        <div className={cn('ml-auto flex gap-2', isMobile && 'w-full')}>
          {!isMobile && (
            <Button size="xs" variant="ghost" onClick={cancelAdd}>
              Cancel
            </Button>
          )}
          <Button size={isMobile ? 'lg' : 'xs'} className={isMobile ? 'w-full' : undefined} disabled={add.isPending} onClick={submit}>
            {parsed.length > 1 ? `Add ${parsed.length} emails` : 'Add email'}
          </Button>
        </div>
        {addError && <p className="w-full text-xs text-red-400">{addError}</p>}
      </div>
    </div>
  )

  const openDialog = (
    <Dialog
      open={confirmOpen}
      onClose={() => setConfirmOpen(false)}
      title="Open sign-up?"
      className="max-w-md"
      footer={
        <>
          <Button variant="ghost" onClick={() => setConfirmOpen(false)}>
            Cancel
          </Button>
          <Button
            onClick={() => {
              mode.mutate('open')
              setConfirmOpen(false)
            }}
          >
            Open sign-up
          </Button>
        </>
      }
    >
      <div className="space-y-2 text-sm text-zinc-400">
        <p>Anyone with a Google account will be able to make a PatchPlanner account.</p>
        <p>Accounts made while sign-up is open stay when you close it. The list is kept, and decides again once sign-up is closed.</p>
      </div>
    </Dialog>
  )

  const error = signupQuery.error ?? mode.error ?? remove.error
  const stripParts = [
    `${plural(emails.length, 'email')} on the list`,
    `${withAccount} have an account`,
    ...(state?.mode === 'open' ? ['not read while sign-up is open'] : []),
  ]
  const removeLabel = (email: string) => `Remove ${email}`

  if (isMobile) {
    return (
      <>
        <MobilePanel
          title="Sign-up"
          primaryAction={
            adding ? (
              <button aria-label="Cancel" className="flex h-11 w-11 items-center justify-center rounded-md text-zinc-300" onClick={cancelAdd} type="button">
                <X className="h-5 w-5" />
              </button>
            ) : (
              <button
                aria-label="Add emails"
                className="flex h-11 w-11 items-center justify-center rounded-md bg-amber-500 text-zinc-950"
                onClick={() => setAdding(true)}
                type="button"
              >
                <Plus className="h-5 w-5" />
              </button>
            )
          }
          strip={<div className="flex-none border-t border-zinc-800 bg-zinc-950/60 px-3 py-3 text-xs text-zinc-400">{plural(emails.length, 'email')} · {withAccount} have an account</div>}
        >
          {error && <p className="px-3 py-3 text-sm text-red-400">{errorText(error)}</p>}
          {note}
          {adder}
          {emails.map((e) => (
            <CondensedListRow
              key={e.email}
              title={e.email}
              subtitle={`${accounts.has(e.email.toLowerCase()) ? 'has an account' : 'no account yet'} · added ${formatDate(e.addedAt)}${e.addedBy ? '' : ' by server'}`}
              trailing={
                <button
                  type="button"
                  aria-label={removeLabel(e.email)}
                  className="-mr-3 flex h-11 w-11 items-center justify-center text-zinc-400"
                  onClick={() => remove.mutate(e.email)}
                >
                  <X className="h-4 w-4" />
                </button>
              }
            />
          ))}
        </MobilePanel>
        {openDialog}
      </>
    )
  }

  return (
    <>
      <PatchPanel
        bar={
          <>
            <span className="mr-1 shrink-0 text-sm font-semibold text-zinc-100">Sign-up</span>
            <span className="flex-1" />
            {!adding && (
              <Button size="xs" onClick={() => setAdding(true)}>
                <Plus className="mr-1.5 h-3.5 w-3.5" />
                Email
              </Button>
            )}
          </>
        }
      >
        {error && <p className="border-b border-zinc-800 px-3 py-2 text-xs text-red-400">{errorText(error)}</p>}
        {note}
        {adder}
        <SheetTable>
          <SheetHead>
            <tr>
              <SheetHeadCell>Email</SheetHeadCell>
              <SheetHeadCell>Added</SheetHeadCell>
              <SheetHeadCell>Added by</SheetHeadCell>
              <SheetHeadCell>Account</SheetHeadCell>
              <SheetHeadCell />
            </tr>
          </SheetHead>
          <tbody>
            {emails.map((e, index) => {
              const account = accounts.get(e.email.toLowerCase())
              return (
                <SheetRow key={e.email} striped={index % 2 === 1}>
                  <SheetCell className="font-medium text-zinc-100">{e.email}</SheetCell>
                  <NumCell>{formatDate(e.addedAt)}</NumCell>
                  <SheetCell>{e.addedBy || <span className="text-zinc-500">server</span>}</SheetCell>
                  <SheetCell>
                    {account ? (
                      <span className="text-zinc-500">signed up {formatDate(account.createdAt)}</span>
                    ) : (
                      <span className="text-zinc-600">no account yet</span>
                    )}
                  </SheetCell>
                  <SheetCell className="w-8 text-right">
                    <button
                      type="button"
                      aria-label={removeLabel(e.email)}
                      className="rounded p-1 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-100"
                      onClick={() => remove.mutate(e.email)}
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </SheetCell>
                </SheetRow>
              )
            })}
          </tbody>
        </SheetTable>
        <Strip parts={stripParts} />
      </PatchPanel>
      {openDialog}
    </>
  )
}

// ─── Audit log ────────────────────────────────────────────────────────────

const KIND_OPTIONS = [
  { value: 'all', label: 'All' },
  { value: 'admin', label: 'Admin actions' },
  { value: 'signin', label: 'Sign-ins' },
] as const

function AuditTab({ email, onEmail }: { email: string; onEmail: (email: string) => void }) {
  const isMobile = useIsMobile()
  const [kind, setKind] = useState<AuditKind>('all')
  const query = useQuery({
    queryKey: ['admin', 'audit', kind, email.trim().toLowerCase()],
    queryFn: ({ signal }) => listAudit(kind, email, signal),
  })
  const rows = useMemo(() => query.data ?? [], [query.data])
  const filtered = kind !== 'all' || email.trim() !== ''
  const stripParts = [plural(rows.length, 'line'), 'newest first', ...(filtered ? ['filtered'] : [])]

  // A day heading wherever the viewer's day changes, so the row needs only the time.
  const grouped = useMemo(() => {
    const out: { day: string; label: string; entries: AuditEntry[] }[] = []
    for (const entry of rows) {
      const day = dayKey(entry.at)
      if (out.length === 0 || out[out.length - 1].day !== day) out.push({ day, label: formatDay(entry.at), entries: [] })
      out[out.length - 1].entries.push(entry)
    }
    return out
  }, [rows])

  const emailLink = (party: { label: string; email?: string }) =>
    party.email ? (
      <button type="button" className="text-left hover:text-amber-300 hover:underline" onClick={() => onEmail(party.email!)}>
        {party.label}
      </button>
    ) : (
      <span className="text-zinc-500">{party.label}</span>
    )

  if (isMobile) {
    return (
      <MobilePanel
        title="Audit log"
        search={email}
        onSearch={onEmail}
        searchPlaceholder="Filter by email"
        actions={<MobileSegmented label="Kind" value={kind} onChange={setKind} options={KIND_OPTIONS} />}
        strip={<div className="flex-none border-t border-zinc-800 bg-zinc-950/60 px-3 py-3 text-xs text-zinc-400">{stripParts.join(' · ')}</div>}
      >
        {query.error && <p className="px-3 py-3 text-sm text-red-400">{errorText(query.error)}</p>}
        {!query.isLoading && rows.length === 0 && <p className="px-3 py-3 text-sm text-zinc-400">No line matches.</p>}
        {grouped.map((group) => (
          <div key={group.day}>
            <div className="border-b border-zinc-800/60 bg-zinc-950/60 px-3 py-1.5">
              <span className={MICRO_LABEL}>{group.label}</span>
            </div>
            {group.entries.map((entry) => {
              const admin = isAdminAction(entry.kind)
              const actor = actorOf(entry)
              const subject = subjectOf(entry)
              const about = admin ? subject?.label : actor.label
              const by = admin ? (actor.label === 'server' ? 'server' : `by ${actor.label}`) : ''
              return (
                <CondensedListRow
                  key={entry.id}
                  title={
                    <span className={admin ? undefined : 'font-normal text-zinc-300'}>
                      {kindLabel(entry.kind)} {about && <i className="not-italic text-zinc-400">{about}</i>}
                    </span>
                  }
                  subtitle={[formatTime(entry.at), by, entry.ip].filter(Boolean).join(' · ')}
                />
              )
            })}
          </div>
        ))}
      </MobilePanel>
    )
  }

  return (
    <PatchPanel
      bar={
        <>
          <span className="mr-1 shrink-0 text-sm font-semibold text-zinc-100">Audit log</span>
          <div className="inline-flex gap-0.5 rounded-md border border-zinc-700 bg-zinc-900 p-0.5">
            {KIND_OPTIONS.map((option) => (
              <Button
                key={option.value}
                size="xs"
                aria-pressed={kind === option.value}
                variant={kind === option.value ? 'default' : 'ghost'}
                onClick={() => setKind(option.value)}
              >
                {option.label}
              </Button>
            ))}
          </div>
          <SearchField value={email} onChange={onEmail} placeholder="Filter by email" />
          {email && (
            <Button size="xs" variant="ghost" onClick={() => onEmail('')}>
              Clear
            </Button>
          )}
          <span className="flex-1" />
        </>
      }
    >
      {query.error && <p className="border-b border-zinc-800 px-3 py-2 text-xs text-red-400">{errorText(query.error)}</p>}
      {query.isLoading ? (
        <p className="px-5 py-8 text-sm text-zinc-400">Loading the log…</p>
      ) : rows.length === 0 ? (
        <p className="px-5 py-8 text-sm text-zinc-400">No line matches.</p>
      ) : (
        <SheetTable>
          <SheetHead>
            <tr>
              <SheetHeadCell className="w-16">Time</SheetHeadCell>
              <SheetHeadCell>Who</SheetHeadCell>
              <SheetHeadCell>What</SheetHeadCell>
              <SheetHeadCell>Account</SheetHeadCell>
              <SheetHeadCell>IP</SheetHeadCell>
            </tr>
          </SheetHead>
          {grouped.map((group) => (
            <tbody key={group.day}>
              <tr className="border-b border-zinc-800/60 bg-zinc-950/60">
                <td colSpan={5} className="px-2 py-1.5">
                  <span className={MICRO_LABEL}>{group.label}</span>
                </td>
              </tr>
              {group.entries.map((entry) => {
                // An admin act is few and each matters; a sign-in is one of hundreds.
                // The Account column says which is which as well as the ink (P4).
                const admin = isAdminAction(entry.kind)
                const subject = subjectOf(entry)
                return (
                  <SheetRow key={entry.id}>
                    <NumCell>{formatTime(entry.at)}</NumCell>
                    <SheetCell className={admin ? 'text-zinc-100' : 'text-zinc-400'}>{emailLink(actorOf(entry))}</SheetCell>
                    <SheetCell
                      className={cn(
                        admin ? 'font-medium text-zinc-100' : 'text-zinc-400',
                        isRefusal(entry.kind) && 'text-red-300',
                      )}
                    >
                      {kindLabel(entry.kind)}
                    </SheetCell>
                    <SheetCell className="text-zinc-300">{subject ? emailLink(subject) : <span className="text-zinc-600">—</span>}</SheetCell>
                    <NumCell>{entry.ip || <span className="text-zinc-600">—</span>}</NumCell>
                  </SheetRow>
                )
              })}
            </tbody>
          ))}
        </SheetTable>
      )}
      <Strip parts={stripParts} />
    </PatchPanel>
  )
}
