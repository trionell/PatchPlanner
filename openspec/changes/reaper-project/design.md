## Context

See proposal.md for why, and `mockup.html` (revision 1, approved) for looks and wording. Its script is
the reference for option lists, pairing and notice text, except where D2 differs.

## Goals / Non-Goals

**Goals:** a project that opens with inputs, arming and outputs set; both sides of a stereo channel
recorded, in the plan and in the showfile.

**Non-Goals:** audio device or sample rate; a separate soundcheck file; plugins, buses, folders,
markers; other recording programs; importing from REAPER; repairing old setups on their own.

## Decisions

### D1. A side is the channel's port

Record: `channel:id:side` → `recorder:desk:track`. Playback: `recorder:desk:track` → `channel:id:side`.
0 is L or mono, 1 is R, as on a mix. `desk_routes` stores both ports and its UNIQUE covers them, so old
rows already read as L. A channel or mix saved as mono drops its port-1 recorder routes in the same
transaction; otherwise the next save of the table would be refused for a row nobody can see.

### D2. The fill is a pure plan, then a write

`service.PlanRecorderFill(routes, channels, tracks)` returns the new routes, the moves, how many tracks
it adds, and whether it must ask. `POST …/recorder/fill` takes `{ "agreed": { moved, added } }` and answers
`{ applied, moved, added }`. It writes when there is nothing to ask, or when `agreed` equals the plan
it has just computed; otherwise it answers unapplied and the client asks.

When it must ask, it lays out again every channel that records, in channel order. Differs from the
mockup's script, which would lose data the approved wording says stays:
- a moved track takes its playback and mode along, even into another channel;
- a recorded channel that is no longer patched moves too, and is not dropped;
- when no two free tracks are neighbours, the sides take separate ones;
- R recorded without L is handled as L without R is;
- a second track recording the same side stays where it is.

An added side plays back when the recorded side's track plays into that side, in the same mode. Routes
past the count are kept and otherwise ignored, by the plan and by the save's one-playback rule.

### D3. One pass writes the project and its preview

`service.BuildReaperExport` reads the desk and its routes, builds `[]reaperTrack` and the notices, and
renders the text. Both endpoints call it, as `BuildConsoleExport` does:
`GET /events/{id}/reaper-export?console=` (under the export limit) and `…/reaper-export/preview`.

### D4. The file format

Plain text. Checked against REAPER's ReaScript reference and projects saved by REAPER 4 to 6:

| Setting | Line |
|---|---|
| Input n, mono / pair from n | `REC 1 n-1 0 …` / `REC 1 1024+n-1 0 …` (third field: monitoring off) |
| No input | `REC 0 -1 0 …` |
| Output pair from n | `HWOUT n-1 0 1 0 0 0 0 -1:U -1` |
| Output n, mono | `HWOUT 1024+n-1 0 1 0 0 0 1024 -1:U -1` (source: the track's channel 1) |
| Master send off | `MAINSEND 0 0` |
| Colour | `PEAKCOL 0x1000000 \| BGR` |

A stereo input is any start channel plus the next, so pairs may start on an even track. The project
has no `MASTERHWOUT` line, which is a silent master. `PANLAW 1` and `PANMODE 3` keep a mono track at
unity. Names stay UTF-8, on one line, in a quote character they do not contain. The file name is ASCII, as
for the showfile.

### D5. The table's logic leaves the component

`lib/recorder.ts` holds drafts, options, one-side detection and the routes to save, so it is tested
without a DOM. `DeskRoutingTab` owns editing and the dialogs, because the phone's actions sit in
`MobilePanel`'s `overflow`, outside the table.

## Risks / Trade-offs

- [The format is inferred, not specified by Cockos] → open a generated file in REAPER before the merge;
  the user confirms on a real card.
- [Colour byte order differs by platform] → check in the same run.
- [Moving tracks breaks projects already made] → the question says so before anything moves.
