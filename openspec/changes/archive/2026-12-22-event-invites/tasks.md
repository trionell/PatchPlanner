## 1. Schema and data access

- [x] 1.1 Migration 066 (up and down): `event_invites` per design
- [x] 1.2 `domain`: `Invite` (list row), `InviteCreated` (adds `url`), `InvitePreview` (landing state)
- [x] 1.3 `db/invites.go`: create (hash, 20-cap counted in the tx), list live, revoke, get by hash, join (conditional `UPDATE` + membership in one tx), mask email
- [x] 1.4 `db/users.go`: `ListCoMembers`
- [x] 1.5 `db/inventories.go`: extract `copyInventory(tx, …, withPricing) (newID, itemMap)`; `DuplicateInventory` unchanged in behaviour
- [x] 1.6 `db/transfer.go`: `TransferEventOwnership` per design (caps, copy, schema-driven remap, owner swap); `LeaveEvent`
- [x] 1.7 DB tests: once link admits one; until-expiry counts; revoked/expired/used/unknown told apart; co-members both directions and not strangers; transfer remaps every item column (pin the 12), keeps prices, leaves the old catalog untouched, and the event survives the old owner's `DeleteAccount`; caps refuse and change nothing

## 2. API

- [x] 2.1 `api/invites.go`: event-scoped list/create/revoke (viewer 403 on list); public `GET /invites/{token}` with optional session; `POST /invites/{token}/join`
- [x] 2.2 `api/event_members.go`: `POST /events/{id}/leave` outside `RequireEventAccess`; `POST /events/{id}/transfer` owner-only
- [x] 2.3 `api/users.go`: co-members only
- [x] 2.4 `api/auth.go`: `?invite=` → `pp_invite` cookie; callback: locked-mismatch refusal for a new account, not-allowed lands on the link page, server-side join on return, redirect per design
- [x] 2.5 `router.go`: wire the routes; `GET /invites/{token}` under the sign-in IP limiter, outside auth
- [x] 2.6 API tests: every landing state; join before acceptance is 403 `terms_not_accepted`; viewer can leave, owner cannot; contributor transfer 403; non-member transfer 400; callback branches (locked mismatch makes no account, closed sign-up lands on the link, existing account joins and lands on the event); `GET /users` excludes strangers; the token never appears in a list response

## 3. Frontend

- [x] 3.1 `api/invites.ts`, `api/eventMembers.ts` (leave, transfer), `types.ts`
- [x] 3.2 `EventMembersDrawer`: section add controls, one form at a time, co-member Add form with the empty state, link form (troughs, email check), link cards with Revoke, the once-shown address with Copy, Leave with `ConfirmDialog`, `Owner…` with the transfer `Dialog` and inline refusal, the new `i` note; phone geometry per mockup §06
- [x] 3.3 `pages/Invite.tsx` at `/invite/:token` outside `RootGate`: every state in the spec, masked email, sign-in with `?invite=`, chooser after a refusal
- [x] 3.4 `AcceptCard` `join` prop: the line, **Accept and join**, join then open the event
- [x] 3.5 Vitest (`renderToStaticMarkup`): drawer per role (viewer has no links section and has Leave; owner has no Leave and has `Owner…`); the landing's states; the accept step's join line

## 4. design/ and close-out

- [x] 4.1 `design/patterns.md` §5: *A link's landing*; the accept step's join line. `design/components.md` §`ui/GearList`: *a secret shown once*
- [x] 4.2 Gates, and `golangci-lint` if it can be installed to the scratchpad
- [x] 4.3 Browser walk on a DB copy at desk and 375 px: make, copy, open signed out in another profile, join; revoke; leave; transfer
- [x] 4.4 Reviewer pass; fix what it finds
- [x] 4.5 `ROADMAP.md`: Slice 62 delivered on `event-invites`

## 5. User feedback, 2026-12-22

- [x] 5.1 `DELETE /events/{id}` is owner-only; contributor and viewer get 403
- [x] 5.2 Duplicating an inventory copies its rate card and pricing terms
- [x] 5.3 An unused inventory with contents deletes (was `FOREIGN KEY constraint failed`)
- [x] 5.4 **Delete this event…** in *Event details*, owner only, with its confirm (`mockup-delete-event.html`, approved 2026-12-22)
