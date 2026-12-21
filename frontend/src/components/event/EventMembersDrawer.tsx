import { useMemo, useState, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Trash2 } from 'lucide-react'
import { useNavigate } from 'react-router'
import { inviteMember, leaveEvent, listMembers, removeMember, transferOwnership, updateMemberRole } from '../../api/eventMembers'
import { createInvite, listInvites, revokeInvite, type NewInvite } from '../../api/invites'
import { listUsers } from '../../api/users'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { useIsMobile } from '../../hooks/useIsMobile'
import { firstName, inviteSpecs, isEmailAddress } from '../../lib/invites'
import { cn } from '../../lib/utils'
import type { EventMember, Invite, InviteCreated } from '../../types'
import { Button } from '../ui/Button'
import { ConfirmDialog } from '../ui/ConfirmDialog'
import { Dialog } from '../ui/Dialog'
import { Drawer } from '../ui/Drawer'
import { DrawerSection, FieldStack, FormActions, GearCard, GearForm, GearSpecs } from '../ui/GearList'
import { Input } from '../ui/Input'
import { MicroLabel } from '../ui/Label'
import { Pill } from '../ui/SheetTable'
import { Select } from '../ui/Select'

interface EventMembersDrawerProps {
  eventId: number
  /** For the leave and handover sentences, which name what is being left or handed on. */
  eventName?: string
  /** The catalog the event uses, which a handover copies for the new owner. */
  inventoryName?: string
  open: boolean
  onClose: () => void
  /**
   * A viewer sees the list and no control that would change it.
   *
   * This used to be defense in depth behind a hidden trigger — the *Invite*
   * button was gated, and this flag caught the case where the surface was somehow
   * reached anyway. **It is now the only client-side gate there is** (Slice 38):
   * the door is an Overview row open to every role, because who can see an event
   * is worth knowing whether or not you can change it. So the prop is passed
   * explicitly at the mount, and what a viewer may not do is decided here rather
   * than by whether they can find the way in.
   *
   * The server has refused a viewer's writes throughout, and still does — and
   * since Slice 62 it refuses a viewer the list of links too.
   */
  readOnly?: boolean
}

type Role = 'contributor' | 'viewer'

const ROLE_OPTIONS = [
  { label: 'Contributor', value: 'contributor' },
  { label: 'Viewer', value: 'viewer' },
]

const ROLE_WORD: Record<EventMember['role'], string> = {
  owner: 'Owner',
  contributor: 'Contributor',
  viewer: 'Viewer',
}

const EXPIRY_OPTIONS = [
  { value: '1', label: '1 day' },
  { value: '7', label: '7 days' },
  { value: '30', label: '30 days' },
] as const

const USE_OPTIONS = [
  { value: 'once', label: 'Once' },
  { value: 'expiry', label: 'Until it expires' },
] as const

const LINK_DEFAULTS = { role: 'contributor' as Role, expires: '7' as '1' | '7' | '30', uses: 'once' as 'once' | 'expiry', email: '' }

/**
 * Who can see this event, and — for an owner or a contributor — the two ways to
 * add someone (Slice 38; links and the handover, Slice 62).
 *
 * **It is a `Drawer`, and it was a `Dialog` since Slice 15.** That is the whole
 * reason a phone could not reach it: a `Dialog` stays centred at every width, so
 * it has no phone form, while `ui/Drawer` *is* `ui/Sheet` below 768 px. One call
 * site therefore serves both widths.
 *
 * `components.md` §`ui/Dialog` states the test it is filed under: **a `Dialog`
 * interrupts, a `Drawer` accompanies.** The three things here that interrupt —
 * removing someone, leaving, and handing the event on — are dialogs for exactly
 * the reason this is not.
 *
 * Two sections, two add controls, one form open at a time (mockup §01): with a
 * picker and a link both on offer, two always-open forms would make the drawer
 * mostly form.
 */
