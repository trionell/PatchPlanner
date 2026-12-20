## REMOVED Requirements

### Requirement: A stage multi carries an output-graph visibility flag

**Reason**: The output side of a stage multi is now its returns (`stage-multi-returns`).
A multi with returns belongs on the output side and one without returns has nothing
to offer there, so a separate flag has no job left.

**Migration**: The upgrade gives every opted-in multi a return count equal to its
channel count, so it stays on the output flow graph with the same ports. The
"Output graph" toggle is removed from the multi form. To show a multi on the output
side, give it returns.

### Requirement: A stage multi carrying an output cable is always shown

**Reason**: An output cable can only land on a return, a multi with returns is always
shown, and the return count cannot be lowered under a patched return
(`stage-multi-returns`). A cable's edge therefore can no longer be left without an
endpoint.

**Migration**: The upgrade gives every multi with an output cable a return count equal
to its channel count, so every existing cable keeps a valid port.
