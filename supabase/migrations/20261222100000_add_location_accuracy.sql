-- Horizontal accuracy (metres) of the GPS fix a volunteer locked. Null for
-- typed or map-tapped locations and for every report saved before this column.
ALTER TABLE public.sightings
  ADD COLUMN location_accuracy_m numeric CHECK (location_accuracy_m >= 0);
ALTER TABLE public.observations
  ADD COLUMN location_accuracy_m numeric CHECK (location_accuracy_m >= 0);
