-- A stage multi line is passive copper, so a one-connector stereo jack's
-- stereo cable rides one line as L+R: both rows of the group land on the
-- same multi port, and the line's far end sends the stereo cable or Y on
-- from that one port (stage-multi-stereo-lines). The table-level
-- UNIQUE(to_kind, to_id, to_port) can't exempt a kind, so both tables are
-- rebuilt with it as a partial index, and the from-port indexes exempt
-- stage_multi too. The API keeps a multi port to one cable per side, a
-- stereo cable or Y counting as one.
PRAGMA defer_foreign_keys = ON;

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
  shape TEXT
);

INSERT INTO output_cables_new (id, event_id, from_kind, from_id, from_port, to_kind, to_id, to_port, cable_item_id, pair_id, shape)
SELECT id, event_id, from_kind, from_id, from_port, to_kind, to_id, to_port, cable_item_id, pair_id, shape FROM output_cables;

DROP TABLE output_cables;
ALTER TABLE output_cables_new RENAME TO output_cables;
CREATE INDEX ix_output_cables_pair ON output_cables(pair_id);
CREATE UNIQUE INDEX ux_output_cables_to_port ON output_cables(to_kind, to_id, to_port)
  WHERE to_kind != 'stage_multi';
CREATE UNIQUE INDEX ux_output_cables_from_port ON output_cables(from_kind, from_id, from_port)
  WHERE from_kind NOT IN ('mixer', 'stage_multi');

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
  shape TEXT
);

INSERT INTO input_cables_new (id, event_id, from_kind, from_id, from_port, to_kind, to_id, to_port, cable_item_id, pair_id, shape)
SELECT id, event_id, from_kind, from_id, from_port, to_kind, to_id, to_port, cable_item_id, pair_id, shape FROM input_cables;

DROP TABLE input_cables;
ALTER TABLE input_cables_new RENAME TO input_cables;
CREATE INDEX ix_input_cables_pair ON input_cables(pair_id);
CREATE UNIQUE INDEX ux_input_cables_to_port ON input_cables(to_kind, to_id, to_port)
  WHERE to_kind != 'stage_multi';
CREATE UNIQUE INDEX ux_input_cables_from_port ON input_cables(from_kind, from_id, from_port)
  WHERE from_kind NOT IN ('source', 'stagebox', 'console_local', 'console_aux', 'stage_multi');
