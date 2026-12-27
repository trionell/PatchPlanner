## 1. Design

- [x] 1.1 Mockup approved 2026-12-27
- [x] 1.2 `design/patterns.md` §5: exports always open their dialog; One side

## 2. Sides on the recorder

- [ ] 2.1 Route validation by side: port only on stereo, one playback per side, one mode per channel
- [ ] 2.2 A channel or mix made mono drops its R recorder routes
- [ ] 2.3 `PlanRecorderFill` with tests: pairs, gaps, beside L, moves, what never moves, R without L, walk-in, past the count, does not fit
- [ ] 2.4 The fill endpoint answers with its plan and writes only what was agreed
- [ ] 2.5 `Track` and both writers carry the side, both directions; unpatched R; aux playback Left out

## 3. REAPER project

- [ ] 3.1 Builder: tracks, pairing, figures, notices
- [ ] 3.2 Writer and quoting
- [ ] 3.3 Download (under the export limit) and preview endpoints, for every role

## 4. Frontend

- [ ] 4.1 `lib/recorder.ts` with tests
- [ ] 4.2 Recorder table: sides, L + R, one-side mark, strip count, the Export button; Flow lists a stereo channel once
- [ ] 4.3 The question before tracks move
- [ ] 4.4 Export dialog
- [ ] 4.5 Phone: two-line rows, stacked fields, actions in the `⋯` menu

## 5. Verification

- [ ] 5.1 A generated project opened in REAPER: inputs, arming, outputs, master, colours
- [ ] 5.2 Browser walk on a database copy: desk, phone, viewer
- [ ] 5.3 Gates and golangci-lint
- [ ] 5.4 Independent review; findings fixed
- [ ] 5.5 ROADMAP.md
- [ ] 5.6 The user's test on a real card
- [ ] 5.7 Merge on the user's word; archive
