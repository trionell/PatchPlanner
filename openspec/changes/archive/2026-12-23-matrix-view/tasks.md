## 1. Server

- [x] 1.1 Migration 060 (index), up and down, with a test that the down keeps the oldest route
- [x] 1.2 Allow fan-out to channels in the input check; tests for stagebox, LOCAL, AUX, device and another desk's channel
- [x] 1.3 Make the cable checks take the other cables as an argument
- [x] 1.4 Batch endpoint for both graphs: stale check, final-state checks, one transaction, hidden jacks shown
- [x] 1.5 Batch tests: shift by one, swap, stereo and Y, items kept, refusal writes nothing, stale, another event's ids, viewer refused
- [x] 1.6 Every backend reader of a jack's route copes with several channels: desk switch, mixes, hidden jacks, consoles, PDF, console export; a test that a shared jack's cable is billed once and both channels export

## 2. Model

- [x] 2.1 `lib/matrixModel.ts`: boxes, lines, tables, names and derived heads for both graphs, with tests
- [x] 2.2 `lib/matrix.ts`: patch, unpatch, runs, block plan, take along, next fit, with tests
- [x] 2.3 Side effects and the question's words, with a test for each row of mockup §05's table
- [x] 2.4 `cableChanges` and Put back, with tests
- [x] 2.5 `lib/matrixAxis.ts`: folding, hidden jacks, search, phone zoom and head maths, with tests

## 3. Double patching outside the matrix

- [x] 3.1 Flow's input canvas: a desk-side jack fans out like a source
- [x] 3.2 Tests: two channels on one jack both trace the source, the DI and the jack in the chain and the sheet
- [x] 3.3 Phone channel editor keeps a shared jack's plug, with a test

## 4. Desk

- [x] 4.1 `useMatrix` and the save
- [x] 4.2 `MatrixGrid`: heads, marks, hatching, crosshair, folds, line
- [x] 4.3 Click, Y, box, run, block drag with autoscroll, keyboard
- [x] 4.4 Question, Put back, Pick cable with the loss stated, a stale save keeping the held block
- [x] 4.5 Third view on both tabs; viewer and empty states; render tests

## 5. Phone

- [x] 5.1 `MatrixHand`: full screen, pinned heads, scroll, pinch, zoom steps, See all, remembered view
- [x] 5.2 Aim, patch, nudge, names that jump to their square, Select with handles, held block, question
- [x] 5.3 Fold by tap, hidden jacks, search, overflow, landscape, viewer
- [x] 5.4 Matrix in the phone's view switch; the Flow note points to it; render tests

## 6. Design language

- [x] 6.1 With the desk: `tokens.md` §3 and §5, `patterns.md` §1, §2, §4d and §5, `components.md` §2
- [x] 6.2 With the phone: `tokens.md` §7 (the 500 px rule included), `patterns.md` §7b, §7f, §7g and §7i, `components.md` §5, `principles.md` P9

## 7. Close out

- [x] 7.1 Gates, and golangci-lint from the scratchpad
- [x] 7.2 Browser walk on a copy of the database: desk, phone by touch emulation, viewer, both tabs
- [x] 7.3 Independent review; fix what it finds
- [x] 7.4 Record the change in `ROADMAP.md`
- [x] 7.5 Field test on a real phone (the user)
