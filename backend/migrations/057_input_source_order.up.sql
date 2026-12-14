-- The order of the Sources panel on the input canvas, set by the planner.
-- position_y is left from before the panel was one node and holds zeros and
-- repeats, so it cannot serve. Filled from id: the order shown until now.

ALTER TABLE input_sources ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0;
UPDATE input_sources SET sort_order = id;
