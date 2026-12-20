-- One input jack may feed several channels (matrix-view): a desk routes a
-- LOCAL, AUX or stagebox jack to as many channels as it likes, so those
-- from-ports join 'source' outside the one-cable rule. A channel still takes
-- one jack, through the table's UNIQUE(to_kind, to_id, to_port).
DROP INDEX IF EXISTS ux_input_cables_from_port;
CREATE UNIQUE INDEX ux_input_cables_from_port ON input_cables(from_kind, from_id, from_port)
  WHERE from_kind NOT IN ('source', 'stagebox', 'console_local', 'console_aux');
