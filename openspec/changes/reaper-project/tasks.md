## 1. Design

- [x] 1.1 Mockup approved 2026-12-27
- [x] 1.2 `design/patterns.md` §5: exports always open their dialog; One side

## 2. Sides on the recorder

- [x] 2.1 Route validation by side: port only on stereo, one playback per side, one mode per channel
- [x] 2.2 A channel or mix made mono drops its R recorder routes
- [x] 2.3 `PlanRecorderFill` with tests: pairs, gaps, beside L, moves, what never moves, R without L, walk-in, past the count, does not fit
- [x] 2.4 The fill endpoint answers with its plan and writes only what was agreed
- [x] 2.5 `Track` and both writers carry the side, both directions; unpatched R; aux playback Left out

## 3. REAPER project

- [x] 3.1 Builder: tracks, pairing, figures, notices
- [x] 3.2 Writer and quoting
- [x] 3.3 Download (under the export limit) and preview endpoints, for every role

## 4. Frontend

- [x] 4.1 `lib/recorder.ts` with tests
- [x] 4.2 Recorder table: sides, L + R, one-side mark, strip count, the Export button; Flow lists a stereo channel once
- [x] 4.3 The question before tracks move
- [x] 4.4 Export dialog
- [x] 4.5 Phone: two-line rows, stacked fields, actions in the `⋯` menu

- [x] 4.6 Record Main LR (asked for in the user's REAPER test 2026-12-27; mockup waived by the user)

## 5. Verification

- [x] 5.1 A generated project opened in REAPER: inputs, arming, outputs, master, colours
- [x] 5.2 Browser walk on a database copy: desk, phone, viewer
- [x] 5.3 Gates and golangci-lint
- [x] 5.4 Independent review; findings fixed
- [x] 5.5 ROADMAP.md
- [x] 5.6 The user's test, 2026-12-27: "It works"
- [x] 5.7 Merge on the user's word; archive
