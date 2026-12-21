import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ExternalLink, Eye, Pencil, Users } from 'lucide-react'
import { Link, useNavigate } from 'react-router'
import { getAudioPatch } from '../../api/audioPatch'
import { getEvent, updateEvent } from '../../api/events'
import { listMembers } from '../../api/eventMembers'
import { listMyInventories } from '../../api/inventories'
import { getEventInventory } from '../../api/inventory'
import { getLightingRig } from '../../api/lighting'
import { getRentalSummary } from '../../api/rentals'
import { listPlotTrusses, listStagePlots } from '../../api/stagePlots'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { useEventTab } from '../../hooks/useEventTab'
import { useIsMobile } from '../../hooks/useIsMobile'
import { accessCountLine, accessRoleLine } from '../../lib/eventAccess'
import { formatEventDates } from '../../lib/dashboard'
import { eventSummary } from '../../lib/eventSummary'
import { listEventOwnedEquipment } from '../../api/owned'
import { Button } from '../ui/Button'
import { Card } from '../ui/Card'
import { Drawer } from '../ui/Drawer'
import { MicroLabel } from '../ui/Label'
import { MobileOverviewPanel } from '../mobile/MobileOverviewPanel'
import { EventInventoryBrowser } from './EventInventoryBrowser'
import { EventMembersDrawer } from './EventMembersDrawer'
import { DeleteEventDialog } from './DeleteEventDialog'
import { type EventDraft, EventDetailsDrawer } from './EventDetailsDrawer'
import { DmxMeter, NumbersBand, ReadinessRow, RigRibbon } from './OverviewBands'

/**
 * The event, stated (Slice 28 US4).
 *
 * It used to be four text inputs and a notes box — you arrived at your own event
 * and were shown a form for the three facts you were least likely to have
 * forgotten. Meanwhile it is the only screen positioned to answer *how is this
 * show doing*, and eight tabs each held one shard of the answer.
 *
 * So editing moved into a drawer and the tab shows what the plan amounts to:
 * five figures, the rig drawn as the flow canvas one row high, and every work
 * panel's own verdict collected in one line. Nothing here is computed twice —
 * `lib/eventSummary` calls the functions the owning tabs call, so the pills and
 * those tabs' status strips cannot disagree.
 *
 * The queries it needs are the ones the audio, lighting and stage-plot tabs
 * already cache under the same keys, so opening Overview *warms* the tab you are
 * about to open rather than duplicating it (research.md R1).
 */