export function EventMembersDrawer({ eventId, eventName, inventoryName, open, onClose, readOnly = false }: EventMembersDrawerProps) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const isMobile = useIsMobile()
  const { user } = useCurrentUser()
  const membersQuery = useQuery({ queryKey: ['event-members', eventId], queryFn: () => listMembers(eventId), enabled: open })
  // Not for a viewer: these feed the two add forms, which a viewer never sees,
  // and the server refuses a viewer the links outright.
  const usersQuery = useQuery({ queryKey: ['users'], queryFn: listUsers, enabled: open && !readOnly })
  const invitesQuery = useQuery({ queryKey: ['event-invites', eventId], queryFn: () => listInvites(eventId), enabled: open && !readOnly })

  const [form, setForm] = useState<'add' | 'link' | null>(null)
  const [addUserId, setAddUserId] = useState<number | ''>('')
  const [addRole, setAddRole] = useState<Role>('contributor')
  const [link, setLink] = useState(LINK_DEFAULTS)
  const [linkError, setLinkError] = useState<string | null>(null)
  // The one response that carries a link's address. Held until the drawer
  // closes, and never fetched again: the server keeps only a hash (mockup §02).
  const [made, setMade] = useState<InviteCreated | null>(null)
  const [copied, setCopied] = useState(false)
  const [pendingRemoval, setPendingRemoval] = useState<EventMember | null>(null)
  const [leaving, setLeaving] = useState(false)
  const [handover, setHandover] = useState<EventMember | null>(null)

  const close = () => {
    setForm(null)
    setMade(null)
    setCopied(false)
    onClose()
  }

  const invalidateMembers = () => queryClient.invalidateQueries({ queryKey: ['event-members', eventId] })
  const invalidateInvites = () => queryClient.invalidateQueries({ queryKey: ['event-invites', eventId] })

  const addM = useMutation({
    mutationFn: () => inviteMember(eventId, Number(addUserId), addRole),
    // `onSettled`, not `onSuccess`: an add fails when the picker is stale, and a
    // stale picker that stays stale offers the same failure again.
    onSettled: invalidateMembers,
    onSuccess: () => {
      setAddUserId('')
      setForm(null)
    },
  })
  const createM = useMutation({
    mutationFn: (invite: NewInvite) => createInvite(eventId, invite),
    onSuccess: (created) => {
      setMade(created)
      setCopied(false)
      setForm(null)
      invalidateInvites()
    },
    onError: (e) => setLinkError(e instanceof Error ? e.message : 'Could not make the link.'),
  })
  const revokeM = useMutation({
    mutationFn: (inviteId: number) => revokeInvite(eventId, inviteId),
    onSuccess: (_, inviteId) => {
      if (made?.id === inviteId) setMade(null)
      invalidateInvites()
    },
  })
  const updateRoleM = useMutation({
    mutationFn: ({ userId, role }: { userId: number; role: Role }) => updateMemberRole(eventId, userId, role),
    onSuccess: invalidateMembers,
  })
  const removeM = useMutation({
    mutationFn: (userId: number) => removeMember(eventId, userId),
    onSuccess: () => {
      invalidateMembers()
      setPendingRemoval(null)
    },
  })
  const leaveM = useMutation({
    mutationFn: () => leaveEvent(eventId),
    onSuccess: async () => {
      setLeaving(false)
      close()
      await queryClient.invalidateQueries({ queryKey: ['events'] })
      navigate('/events')
    },
  })
  const handoverM = useMutation({
    mutationFn: (userId: number) => transferOwnership(eventId, userId),
    onSuccess: () => {
      setHandover(null)
      invalidateMembers()
      // The event now reads a copy of the catalog, owned by someone else.
      queryClient.invalidateQueries({ queryKey: ['event-inventory', eventId] })
      queryClient.invalidateQueries({ queryKey: ['inventories'] })
      queryClient.invalidateQueries({ queryKey: ['events'] })
    },
  })

  const members = membersQuery.data ?? []
  const myRole = members.find((m) => m.userId === user?.id)?.role
  const isOwner = myRole === 'owner'
  const invites = invitesQuery.data ?? []
  const availableUsers = useMemo(() => {
    const memberIds = new Set((membersQuery.data ?? []).map((m) => m.userId))
    return (usersQuery.data ?? []).filter((u) => !memberIds.has(u.id))
  }, [membersQuery.data, usersQuery.data])

  const openForm = (which: 'add' | 'link') => {
    setForm(which)
    if (which === 'add') {
      setAddUserId('')
      setAddRole('contributor')
      addM.reset()
    } else {
      setLink(LINK_DEFAULTS)
      setLinkError(null)
    }
  }

  const submitLink = () => {
    const email = link.email.trim()
    if (email && !isEmailAddress(email)) {
      setLinkError('That is not an email address. Leave it empty for anyone with the link.')
      return
    }
    setLinkError(null)
    createM.mutate({ role: link.role, expiresDays: Number(link.expires) as 1 | 7 | 30, singleUse: link.uses === 'once', lockedEmail: email })
  }

  const copy = () => {
    if (!made) return
    // A browser that refuses the clipboard still has the address as selectable
    // text beside the button.
    void navigator.clipboard?.writeText(made.url).catch(() => {})
    setCopied(true)
  }

  const now = new Date()
  // The new link sits first, in the accent tint, until the drawer closes.
  const orderedInvites = made ? [...invites].sort((a, b) => Number(b.id === made.id) - Number(a.id === made.id)) : invites

  const addControl = (label: string, onClick: () => void) => (
    <Button size="xs" variant="outline" onClick={onClick} className={cn(isMobile && 'h-11 px-3')}>
      <Plus className="mr-1 h-3.5 w-3.5" />
      {label}
    </Button>
  )

  return (
    <>
      <Drawer
        info={
          <>
            <p>
              A <strong className="font-medium text-zinc-300">contributor</strong> can change everything in this
              event. A <strong className="font-medium text-zinc-300">viewer</strong> can read it and change
              nothing.
            </p>
            <p className="mt-2">
              A link lets anyone who has it join, unless you lock it to one email. PatchPlanner sends nothing: you
              copy the link and send it yourself.
            </p>
            <p className="mt-2">To leave an event you own, make someone else the owner first.</p>
          </>
        }
        noteId="event-access"
        onClose={close}
        open={open}
        subtitle="Everyone here can open this event"
        title="Who has access"
        width="narrow"
      >
        <DrawerSection
          action={!readOnly && form !== 'add' && addControl('Add', () => openForm('add'))}
          count={members.length}
          label="People"
        >
          {form === 'add' && (
            <AddForm
              availableUsers={availableUsers}
              busy={addM.isPending}
              error={addM.error instanceof Error ? addM.error.message : null}
              isMobile={isMobile}
              onCancel={() => setForm(null)}
              onMakeLink={() => openForm('link')}
              onRoleChange={setAddRole}
              onSubmit={() => addM.mutate()}
              onUserChange={setAddUserId}
              role={addRole}
              userId={addUserId}
            />
          )}
          <div className="flex flex-col gap-1.5">
            {members.map((member) => (
              <MemberCard
                canHandOver={isOwner}
                isMobile={isMobile}
                isYou={member.userId === user?.id}
                key={member.userId}
                member={member}
                onHandOver={() => setHandover(member)}
                onRemove={() => setPendingRemoval(member)}
                onRoleChange={(role) => updateRoleM.mutate({ userId: member.userId, role })}
                readOnly={readOnly}
              />
            ))}
          </div>
        </DrawerSection>

        {/* Absent for a viewer, never disabled — P7. A link is a key to the event,
            and someone who cannot add anyone must not be able to pass one on. */}
        {!readOnly && (
          <DrawerSection
            action={form !== 'link' && addControl('Link', () => openForm('link'))}
            count={invites.length}
            label="Invite links"
          >
            {form === 'link' && (
              <LinkForm
                busy={createM.isPending}
                error={linkError}
                isMobile={isMobile}
                onCancel={() => setForm(null)}
                onChange={(patch) => {
                  setLink((current) => ({ ...current, ...patch }))
                  if (patch.email !== undefined) setLinkError(null)
                }}
                onSubmit={submitLink}
                value={link}
              />
            )}
            {orderedInvites.length === 0
              ? form !== 'link' && (
                  <p className="text-sm text-zinc-500">No live links. A link lets in someone who has never signed in.</p>
                )
              : (
                  <div className="flex flex-col gap-1.5">
                    {orderedInvites.map((invite) => (
                      <InviteCard
                        copied={copied}
                        invite={invite}
                        isMobile={isMobile}
                        key={invite.id}
                        made={made?.id === invite.id ? made : null}
                        myId={user?.id}
                        now={now}
                        onCopy={copy}
                        onRevoke={() => revokeM.mutate(invite.id)}
                      />
                    ))}
                  </div>
                )}
            {revokeM.error && (
              <p className="text-sm text-red-400">{revokeM.error instanceof Error ? revokeM.error.message : 'Could not revoke.'}</p>
            )}
          </DrawerSection>
        )}

        {/* At the foot, where a delete sits in a sheet (patterns.md §7d). Absent for
            the owner, never disabled (P7); the `i` note says how an owner leaves. */}
        {myRole && myRole !== 'owner' && (
          <div className="border-t border-zinc-800 pt-3">
            <Button
              className={cn('text-red-400 hover:bg-red-500/10 hover:text-red-300', isMobile ? 'h-11 w-full' : 'h-8 px-3 text-xs')}
              onClick={() => setLeaving(true)}
              size="sm"
              variant="ghost"
            >
              Leave this event…
            </Button>
          </div>
        )}
      </Drawer>

      {/*
        The removal confirm. Removing was a bare icon that fired on click — the
        smallest target here performing the only irreversible act on it.
      */}
      <ConfirmDialog
        confirmLabel="Remove"
        onCancel={() => setPendingRemoval(null)}
        onConfirm={() => pendingRemoval && removeM.mutate(pendingRemoval.userId)}
        open={pendingRemoval != null}
        title="Remove access"
      >
        <strong className="font-medium text-zinc-200">{pendingRemoval?.name}</strong> loses access to this event
        immediately. Nothing already changed is undone, and you can invite them again.
      </ConfirmDialog>

      {/* Leaving is removing yourself, so it takes the confirm removing already
          has — and says how to come back, since only another member can undo it. */}
      <ConfirmDialog
        busy={leaveM.isPending}
        confirmLabel="Leave event"
        onCancel={() => setLeaving(false)}
        onConfirm={() => leaveM.mutate()}
        open={leaving}
        title="Leave this event"
      >
        You lose access to <strong className="font-medium text-zinc-200">{eventName ?? 'this event'}</strong> at
        once. Nothing you changed in it is undone. To come back, you need a new link from someone who is still on it.
        {leaveM.error && <span className="mt-2 block text-red-400">{leaveM.error instanceof Error ? leaveM.error.message : 'Could not leave.'}</span>}
      </ConfirmDialog>

      {handover && (
        <HandoverDialog
          busy={handoverM.isPending}
          error={handoverM.error instanceof Error ? handoverM.error.message : null}
          eventName={eventName}
          inventoryName={inventoryName}
          isMobile={isMobile}
          member={handover}
          onCancel={() => {
            setHandover(null)
            handoverM.reset()
          }}
          onConfirm={() => handoverM.mutate(handover.userId)}
        />
      )}
    </>
  )
}

