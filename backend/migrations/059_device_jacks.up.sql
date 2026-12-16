-- Connector profiles (OpenSpec change device-jacks). A profile is the whole
-- description of a box: its kind, its jack runs per side and, for a device,
-- which input port feeds each output and link port. It is JSON because it is
-- always read, copied and compared whole, never queried into. On a placed
-- device or stagebox the count and connector columns stay, rewritten from the
-- profile on every save, so every port-range check keeps working. A NULL
-- profile on a placed row is synthesised on read from those columns.
ALTER TABLE inventory_items ADD COLUMN profile TEXT;
ALTER TABLE owned_items ADD COLUMN profile TEXT;
ALTER TABLE output_devices ADD COLUMN profile TEXT;
ALTER TABLE input_devices ADD COLUMN profile TEXT;
-- Input-graph devices gain links (a DI's thru), as output devices have had
-- since 028.
ALTER TABLE input_devices ADD COLUMN link_port_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE input_devices ADD COLUMN link_connector_type TEXT;
ALTER TABLE stageboxes ADD COLUMN profile TEXT;
ALTER TABLE stageboxes ADD COLUMN owned_item_id INTEGER REFERENCES owned_items(id) ON DELETE SET NULL;

-- A stereo source is one stereo jack (1) or two mono jacks (2). Existing
-- stereo sources were drawn as two jacks, so they stay that way.
ALTER TABLE input_sources ADD COLUMN jacks INTEGER NOT NULL DEFAULT 2;

-- A stereo cable or a Y cable is one row per signal, tied by pair_id (the
-- group's first row's id). shape is 'stereo' or 'y'. A Y with its R leg not
-- landed is one row whose pair_id is its own id. Rental counts a group once.
ALTER TABLE output_cables ADD COLUMN pair_id INTEGER;
ALTER TABLE output_cables ADD COLUMN shape TEXT;
ALTER TABLE input_cables ADD COLUMN pair_id INTEGER;
ALTER TABLE input_cables ADD COLUMN shape TEXT;
CREATE INDEX ix_output_cables_pair ON output_cables(pair_id);
CREATE INDEX ix_input_cables_pair ON input_cables(pair_id);
