-- A stage multi's returns run FOH -> stage, and on the output graph they are
-- the only ports it has. They replace show_in_output_graph and the adapter use
-- of the send channels. A multi that was already on the output graph (opted in,
-- or cabled) gets as many returns as it has channels, so its cables, port
-- indices and hidden-jack marks stay valid without being rewritten.
ALTER TABLE stage_multis ADD COLUMN returns INTEGER NOT NULL DEFAULT 0;
UPDATE stage_multis SET returns = COALESCE(channels, 24)
 WHERE show_in_output_graph = 1
    OR id IN (SELECT from_id FROM output_cables WHERE from_kind = 'stage_multi')
    OR id IN (SELECT to_id FROM output_cables WHERE to_kind = 'stage_multi');
ALTER TABLE stage_multis DROP COLUMN show_in_output_graph;
