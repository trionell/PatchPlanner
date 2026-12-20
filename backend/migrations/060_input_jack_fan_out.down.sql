-- The old index holds one route per jack, so the oldest stays and the rest go,
-- each with the other side of its pair.
CREATE TEMP TABLE extra_routes AS
  SELECT id, pair_id FROM input_cables c
  WHERE from_kind IN ('stagebox', 'console_local', 'console_aux')
    AND EXISTS (SELECT 1 FROM input_cables o
                WHERE o.from_kind = c.from_kind AND o.from_id = c.from_id AND o.from_port = c.from_port AND o.id < c.id);
DELETE FROM input_cables
  WHERE id IN (SELECT id FROM extra_routes)
     OR pair_id IN (SELECT pair_id FROM extra_routes WHERE pair_id IS NOT NULL);
DROP TABLE extra_routes;
DROP INDEX IF EXISTS ux_input_cables_from_port;
CREATE UNIQUE INDEX ux_input_cables_from_port ON input_cables(from_kind, from_id, from_port) WHERE from_kind != 'source';
