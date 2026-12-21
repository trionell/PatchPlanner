-- Back to one row per port. A group that shares a multi port loses its R
-- row, which leaves a stereo cable or Y with its R side not landed.
PRAGMA defer_foreign_keys = ON;

DELETE FROM output_cables WHERE pair_id IS NOT NULL AND id != pair_id AND EXISTS (
  SELECT 1 FROM output_cables l WHERE l.id = output_cables.pair_id AND (
    (l.to_kind = 'stage_multi' AND l.to_kind = output_cables.to_kind AND l.to_id = output_cables.to_id AND l.to_port = output_cables.to_port) OR
    (l.from_kind = 'stage_multi' AND l.from_kind = output_cables.from_kind AND l.from_id = output_cables.from_id AND l.from_port = output_cables.from_port)));
DELETE FROM input_cables WHERE pair_id IS NOT NULL AND id != pair_id AND EXISTS (
  SELECT 1 FROM input_cables l WHERE l.id = input_cables.pair_id AND (
    (l.to_kind = 'stage_multi' AND l.to_kind = input_cables.to_kind AND l.to_id = input_cables.to_id AND l.to_port = input_cables.to_port) OR
    (l.from_kind = 'stage_multi' AND l.from_kind = input_cables.from_kind AND l.from_id = input_cables.from_id AND l.from_port = input_cables.from_port)));

CREATE TABLE output_cables_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  from_kind TEXT NOT NULL,
  from_id INTEGER NOT NULL,
  from_port INTEGER NOT NULL,
  to_kind TEXT NOT NULL,
  to_id INTEGER NOT NULL,
  to_port INTEGER NOT NULL,
  cable_item_id INTEGER REFERENCES inventory_items(id),
  pair_id INTEGER,
  shape TEXT,
  UNIQUE(to_kind, to_id, to_port)
);

INSERT INTO output_cables_new (id, event_id, from_kind, from_id, from_port, to_kind, to_id, to_port, cable_item_id, pair_id, shape)
SELECT id, event_id, from_kind, from_id, from_port, to_kind, to_id, to_port, cable_item_id, pair_id, shape FROM output_cables;

DROP TABLE output_cables;
ALTER TABLE output_cables_new RENAME TO output_cables;
CREATE INDEX ix_output_cables_pair ON output_cables(pair_id);
CREATE UNIQUE INDEX ux_output_cables_from_port ON output_cables(from_kind, from_id, from_port) WHERE from_kind != 'mixer';

CREATE TABLE input_cables_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  from_kind TEXT NOT NULL,
  from_id INTEGER NOT NULL,
  from_port INTEGER NOT NULL,
  to_kind TEXT NOT NULL,
  to_id INTEGER NOT NULL,
  to_port INTEGER NOT NULL,
  cable_item_id INTEGER REFERENCES inventory_items(id),
  pair_id INTEGER,
  shape TEXT,
  UNIQUE(to_kind, to_id, to_port)
);

INSERT INTO input_cables_new (id, event_id, from_kind, from_id, from_port, to_kind, to_id, to_port, cable_item_id, pair_id, shape)
SELECT id, event_id, from_kind, from_id, from_port, to_kind, to_id, to_port, cable_item_id, pair_id, shape FROM input_cables;

DROP TABLE input_cables;
ALTER TABLE input_cables_new RENAME TO input_cables;
CREATE INDEX ix_input_cables_pair ON input_cables(pair_id);
CREATE UNIQUE INDEX ux_input_cables_from_port ON input_cables(from_kind, from_id, from_port)
  WHERE from_kind NOT IN ('source', 'stagebox', 'console_local', 'console_aux');
