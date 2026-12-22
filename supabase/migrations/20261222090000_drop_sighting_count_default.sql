-- New sightings must carry an entered count; a silent '1' was being
-- prepended to what volunteers typed.
ALTER TABLE public.sightings ALTER COLUMN count DROP DEFAULT;