/**
 * Two or three short answers, all visible at once (mockup §02): a trough built
 * like the desk selector. Full width on a phone, with 42 px segments.
 */
function Trough<T extends string>({
  label,
  options,
  value,
  onChange,
  isMobile,
}: {
  label: string
  options: readonly { value: T; label: string }[]
  value: T
  onChange: (value: T) => void
  isMobile: boolean
}) {
  return (
    <div aria-label={label} className={cn('rounded-md border border-zinc-700 bg-zinc-900 p-0.5', isMobile ? 'flex w-full' : 'inline-flex')} role="group">
      {options.map((option) => (
        <Button
          aria-pressed={option.value === value}
          className={cn(isMobile ? 'h-[42px] flex-1 text-sm' : 'h-6 px-2 text-xs')}
          key={option.value}
          onClick={() => onChange(option.value)}
          size="sm"
          type="button"
          variant={option.value === value ? 'default' : 'ghost'}
        >
          {option.label}
        </Button>
      ))}
    </div>
  )
}

/** A label above a control that is not a form field, so not a `<label>`. */
function TroughField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <MicroLabel>{label}</MicroLabel>
      {children}
    </div>
  )
}

/** The form's answers: on a phone they stack, the confirm on top, nearest the thumb. */
function Answers({ isMobile, children }: { isMobile: boolean; children: ReactNode }) {
  return isMobile ? <div className="flex w-full flex-col-reverse gap-2">{children}</div> : <FormActions>{children}</FormActions>
}

