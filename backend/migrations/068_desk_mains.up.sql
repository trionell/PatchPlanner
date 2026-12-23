-- D11: every desk has its mains in the database, so loading the audio patch no
-- longer adds the missing ones. This is the repair that load used to do, once:
-- CreateEvent, CreateConsole and a model switch write a desk's mains themselves.

-- Mixes and routes 055 left waiting on an event with no desk go to its one desk.
UPDATE desk_mixes SET console_id = (SELECT c.id FROM event_consoles c WHERE c.event_id = desk_mixes.event_id)
WHERE console_id IS NULL AND (SELECT COUNT(*) FROM event_consoles c WHERE c.event_id = desk_mixes.event_id) = 1;
UPDATE desk_routes SET console_id = (SELECT c.id FROM event_consoles c WHERE c.event_id = desk_routes.event_id)
WHERE console_id IS NULL AND (SELECT COUNT(*) FROM event_consoles c WHERE c.event_id = desk_routes.event_id) = 1;

-- The mains per model as DeskModel.MainSlots lists them on this date.
WITH desks AS (
  SELECT id, event_id, CASE
    WHEN desk_model LIKE 'x32%' OR desk_model LIKE 'm32%' THEN 'x32'
    WHEN desk_model = 'lv1_16' THEN 'lv1_16'
    WHEN desk_model LIKE 'lv1%' THEN 'lv1'
    ELSE 'generic' END AS family
  FROM event_consoles
), mains (family, slot, name, width) AS (VALUES
  ('x32', 1, 'LR', 'stereo'), ('x32', 2, 'M/C', 'mono'),
  ('lv1_16', 1, 'L/R', 'stereo'),
  ('lv1', 1, 'L/R', 'stereo'), ('lv1', 2, 'C', 'mono'), ('lv1', 3, 'Mono', 'mono'),
  ('generic', 1, 'LR', 'stereo'), ('generic', 2, 'C', 'mono'), ('generic', 3, 'Mono', 'mono')
)
INSERT INTO desk_mixes (event_id, console_id, kind, slot, width, name)
SELECT d.event_id, d.id, 'main', m.slot, m.width, m.name
FROM desks d JOIN mains m ON m.family = d.family
WHERE NOT EXISTS (SELECT 1 FROM desk_mixes x WHERE x.console_id = d.id AND x.kind = 'main' AND x.slot = m.slot)
ORDER BY d.id, m.slot;
