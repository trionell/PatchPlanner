ALTER TABLE stage_multis ADD COLUMN show_in_output_graph BOOLEAN NOT NULL DEFAULT 0;
UPDATE stage_multis SET show_in_output_graph = 1 WHERE returns > 0;
ALTER TABLE stage_multis DROP COLUMN returns;