export function AddForm({
  availableUsers,
  userId,
  role,
  busy,
  error,
  isMobile,
  onUserChange,
  onRoleChange,
  onSubmit,
  onCancel,
  onMakeLink,
}: {
  availableUsers: { id: number; name: string; email: string }[]
  userId: number | ''
  role: Role
  busy: boolean
  error: string | null
  isMobile: boolean
  onUserChange: (id: number | '') => void
  onRoleChange: (role: Role) => void
  onSubmit: () => void
  onCancel: () => void
  onMakeLink: () => void
}) {
  const buttonClass = isMobile ? 'h-10 w-full' : 'h-8 px-3 text-xs'
  if (availableUsers.length === 0) {
    // A state, not a rule — it stops being true the moment you share another
    // event with someone — so it stands where the picker stood, and offers the
    // other way in.
    return (
      <GearForm>
        <p className="w-full text-sm text-zinc-400">
          Everyone you share another event with is already on this one. To bring in someone new, make a link.
        </p>
        <Answers isMobile={isMobile}>
          <Button className={buttonClass} onClick={onCancel} size="sm" variant="ghost">
            Cancel
          </Button>
          <Button className={buttonClass} onClick={onMakeLink} size="sm">
            Make a link
          </Button>
        </Answers>
      </GearForm>
    )
  }
  return (
    <GearForm>
      <FieldStack label="Person" width={isMobile ? 'full' : 'grow'}>
        <Select
          onChange={(e) => onUserChange(e.target.value ? Number(e.target.value) : '')}
          options={[
            { label: 'Choose someone you work with…', value: '' },
            ...availableUsers.map((u) => ({ label: `${u.name} (${u.email})`, value: u.id })),
          ]}
          size={isMobile ? 'md' : 'sm'}
          value={userId}
        />
      </FieldStack>
      <TroughField label="Role">
        <Trough isMobile={isMobile} label="Role" onChange={onRoleChange} options={ROLE_OPTIONS as { value: Role; label: string }[]} value={role} />
      </TroughField>
      {error && <p className="w-full text-sm text-red-400">{error}</p>}
      <Answers isMobile={isMobile}>
        <Button className={buttonClass} onClick={onCancel} size="sm" variant="ghost">
          Cancel
        </Button>
        <Button className={buttonClass} disabled={!userId || busy} onClick={onSubmit} size="sm">
          Add
        </Button>
      </Answers>
    </GearForm>
  )
}

