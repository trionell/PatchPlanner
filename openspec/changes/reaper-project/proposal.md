## Why

The user wants to download a REAPER project for multitrack recording, with every input
set and every output set for virtual soundcheck. The Recorder table already holds that
routing, but it gives a stereo channel one track, so only its left side is recorded, and
nothing in the table can add the right. A stereo REAPER track needs both.

## What Changes

- A stereo channel records on two tracks, L and R, and plays back from two.
- "Record every preamp" puts R on the track after L. When an older setup has no room
  there, it asks once before it moves any track.
- "Record Main LR" adds the main mix on the last two free tracks, moving nothing.
- A stereo channel with one side recorded says so. Nothing is repaired on its own.
- The console export writes the R side of a recorder track to X32 · M32 and LV1.
- New: Export to REAPER, on the Recorder table's bar and in the phone's menu. A dialog
  states the file, its figures and its notices, then downloads an `.rpp`. Every role and
  every desk with a routed recorder has it, Generic included.
- `design/patterns.md` §5: an export's dialog always opens, and **One side** is a notice
  word.

## Capabilities

### New Capabilities

- `reaper-project-export`: what the project holds, what is said before the download, and
  who is offered it.

### Modified Capabilities

- `desk-recorder`: a track names a channel's side; the fill makes pairs and asks before
  it moves tracks.
- `console-showfile-export`: a recorder track carries its channel's side.

## Impact

- Backend: recorder routes and fill in `internal/api/desk_mixes.go`, the showfile writers,
  a REAPER writer, two read endpoints. Routes already store a port on each end, so there
  is no migration.
- Frontend: `RecorderTable`, `DeskRoutingTab`, two dialogs, a `lib/recorder.ts`.
- No new dependency.

## Approval

`mockup.html` revision 1, its five drawn answers, a sixth on split pairs, and both
`design/patterns.md` edits were approved by the user on 2026-12-27.

## Constitution Check

No deviation from Principles I-V. Sides are ports on the existing route graph (I). No
schema, service or dependency is added (V).
