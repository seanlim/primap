-- A minor never walks without their guardian. Joining signs the guardian up
-- too, inside the same slot lock, so the pair counts as two seats. A guardian
-- may walk alone, but cancelling removes any minor of theirs from the walk.
CREATE OR REPLACE FUNCTION public.join_slot_with_observation(
  p_slot_id uuid,
  p_user_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_max_volunteers int;
  v_active_count int;
  v_existing_membership_id uuid;
  v_existing_status text;
  v_membership_id uuid;
  v_observation_id uuid;
  v_phone_number text;
  v_birth_month date;
  v_role public.user_role;
  v_round_id uuid;
  v_round_start date;
  v_is_minor boolean := false;
  v_guardian_name text;
  v_guardian_email text;
  v_guardian_accompaniment_acknowledged_at timestamptz;
  v_guardian_assignment_acknowledged_at timestamptz;
  v_indemnity_acknowledged_at timestamptz;
  v_guardian_id uuid;
  v_guardian_status public.user_status;
  v_guardian_phone text;
  v_guardian_role public.user_role;
  v_guardian_indemnity_at timestamptz;
  v_guardian_membership_id uuid;
  v_guardian_membership_status text;
  v_guardian_needs_seat boolean := false;
BEGIN
  SELECT profile.phone_number, profile.birth_month, profile.role
  INTO v_phone_number, v_birth_month, v_role
  FROM public.profiles profile
  WHERE profile.id = p_user_id;

  IF v_phone_number IS NULL OR btrim(v_phone_number) = '' THEN
    RETURN jsonb_build_object(
      'error', 'Add a phone number to your profile before joining a walk.',
      'code', 'PHONE_REQUIRED'
    );
  END IF;

  SELECT slot.round_id, round.start_date
  INTO v_round_id, v_round_start
  FROM public.walk_slots slot
  JOIN public.survey_rounds round ON round.id = slot.round_id
  WHERE slot.id = p_slot_id;

  IF v_round_id IS NULL THEN
    RETURN jsonb_build_object('error', 'Slot not found');
  END IF;

  IF v_role = 'VOLUNTEER' AND v_birth_month IS NULL THEN
    RETURN jsonb_build_object(
      'error', 'Add your birth month and year to your profile before joining a walk.',
      'code', 'BIRTH_MONTH_REQUIRED'
    );
  END IF;

  IF v_role = 'VOLUNTEER' THEN
    SELECT indemnity_acknowledged_at
    INTO v_indemnity_acknowledged_at
    FROM public.round_participation_requirements
    WHERE user_id = p_user_id AND round_id = v_round_id;

    IF v_indemnity_acknowledged_at IS NULL THEN
      RETURN jsonb_build_object(
        'error', 'Sign the volunteer acknowledgement and indemnity form for this survey round before joining a walk.',
        'code', 'INDEMNITY_REQUIRED'
      );
    END IF;

    v_is_minor := public.is_minor_at_round_start(v_birth_month, v_round_start);
  END IF;

  IF v_is_minor THEN
    SELECT guardian_name, guardian_email, guardian_accompaniment_acknowledged_at,
      guardian_assignment_acknowledged_at
    INTO v_guardian_name, v_guardian_email, v_guardian_accompaniment_acknowledged_at,
      v_guardian_assignment_acknowledged_at
    FROM public.round_participation_requirements
    WHERE user_id = p_user_id AND round_id = v_round_id;

    IF v_guardian_name IS NULL OR btrim(v_guardian_name) = ''
      OR v_guardian_email IS NULL OR btrim(v_guardian_email) = ''
      OR v_guardian_accompaniment_acknowledged_at IS NULL
    THEN
      RETURN jsonb_build_object(
        'error', 'Add your guardian details for this survey round before joining a walk.',
        'code', 'GUARDIAN_DETAILS_REQUIRED'
      );
    END IF;

    IF v_guardian_assignment_acknowledged_at IS NULL THEN
      RETURN jsonb_build_object(
        'error', 'An admin must acknowledge your guardian for this survey round before you can join a walk.',
        'code', 'GUARDIAN_ASSIGNMENT_PENDING'
      );
    END IF;

    SELECT profile.id, profile.status, profile.phone_number, profile.role
    INTO v_guardian_id, v_guardian_status, v_guardian_phone, v_guardian_role
    FROM public.profiles profile
    WHERE lower(profile.email) = v_guardian_email
    LIMIT 1;

    IF v_guardian_id IS NULL THEN
      RETURN jsonb_build_object(
        'error', 'Your guardian needs a Primap account with the email you entered before you can join a walk.',
        'code', 'GUARDIAN_ACCOUNT_REQUIRED'
      );
    END IF;

    IF v_guardian_status <> 'ACTIVE' THEN
      RETURN jsonb_build_object(
        'error', 'Your guardian’s Primap account must be approved before you can join a walk.',
        'code', 'GUARDIAN_NOT_ACTIVE'
      );
    END IF;

    IF v_guardian_phone IS NULL OR btrim(v_guardian_phone) = '' THEN
      RETURN jsonb_build_object(
        'error', 'Your guardian must add a phone number to their Primap profile before you can join a walk.',
        'code', 'GUARDIAN_PHONE_REQUIRED'
      );
    END IF;

    IF v_guardian_role = 'VOLUNTEER' THEN
      SELECT indemnity_acknowledged_at
      INTO v_guardian_indemnity_at
      FROM public.round_participation_requirements
      WHERE user_id = v_guardian_id AND round_id = v_round_id;

      IF v_guardian_indemnity_at IS NULL THEN
        RETURN jsonb_build_object(
          'error', 'Your guardian must sign the volunteer acknowledgement and indemnity form for this survey round before you can join a walk.',
          'code', 'GUARDIAN_INDEMNITY_REQUIRED'
        );
      END IF;
    END IF;
  END IF;

  -- Lock the slot row so concurrent joins cannot exceed capacity.
  SELECT max_volunteers INTO v_max_volunteers
  FROM public.walk_slots
  WHERE id = p_slot_id
  FOR UPDATE;

  IF v_max_volunteers IS NULL THEN
    RETURN jsonb_build_object('error', 'Slot not found');
  END IF;

  SELECT count(*) INTO v_active_count
  FROM public.slot_memberships
  WHERE slot_id = p_slot_id AND status = 'ACTIVE';

  IF v_guardian_id IS NOT NULL THEN
    SELECT id, status INTO v_guardian_membership_id, v_guardian_membership_status
    FROM public.slot_memberships
    WHERE slot_id = p_slot_id AND user_id = v_guardian_id;

    v_guardian_needs_seat := v_guardian_membership_status IS DISTINCT FROM 'ACTIVE';
  END IF;

  IF v_guardian_needs_seat AND v_active_count + 2 > v_max_volunteers THEN
    RETURN jsonb_build_object('error', 'This walk does not have room for you and your guardian.');
  END IF;

  IF v_active_count >= v_max_volunteers THEN
    RETURN jsonb_build_object('error', 'This walk slot is full.');
  END IF;

  SELECT id, status INTO v_existing_membership_id, v_existing_status
  FROM public.slot_memberships
  WHERE slot_id = p_slot_id AND user_id = p_user_id;

  IF v_existing_membership_id IS NOT NULL THEN
    IF v_existing_status = 'ACTIVE' THEN
      RETURN jsonb_build_object('error', 'You have already joined this walk.');
    END IF;

    UPDATE public.slot_memberships
    SET status = 'ACTIVE', cancelled_at = NULL, joined_at = now()
    WHERE id = v_existing_membership_id;
    v_membership_id := v_existing_membership_id;
  ELSE
    INSERT INTO public.slot_memberships (slot_id, user_id, status)
    VALUES (p_slot_id, p_user_id, 'ACTIVE')
    RETURNING id INTO v_membership_id;
  END IF;

  IF v_guardian_needs_seat THEN
    IF v_guardian_membership_id IS NOT NULL THEN
      UPDATE public.slot_memberships
      SET status = 'ACTIVE', cancelled_at = NULL, joined_at = now()
      WHERE id = v_guardian_membership_id;
    ELSE
      INSERT INTO public.slot_memberships (slot_id, user_id, status)
      VALUES (p_slot_id, v_guardian_id, 'ACTIVE');
    END IF;
  END IF;

  INSERT INTO public.observations (slot_id, status)
  VALUES (p_slot_id, 'DRAFT')
  ON CONFLICT (slot_id) DO NOTHING
  RETURNING id INTO v_observation_id;

  IF v_observation_id IS NULL THEN
    SELECT id INTO v_observation_id
    FROM public.observations
    WHERE slot_id = p_slot_id;
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'membership_id', v_membership_id,
    'observation_id', v_observation_id,
    'guardian_user_id', v_guardian_id,
    'guardian_joined', v_guardian_needs_seat
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.cancel_slot_with_draft_cleanup(
  p_slot_id uuid,
  p_cancellation_reason text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
declare
  v_user_id uuid := auth.uid();
  v_membership_id uuid;
  v_now timestamptz := now();
  v_slot record;
  v_is_late boolean := false;
  v_reason text := nullif(btrim(p_cancellation_reason), '');
  v_removed_minor_ids jsonb;
begin
  if v_user_id is null then
    return jsonb_build_object('error', 'Not authenticated');
  end if;

  select id
  into v_membership_id
  from public.slot_memberships
  where slot_id = p_slot_id
    and user_id = v_user_id
    and status = 'ACTIVE'
  limit 1
  for update;

  if v_membership_id is null then
    return jsonb_build_object('error', 'You are not actively joined to this walk.');
  end if;

  if exists (
    select 1
    from public.observations
    where slot_id = p_slot_id
      and status = 'SUBMITTED'
  ) then
    return jsonb_build_object('error', 'You can''t cancel this walk after the shared report has been submitted.');
  end if;

  select id, round_id, walk_date, start_time, location_name, reminder_sent_at
  into v_slot
  from public.walk_slots
  where id = p_slot_id;

  if v_slot.id is null then
    return jsonb_build_object('error', 'Walk slot not found.');
  end if;

  v_is_late := v_slot.reminder_sent_at is not null;

  if v_is_late and v_reason is null then
    return jsonb_build_object('error', 'Please provide a reason for this late cancellation.');
  end if;

  if length(coalesce(v_reason, '')) > 1000 then
    return jsonb_build_object('error', 'Cancellation reason must be 1000 characters or fewer.');
  end if;

  update public.slot_memberships
  set status = 'CANCELLED',
      cancelled_at = v_now
  where id = v_membership_id;

  with removed as (
    update public.slot_memberships membership
    set status = 'CANCELLED',
        cancelled_at = v_now
    from public.round_participation_requirements requirement,
      public.profiles guardian
    where membership.slot_id = p_slot_id
      and membership.status = 'ACTIVE'
      and requirement.user_id = membership.user_id
      and requirement.round_id = v_slot.round_id
      and guardian.id = v_user_id
      and requirement.guardian_email = lower(guardian.email)
    returning membership.user_id
  )
  select coalesce(jsonb_agg(user_id), '[]'::jsonb)
  into v_removed_minor_ids
  from removed;

  if v_is_late then
    insert into public.user_audit_logs (
      user_id,
      actor_id,
      event_type,
      reason,
      slot_id,
      round_id,
      metadata,
      occurred_at
    )
    values (
      v_user_id,
      v_user_id,
      'LATE_WALK_CANCELLATION',
      v_reason,
      p_slot_id,
      v_slot.round_id,
      jsonb_build_object(
        'location_name', v_slot.location_name,
        'walk_date', v_slot.walk_date,
        'start_time', v_slot.start_time,
        'reminder_sent_at', v_slot.reminder_sent_at
      ),
      v_now
    );
  end if;

  return jsonb_build_object(
    'success', true,
    'deleted_draft_count', 0,
    'file_paths', '[]'::jsonb,
    'removed_minor_ids', v_removed_minor_ids
  );
end;
$$;