export function LinkForm({
  value,
  busy,
  error,
  isMobile,
  onChange,
  onSubmit,
  onCancel,
}: {
  value: typeof LINK_DEFAULTS
  busy: boolean
  error: string | null
  isMobile: boolean
  onChange: (patch: Partial<typeof LINK_DEFAULTS>) => void
  onSubmit: () => void
  onCancel: () => void
}) {
  const buttonClass = isMobile ? 'h-10 w-full' : 'h-8 px-3 text-xs'
  return (
    <GearForm>
      <div className={cn('flex gap-2', isMobile ? 'w-full flex-col' : 'flex-wrap items-end')}>
        <TroughField label="Role">
          <Trough isMobile={isMobile} label="Role" onChange={(role) => onChange({ role })} options={ROLE_OPTIONS as { value: Role; label: string }[]} value={value.role} />
        </TroughField>
        <TroughField label="Expires in">
          <Trough isMobile={isMobile} label="Expires in" onChange={(expires) => onChange({ expires })} options={EXPIRY_OPTIONS} value={value.expires} />
        </TroughField>
        <TroughField label="Works">
          <Trough isMobile={isMobile} label="Works" onChange={(uses) => onChange({ uses })} options={USE_OPTIONS} value={value.uses} />
        </TroughField>
      </div>
      <FieldStack label="Only for this email" width={isMobile ? 'full' : 'grow'}>
        <Input
          autoComplete="off"
          onChange={(e) => onChange({ email: e.target.value })}
          placeholder="Optional"
          size={isMobile ? 'md' : 'sm'}
          type="email"
          value={value.email}
        />
      </FieldStack>
      {error && <p className="w-full text-sm text-red-400">{error}</p>}
      <Answers isMobile={isMobile}>
        <Button className={buttonClass} onClick={onCancel} size="sm" variant="ghost">
          Cancel
        </Button>
        <Button className={buttonClass} disabled={busy} onClick={onSubmit} size="sm">
          Create link
        </Button>
      </Answers>
    </GearForm>
  )
}

