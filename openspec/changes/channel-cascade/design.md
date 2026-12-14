## Context

See proposal.md for why. `CheckStrip` is the server's authority on real models and skips Generic;
outputs have no check. A PATCH carries a row's whole state. The sheet's editor closes optimistically and
reopens on a refusal. `mockup.html` (revision 2, approved) holds the working cascade code.

## Goals / Non-Goals

**Goals:** one implementation of the cascade; a preview that equals what is written; no write that
creates a duplicate.

**Non-Goals:** undo, swap, multi-row moves, fixing stored duplicates, dragging on the phone, between
desks, between pools or in Flow.

## Decisions

**D1. The client plans, the server checks.** Dragging needs a plan on every pointer move, so the planner
must run in the browser. Porting it to Go too would give two rules that can drift, and the preview would
then lie. The PATCH therefore carries `moves: [{id, from, number}]`, and the server checks the result, not
the method: each id is on the target desk and pool, each `from` still holds, every moved row is in range
and odd-started, and no strip is shared that was not shared before. *Alternative:* plan in Go with a
preview endpoint. Too slow for a drag.

**D2. Stale is its own answer.** A failed `from`, or a result that collides, is 409 with `stale: true`.
The client refetches, reopens the row with the typed values and asks again. `from` is checked again
inside the write's transaction.

**D3. The question is derived, not stored.** The editor holds only "a save is waiting, and where to go
next". The plan is computed from the live rows and the draft on render, so a refetch updates the
question by itself.

**D4. `useRowEditor` can hold a save.** A `canSave(row, draft)` option guards save, save-and-next and
opening another row in the one place all three already pass through. Other sheets omit it.

**D5. Outputs and Generic use the same planner** with no last number and no odd start. On the server
they are checked as a Generic desk whose outputs are one number wide. A linked stereo row on Generic
takes two numbers and is pushed just far enough.

**D6. Dragging is pointer events, no library.** A hook measures rows by `data-row`, as the mockup does.
A 4 px threshold tells a click from a drag. The preview stays up until the save and refetch settle, so
numbers do not flash back.

**D7. Creating is unchanged.** New rows get the next free number; only a save of an existing row asks.

**D8. The Flow rail's Out field asks too.** It writes on blur, and would otherwise meet the new refusal
with no way to answer it. It uses the same prompt, stacked. Found after the mockup, so it is not drawn
there.

**D9. Two additions agreed at approval, not drawn:** the question says when the number the row left
stays empty, and LV1 may push lower.

## Risks / Trade-offs

- [The client could send an order-breaking plan] → Harmless: the server guarantees integrity, and order
  is a courtesy of the client.
- [Moving a row back does not always undo a move] → Accepted by the user at approval; no undo.

## Changed after review

- **Every 409 reads the list again**, not only a `stale` one: a number can be free in the
  client's list and taken on the server without any moves being sent.
- **An untouched number follows the list.** The draft is re-read against the live row, so a
  notes edit is never refused, or turned into a move, because someone else renumbered it.
- **A refused save parks the row that was opened after it** and gives it back when the
  refused row closes. Overwriting it lost what was typed there.
- **"Asking" is derived.** The hook holds a save only while `canSave` still says no.
- **One lock spans the check and the write** for channel and output saves, so two saves
  cannot both find one number free.
- **The Flow rail's Desk field asks too**, for the reason D8 gives for its Out field.
