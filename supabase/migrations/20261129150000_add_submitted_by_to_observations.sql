-- Who submitted the shared walk report.
--
-- Reports are one observations row per walk slot, and the old per-volunteer
-- user_id column is gone, so nothing recorded provenance: exports fell back to
-- "Unknown User". Nullable on purpose — rows submitted before this column
-- landed keep NULL and export as legacy blanks.

ALTER TABLE public.observations
  ADD COLUMN submitted_by UUID REFERENCES public.profiles(id);