/**
 * One live link: who it is for, what it gives, how long it lives (mockup §03).
 * The link just made carries its address, once, in the accent tint — a secret
 * shown once (components.md §`ui/GearList`).
 */
export function InviteCard({
  invite,
  made,
  copied,
  myId,
  now,
  isMobile,
  onCopy,
  onRevoke,
}: {
  invite: Invite
  made: InviteCreated | null
  copied: boolean
  myId: number | undefined
  now: Date
  isMobile: boolean
  onCopy: () => void
  onRevoke: () => void
}) {
  const revoke = (
    <Button
      className={cn('text-zinc-400 hover:text-zinc-200', isMobile ? 'h-11 w-full' : 'h-7 px-2.5 text-xs')}
      onClick={onRevoke}
      size="sm"
      variant="ghost"
    >
      Revoke
    </Button>
  )
  return (
    <GearCard accent={made != null} className={isMobile ? 'px-3 py-2.5' : undefined}>
      <div className="flex items-center gap-2">
        {invite.lockedEmail ? (
          <span className="truncate text-sm font-medium text-zinc-100">{invite.lockedEmail}</span>
        ) : (
          <span className="truncate text-sm text-zinc-400">Anyone with the link</span>
        )}
        <Pill className="flex-none bg-zinc-800 text-zinc-400">{ROLE_WORD[invite.role]}</Pill>
        <span className="flex-1" />
        {!isMobile && revoke}
      </div>
      <GearSpecs>
        {inviteSpecs(invite, myId, now).map((part) => (
          <span key={part}>{part}</span>
        ))}
      </GearSpecs>
      {made && (
        <div className={cn('flex gap-2', isMobile ? 'flex-col' : 'items-center')}>
          <div className="min-w-0 flex-1">
            <div className="select-all break-all font-mono text-xs text-zinc-200">{made.url}</div>
            <div className="mt-0.5 text-xs text-zinc-500">Copy it now. The link is shown only this once.</div>
          </div>
          <Button className={isMobile ? 'h-10 w-full' : 'h-8 flex-none px-3 text-xs'} onClick={onCopy} size="sm">
            {copied ? 'Copied' : 'Copy link'}
          </Button>
        </div>
      )}
      {isMobile && revoke}
    </GearCard>
  )
}

/**
 * The handover (mockup §10). A `Dialog` with the amber primary, not a red
 * confirm: nothing is destroyed. It asks because only the new owner can undo it.
 */
export function HandoverDialog({
  member,
  eventName,
  inventoryName,
  busy,
  error,
  isMobile,
  onCancel,
  onConfirm,
}: {
  member: EventMember
  eventName?: string
  inventoryName?: string
  busy: boolean
  error: string | null
  isMobile: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
  const first = firstName(member.name)
  return (
    <Dialog
      className="max-w-md"
      footer={
        <div className="flex w-full flex-col-reverse gap-2 md:w-auto md:flex-row">
          <Button className="w-full md:w-auto" disabled={busy} onClick={onCancel} variant="ghost">
            Cancel
          </Button>
          <Button className={cn('w-full md:w-auto', isMobile && 'h-11')} disabled={busy} onClick={onConfirm}>
            Make {first} the owner
          </Button>
        </div>
      }
      onClose={onCancel}
      open
      title={`Hand the event to ${member.name}`}
    >
      <div className="space-y-2 text-sm text-zinc-400">
        <p>
          {member.name} becomes the owner of <strong className="font-medium text-zinc-200">{eventName ?? 'this event'}</strong>.
          You stay on it as a contributor.
        </p>
        <p>
          Only the owner can hand the event on, so only {first} can give it back. If {first} deletes their account,
          the event is deleted with it.
        </p>
        {inventoryName && (
          <p>
            {first} gets their own copy of your catalog, <strong className="font-medium text-zinc-200">{inventoryName}</strong>,
            and the event moves onto it. You keep yours. From then on the two are separate: an edit to one does not
            reach the other.
          </p>
        )}
        {error && <p className="rounded-md border border-red-800 bg-red-950/50 px-3 py-2 text-red-300">{error}</p>}
      </div>
    </Dialog>
  )
}

/** The initials, for someone whose account has no picture. Never a broken image. */
function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('')
}

