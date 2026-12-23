## Why

The signed-out start page still says PatchPlanner is an invite-only closed beta.
Sign-up opened with Slice 63, so the page turns away the people it is for. It also
promises tools for video crews, which do not exist, and leaves out most of what has
been built since it was written: stage plots, the matrix, desk files, invites by
link and the phone layout.

## What Changes

- Every "closed beta", "invite only" and "Request access" line goes. The page says
  anyone with a Google account can start, and that it is free right now (terms §7).
- The video claim goes.
- The page is rebuilt to the approved mockup (`mockup.html`, approved 2026-12-23):
  a small patch the visitor can finish, a stage plot that turns between its three
  views, a lit truss with its DMX addresses, a rental order whose price follows the
  number of days, a desk with its file formats, and a short list of the rest.
- Motion, all of it stoppable: signal along the cables, level meters, sweeping
  lights, and faint line drawings behind the text.
- A display typeface for this page's headings, served from our own origin.

## Capabilities

### New Capabilities

- `start-page`: what the signed-out page claims, its working examples, and how its
  motion is controlled.

### Modified Capabilities

None. `sign-up-control` and `legal-documents` keep their requirements.

## Non-goals

- Hiding the open sign-up line when an admin closes sign-up. `/login` already
  explains a refusal.
- Redesigning `/login`, the invite landing or the legal pages.
- Search metadata, analytics, translations.
- Real event data. The band, quantities and prices are examples.

## Constitution Check

- **I. Domain-First Data Model**: no data model touched.
- **II. Extensibility by Design**: not affected.
- **III. Full-Stack Monorepo Architecture**: frontend only, no API change.
- **IV. Inventory-Driven Rental Workflow**: the example order is marked as one.
- **V. Pragmatic Simplicity**: one new dependency, a font package with no code. The
  arithmetic is pure functions in `lib/`. No animation library.

## Impact

- `frontend/src/pages/StartPage.tsx`, new `frontend/src/components/start/`,
  `frontend/src/lib/startPage.ts`, `frontend/src/index.css` (nothing removed).
- New dependency `@fontsource-variable/familjen-grotesk` (OFL-1.1).
- `design/`: the start page's exemption gains its own typeface, and the pulse's row
  names the new drawing. No value the application uses changes.
