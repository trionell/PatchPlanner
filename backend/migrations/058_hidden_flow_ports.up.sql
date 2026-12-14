-- The jacks a planner has hidden on the audio flow graphs, one row each.
-- graph is 'input' or 'output'; a box on both graphs keeps a set for each.
-- kind and ref_id name the box the way the cables do ('device' is an input or
-- an output device, by graph). side is 'both' for a pass-through, whose in and
-- out are one jack, and 'in', 'out' or 'link' for a device.
-- A table rather than a column on each box: those rows are saved whole when a
-- box is dragged, and a stale screen would undo a hide.

CREATE TABLE hidden_flow_ports (
  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  graph TEXT NOT NULL,
  kind TEXT NOT NULL,
  ref_id INTEGER NOT NULL,
  side TEXT NOT NULL,
  port INTEGER NOT NULL,
  PRIMARY KEY (event_id, graph, kind, ref_id, side, port)
);
