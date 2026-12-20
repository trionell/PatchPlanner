## 1. Server

- [ ] 1.1 Migration 060 (index), up and down, with a test that the down keeps the oldest route
- [ ] 1.2 Allow fan-out to channels in the input check; tests for stagebox, LOCAL, AUX, device and another desk's channel
- [ ] 1.3 Make the cable checks take the other cables as an argument
- [ ] 1.4 Batch endpoint for both graphs: stale check, final-state checks, one transaction, hidden jacks shown
- [ ] 1.5 Batch tests: shift by one, swap, stereo and Y, items kept, refusal writes nothing, stale, another event's ids, viewer refused
- [ ] 1.6 Check every backend reader of a jack's route for "one channel per jack": desk switch, PDF, console export, rental

## 2. Model

- [ ] 2.1 `lib/matrixModel.ts`: boxes, lines, tables, names and derived heads for both graphs, with tests
- [ ] 2.2 `lib/matrix.ts`: patch, unpatch, runs, block plan, take along, next fit, with tests
- [ ] 2.3 Side effects and the question's words, with a test for each row of mockup §05's table
- [ ] 2.4 `cableChanges` and Put back, with tests
- [ ] 2.5 `lib/matrixAxis.ts`: folding, hidden jacks, search, phone zoom and head maths, with tests

## 3. Double patching outside the matrix

- [ ] 3.1 Flow's input canvas: a desk-side jack fans out like a source
- [ ] 3.2 Phone channel editor keeps a shared jack's plug, with a test

## 4. Desk

- [ ] 4.1 `useMatrix` and the save
- [ ] 4.2 `MatrixGrid`: heads, marks, hatching, crosshair, folds, line
- [ ] 4.3 Click, Y, box, run, block drag with autoscroll, keyboard
- [ ] 4.4 Question, Put back, Pick cable
- [ ] 4.5 Third view on both tabs; viewer and empty states; render tests

## 5. Phone

- [ ] 5.1 `MatrixHand`: full screen, pinned heads, scroll, pinch, zoom steps, See all, remembered view
- [ ] 5.2 Aim, patch, nudge, Select with handles, held block, question
- [ ] 5.3 Fold by tap, hidden jacks, search, overflow, landscape, viewer
- [ ] 5.4 Matrix in the phone's view switch; the Flow note points to it; render tests

## 6. Design language

- [ ] 6.1 Write mockup §12 into `design/`, with the four changed sentences, in the commits that use them

## 7. Close out

- [ ] 7.1 Gates, and golangci-lint from the scratchpad
- [ ] 7.2 Browser walk on a copy of the database: desk, phone by touch, viewer, both tabs
- [ ] 7.3 Independent review; fix what it finds
- [ ] 7.4 Record the change in `ROADMAP.md`
- [ ] 7.5 Field test on a real phone (the user)
