## Why

An event can be shared today only with someone who has already signed in, picked
from a list of every account on the server. Slice 63 opens sign-up to anyone, and
that list would then hand every stranger's name and email to every other
stranger. The way in has to become a link the inviter copies and sends, and the
list has to shrink to people you already work with. A member also has no way to
leave an event, and an owner has no way to hand one on.

## What Changes

- **Invite links.** On an event, an owner or contributor makes a link from four
  choices: role (contributor or viewer), expiry (1, 7 or 30 days, default 7),
  works once or until it expires (default once), and an optional email it is
  locked to. The server stores only a hash, so the address is shown once. Nothing
  is ever sent: the inviter copies the link.
- **Live links in the drawer.** "Who has access" gains an *Invite links* section
  listing every live link, with Revoke (immediate, no confirm). Owner and
  contributors see and revoke every live link; a viewer never sees the section and
  the server refuses a viewer the list. At most 20 live links per event.
- **The drawer's forms.** *People* and *Invite links* each get an add control in
  the section heading that opens a form at the head of the list. The always-open
  invite form goes.
- **The co-member picker.** **BREAKING (API):** `GET /users` returns only people
  who share at least one event with the caller, in either direction and any role.
  The picker offers those people minus current members, and adds them at once.
- **The landing page** `/invite/<link>`, outside `RootGate`, on Login's ground.
  It answers signed out and signed in, and has a page for every state: live,
  locked, already a member, expired, revoked, used up, unknown, wrong account,
  sign-up closed.
- **Sign-in carries the link.** The landing's button sends the link through
  Google sign-in; the callback returns to the landing and the join happens without
  a second press. A new account accepts the terms first, on an accept step that
  names the event and reads *Accept and join*. A locked link whose email does not
  match never creates an account, and a link does not let a new account in while
  sign-up is closed.
- **Leave.** A contributor or viewer leaves an event from the drawer, behind a
  confirm. The owner cannot leave.
- **Transfer.** The owner picks *Owner…* in a member's role list. A dialog asks;
  on confirm the member becomes owner, the old owner becomes a contributor, and
  the event's catalog is **copied for the new owner** and the event moved onto the
  copy, so the event survives the old owner deleting their account. The new
  owner's limits on owned events and inventories apply.

## Capabilities

### New Capabilities

- `event-invites`: making, listing and revoking invite links; the landing page
  and its states; carrying a link through sign-in; joining by link.
- `event-membership`: the co-member picker and the `GET /users` scope; leaving an
  event; transferring ownership with the catalog copy.

### Modified Capabilities

- `sign-up-control`: a refusal while a link is carried lands on the link's page,
  not `/login`; a link locked to another email refuses a new account.
- `terms-acceptance`: reading an invite is allowed before acceptance; the accept
  step names the event a link is about to join and reads *Accept and join*.

## Non-goals

- Sending anything: no mail, no notice when a link is used, nobody told when
  added, removed or made owner.
- Showing a link again, extending one, a history of dead links, or invites in the
  audit log.
- A link that gives owner, or that changes an existing member's role.
- Keeping the two catalogs in step after a transfer.
- An owner leaving without a transfer; an admin way into an event.
- Owner-only rights: a contributor can still do every write an owner can,
  including deleting the event (found by the mockup; left as it is).

## Constitution Check

- **I, Domain-First**: one new table, `event_invites`, by migration 066.
  Membership and ownership stay on `event_memberships` and `events`.
- **II, Extensibility**: the transfer's catalog remap follows the schema's foreign
  keys into `inventory_items`, as the Slice 61 export does, so a table added later
  is remapped without a list to update.
- **III, Monorepo**: one handler, one page; same binary.
- **IV, Rental**: a transfer copies the catalog's rate card and pricing terms with
  its items, so the event's rental prices do not change.
- **V, Pragmatic Simplicity**: no new dependency. Tokens are `crypto/rand` and
  SHA-256 from the standard library. The link rides sign-in in a cookie beside
  the OAuth state.

## Impact

- Backend: migration 066; new `db/invites.go`, `api/invites.go`; `db/users.go`
  (`ListCoMembers`), `db/inventories.go` (copy with item map), new
  `db/transfer.go`; `api/event_members.go` (leave, transfer), `api/users.go`,
  `api/auth.go` (carry the link), `api/router.go`.
- Frontend: `components/event/EventMembersDrawer.tsx` (sections, forms, links,
  leave, transfer); new `pages/Invite.tsx`, `api/invites.ts`; `AcceptStep.tsx`
  (join line); `App.tsx` (route); `api/users.ts`, `api/eventMembers.ts`.
- `design/`: `patterns.md` §5 (a link's landing; the accept step's join line) and
  `components.md` §`ui/GearList` (a secret shown once), as approved in the mockup
  §12.