/**
 * One person, as a `GearCard` — the drawer's own tier, so the list reads as the
 * work surface's contents rather than as a stack of controls (patterns.md §3).
 *
 * **The owner's row and your own row carry a chip and no controls at all.** The
 * server refuses every write against an owner, so a disabled control there would
 * be a promise it never intends to keep (P7); and your own way out is *Leave this
 * event…* at the foot of the drawer, behind a confirm, not a trash icon here.
 *
 * The owner's role list has a third answer, **Owner…**: owner is one more thing
 * someone can be on this event, and the ellipsis says a question follows.
 *
 * On a phone the controls take a row of their own beneath the email.
 * `useIsMobile()` here decides geometry only — what a viewer may not do is
 * `readOnly`, at every width (patterns.md §7g).
 */
function MemberCard({
  member,
  isYou,
  isMobile,
  readOnly,
  canHandOver,
  onRoleChange,
  onRemove,
  onHandOver,
}: {
  member: EventMember
  isYou: boolean
  isMobile: boolean
  readOnly: boolean
  canHandOver: boolean
  onRoleChange: (role: Role) => void
  onRemove: () => void
  onHandOver: () => void
}) {
  const locked = readOnly || member.role === 'owner' || isYou
  const options = canHandOver ? [...ROLE_OPTIONS, { label: 'Owner…', value: 'owner' }] : ROLE_OPTIONS

  const controls = locked ? null : (
    <>
      <Select
        aria-label={`Role for ${member.name}`}
        className={isMobile ? 'flex-1' : 'w-32'}
        onChange={(e) => {
          // The list stays on the member's role: the handover dialog asks first,
          // and Cancel needs nothing put back.
          if (e.target.value === 'owner') onHandOver()
          else onRoleChange(e.target.value as Role)
        }}
        options={options}
        size={isMobile ? 'md' : 'sm'}
        value={member.role}
      />
      {/* 44x44 in the hand around a 16px icon; the desk keeps the work-surface
          size. tokens.md §7 amendment 1 — the minimum is the phone's. */}
      <button
        aria-label={`Remove ${member.name}`}
        className={
          isMobile
            ? 'flex h-11 w-11 flex-none items-center justify-center rounded-md text-zinc-500'
            : 'flex h-7 w-[34px] flex-none items-center justify-center rounded-md text-zinc-500 hover:bg-zinc-800 hover:text-zinc-300'
        }
        onClick={onRemove}
        type="button"
      >
        <Trash2 className={isMobile ? 'h-4 w-4' : 'h-3.5 w-3.5'} />
      </button>
    </>
  )

  return (
    /* The phone's padding tier — `px-3 py-2.5` (tokens.md §7 amendment 2), not the
       work surface's `px-2.5 py-2`, on a card whose bottom row is a 44px target. */
    <GearCard className={isMobile ? 'px-3 py-2.5' : undefined}>
      <div className="flex items-center gap-2">
        {member.pictureUrl ? (
          <img alt="" className="h-6 w-6 flex-none rounded-full" referrerPolicy="no-referrer" src={member.pictureUrl} />
        ) : (
          <span className="flex h-6 w-6 flex-none items-center justify-center rounded-full bg-zinc-800 font-mono text-[10px] text-zinc-400">
            {initials(member.name)}
          </span>
        )}
        <span className="truncate text-sm font-medium text-zinc-100">{member.name}</span>
        {isYou && <Pill className="flex-none bg-zinc-800 text-zinc-400">You</Pill>}
        <span className="flex-1" />
        {/* The chip is neutral at every role. Amber is *needs attention*
            (tokens.md §5) and being a viewer is not a fault — the word is the
            data. */}
        {locked && <Pill className="flex-none bg-zinc-800 text-zinc-400">{ROLE_WORD[member.role]}</Pill>}
        {!isMobile && controls}
      </div>

      <div className="font-mono text-[10px] text-zinc-500">{member.email}</div>

      {isMobile && controls && <div className="flex items-center gap-2">{controls}</div>}
    </GearCard>
  )
}