export function OverviewTab({ eventId, readOnly = false }: { eventId: number; readOnly?: boolean }) {
  const queryClient = useQueryClient()
  const { openTab } = useEventTab()
  const isMobile = useIsMobile()
  const navigate = useNavigate()
  const [editing, setEditing] = useState(false)
  const [browsing, setBrowsing] = useState(false)
  const [access, setAccess] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const { user } = useCurrentUser()

  const eventQuery = useQuery({ queryKey: ['event', eventId], queryFn: () => getEvent(eventId) })
  const patchQuery = useQuery({ queryKey: ['audio-patch', eventId], queryFn: ({ signal }) => getAudioPatch(eventId, signal) })
  const rigQuery = useQuery({ queryKey: ['lighting-rig', eventId], queryFn: () => getLightingRig(eventId) })
  const trussQuery = useQuery({ queryKey: ['plot-trusses', eventId], queryFn: ({ signal }) => listPlotTrusses(eventId, signal) })
  const plotsQuery = useQuery({ queryKey: ['stage-plots', eventId], queryFn: () => listStagePlots(eventId) })
  const rentalQuery = useQuery({ queryKey: ['rental-summary', eventId], queryFn: () => getRentalSummary(eventId) })
  const equipmentQuery = useQuery({ queryKey: ['owned-equipment', eventId], queryFn: () => listEventOwnedEquipment(eventId) })
  const membersQuery = useQuery({ queryKey: ['event-members', eventId], queryFn: () => listMembers(eventId) })
  const inventoryQuery = useQuery({ queryKey: ['event-inventory', eventId], queryFn: () => getEventInventory(eventId) })
  const myInventoriesQuery = useQuery({ queryKey: ['inventories'], queryFn: listMyInventories })

  const summary = useMemo(
    () =>
      eventSummary({
        event: eventQuery.data,
        patch: patchQuery.data,
        rig: rigQuery.data,
        trusses: trussQuery.data,
        plots: plotsQuery.data,
        rental: rentalQuery.data,
        equipment: equipmentQuery.data,
      }),
    [
      eventQuery.data,
      patchQuery.data,
      rigQuery.data,
      trussQuery.data,
      plotsQuery.data,
      rentalQuery.data,
      equipmentQuery.data,
    ],
  )

  const saveEvent = useMutation({
    mutationFn: (payload: EventDraft) => updateEvent(eventId, payload),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['event', eventId] })
      setEditing(false)
    },
  })

  const event = eventQuery.data
  const ownsInventory = myInventoriesQuery.data?.some((inventory) => inventory.id === inventoryQuery.data?.id) ?? false

  /*
    The catalog, read-only — a `Drawer` rather than a `Dialog` since ROADMAP D4.
    It opens over the surface the user is cross-referencing, which is `Drawer`'s
    stated reason for being an overlay at all, and browsing someone else's catalog
    mid-event is exactly that: a companion you cannot edit, which components.md
    §`ui/Dialog` now files as *accompanying* rather than as a case of its own
    (Slice 38). The phone form comes with it — a `Drawer` is a bottom `ui/Sheet`
    below 768px — so the two branches below hold one element rather than two call
    sites answering the same question twice.
  */
  const catalog = (
    <Drawer
      flush
      onClose={() => setBrowsing(false)}
      open={browsing}
      subtitle="Read-only — only the catalog's owner can change it"
      title={inventoryQuery.data?.name ?? 'Inventory'}
    >
      <EventInventoryBrowser eventId={eventId} />
    </Drawer>
  )

  /*
    Created, and nothing else. The count and the reader's role used to stand here
    too — and as of Slice 38 the access row states both, two rows up. A fact stated
    twice on one surface is a fact that will eventually disagree with itself, and
    this line is the copy that says less.
  */
  const meta = [event?.created_at ? `Created ${event.created_at.slice(0, 10)}` : undefined].filter(
    (entry): entry is string => entry != null,
  )

  /*
    Who can see this event (Slice 38). One `Drawer` built once and rendered in both
    branches, exactly as `catalog` above is — the drawer is a bottom `ui/Sheet`
    below 768px, so the phone's first access surface is this same element and not a
    second call site answering the same question.

    Open to every role. A viewer can see who else is on the event and change none
    of it, which is what `readOnly` carries in: since this slice the door is no
    longer what withholds the controls.
  */
  const membersList = membersQuery.data ?? []
  const accessDrawer = (
    <EventMembersDrawer
      eventId={eventId}
      eventName={event?.name}
      inventoryName={inventoryQuery.data?.name}
      onClose={() => setAccess(false)}
      open={access}
      readOnly={readOnly}
    />
  )
  const accessTitle = accessCountLine(membersList)
  const accessSubtitle = accessRoleLine(membersList, user?.id ?? -1)

  const askDelete = event?.yourRole === 'owner' ? () => setDeleting(true) : undefined
  const deleteDialog = event && (
    <DeleteEventDialog
      catalogName={ownsInventory ? inventoryQuery.data?.name : undefined}
      eventId={eventId}
      eventName={event.name}
      onCancel={() => setDeleting(false)}
      open={deleting}
      otherPeople={membersQuery.data ? membersQuery.data.length - 1 : undefined}
    />
  )

  /*
    The phone (Wave 6c, audit.md M9). Below the queries and the `eventSummary` memo, so
    nothing is fetched or derived twice; the desktop return below is untouched.

    The composition is a component rather than 120 lines inline, which is the one place
    this slice spends a Principle V exception: `MobileOverviewPanel` has exactly one
    caller. The countervailing rule is `components.md` §5 — `components/mobile/` is
    *reached only from inside a `useIsMobile()` branch* — and a phone composition sitting
    in the middle of a desktop tab is how a phone value gets copied onto a desk.
  */
  if (isMobile) {
    return (
      <>
        <MobileOverviewPanel
          accessSubtitle={accessSubtitle}
          accessTitle={accessTitle}
          inventoryName={inventoryQuery.data?.name}
          inventoryNote={
            inventoryQuery.data?.sourceFilename
              ? `Imported from ${inventoryQuery.data.sourceFilename}`
              : 'No price list imported yet'
          }
          meta={meta}
          notes={event?.notes}
          onEdit={readOnly ? undefined : () => setEditing(true)}
          onOpenAccess={() => setAccess(true)}
          /* An owner manages the catalog; everyone else browses it read-only — the
             same split the desktop row makes, as one target instead of two. */
          onOpenInventory={
            ownsInventory && inventoryQuery.data
              ? () => navigate(`/inventories/${inventoryQuery.data!.id}`)
              : () => setBrowsing(true)
          }
          onOpenTab={openTab}
          subtitle={[
            event?.venue || 'Venue TBD',
            formatEventDates(event).long ?? 'Date TBD',
            summary.dayLabel ? `(${summary.dayLabel})` : undefined,
          ]
            .filter(Boolean)
            .join(' · ')}
          summary={summary}
        />

        <EventDetailsDrawer
          event={event}
          onClose={() => setEditing(false)}
          onDelete={askDelete}
          onSave={(draft) => saveEvent.mutate(draft)}
          open={editing}
          saving={saveEvent.isPending}
        />

        {catalog}
        {accessDrawer}
        {deleteDialog}
      </>
    )
  }

  return (
    <>
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-start justify-between gap-3 px-5 py-4">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold text-zinc-100">{event?.name ?? 'Event'}</h2>
            <p className="mt-0.5 text-sm text-zinc-400">
              {[event?.venue || 'Venue TBD', formatEventDates(event).long ?? 'Date TBD'].filter(Boolean).join(' · ')}
              {summary.dayLabel && <span className="ml-2 text-zinc-500">({summary.dayLabel})</span>}
            </p>
          </div>
          {/* Absent for a viewer — the caller passes no handler (P7). */}
          {!readOnly && (
            <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
              <Pencil className="mr-1.5 h-3.5 w-3.5" />
              Edit details
            </Button>
          )}
        </div>

        {event?.notes && (
          <div className="border-t border-zinc-800 px-5 py-4">
            <p className="whitespace-pre-wrap border-l-2 border-zinc-800 pl-3 text-sm text-zinc-400">{event.notes}</p>
          </div>
        )}

        <NumbersBand summary={summary} onOpenTab={openTab} />

        <div className="flex flex-col gap-3.5 px-5 py-4">
          <RigRibbon
            label="Audio"
            nodes={[
              { label: 'sources', value: summary.sources ?? 0, count: summary.sources },
              { label: 'stageboxes', value: summary.stageboxes ?? 0, count: summary.stageboxes },
              { label: 'multis', value: summary.stageMultis ?? 0, count: summary.stageMultis },
              { label: 'console', value: summary.consoleName ?? '—', count: summary.consoleName ? 1 : 0, desk: true },
              { label: 'devices', value: summary.outputDevices ?? 0, count: summary.outputDevices },
              { label: 'outputs', value: summary.outputChannels ?? 0, count: summary.outputChannels },
            ]}
          />
          <RigRibbon
            label="Lighting"
            nodes={[
              { label: 'fixtures', value: summary.fixtures ?? 0, count: summary.fixtures },
              { label: 'universes', value: summary.universes ?? 0, count: summary.universes },
              { label: 'trusses', value: summary.trusses ?? 0, count: summary.trusses },
            ]}
            trailing={<DmxMeter used={summary.dmxUsed} capacity={summary.dmxCapacity} />}
          />
        </div>

        <div className="border-t border-zinc-800 px-5 py-3.5">
          <ReadinessRow verdicts={summary.readiness} onOpenTab={openTab} />
        </div>

        <div className="flex flex-wrap items-center gap-3 border-t border-zinc-800 px-5 py-3.5">
          <MicroLabel className="w-[4.5rem] shrink-0">Inventory</MicroLabel>
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm text-zinc-100">{inventoryQuery.data?.name ?? '—'}</div>
            <div className="truncate text-xs text-zinc-500">
              {inventoryQuery.data?.sourceFilename
                ? `Imported from ${inventoryQuery.data.sourceFilename}`
                : 'No price list imported yet'}
            </div>
          </div>
          {/* An owner manages the catalog; everyone else browses it read-only —
              the behaviour EventInventoryCard had, as a row rather than a card. */}
          {ownsInventory && inventoryQuery.data ? (
            <Link to={`/inventories/${inventoryQuery.data.id}`}>
              <Button size="sm" variant="outline">
                <ExternalLink className="mr-1.5 h-3.5 w-3.5" />
                Manage
              </Button>
            </Link>
          ) : (
            <Button size="sm" variant="outline" onClick={() => setBrowsing(true)}>
              <Eye className="mr-1.5 h-3.5 w-3.5" />
              Browse
            </Button>
          )}
        </div>

        {/* The catalog row's arrangement, one row later — the two rows answer the
            same shape of question (*what is this event attached to, and who*) and
            an owner reads them together. Its button is the only door to the access
            surface at this width since Slice 38; the header's *Invite* is gone. */}
        <div className="flex flex-wrap items-center gap-3 border-t border-zinc-800 px-5 py-3.5">
          <MicroLabel className="w-[4.5rem] shrink-0">Access</MicroLabel>
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm text-zinc-100">{accessTitle}</div>
            <div className="truncate text-xs text-zinc-500">{accessSubtitle}</div>
          </div>
          {/* A viewer opens the same drawer and finds no control in it, so the word
              on the button is what changes, not the destination. */}
          <Button onClick={() => setAccess(true)} size="sm" variant="outline">
            <Users className="mr-1.5 h-3.5 w-3.5" />
            {readOnly ? 'View' : 'Manage'}
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-zinc-800 bg-zinc-950/60 px-5 py-2.5 text-xs text-zinc-500">
          {meta.map((entry) => (
            <span key={entry}>{entry}</span>
          ))}
        </div>
      </Card>

      <EventDetailsDrawer
        open={editing}
        onClose={() => setEditing(false)}
        event={event}
        saving={saveEvent.isPending}
        onSave={(draft) => saveEvent.mutate(draft)}
        onDelete={askDelete}
      />

      {catalog}
      {accessDrawer}
      {deleteDialog}
    </>
  )
}

