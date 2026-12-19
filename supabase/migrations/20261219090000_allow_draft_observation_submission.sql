-- Without WITH CHECK, Postgres applies USING (status = 'DRAFT') to the new row, so
-- DRAFT -> SUBMITTED fails RLS. Exports trust submitted_by, so members cannot forge it.
ALTER POLICY "Users can update own draft observations" ON public.observations
  WITH CHECK (
    public.is_active_slot_member(slot_id)
    AND (submitted_by IS NULL OR submitted_by = auth.uid())
  );
