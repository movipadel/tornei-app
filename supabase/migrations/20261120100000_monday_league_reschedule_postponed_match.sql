-- A recovery changes one match's effective datetime, never its original round date.
CREATE FUNCTION public.league_reschedule_postponed_match(
  p_actor_id uuid,
  p_match_id uuid,
  p_expected_schedule_version integer,
  p_local_date date,
  p_local_time time without time zone,
  p_venue_id uuid,
  p_reason text
) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SET search_path=pg_catalog,public AS $$
DECLARE
  v_match record;
  v_round_id uuid;
  v_round_version integer;
  v_instant timestamptz;
  v_local_timestamp timestamp without time zone;
  v_reason text := btrim(coalesce(p_reason, ''));
BEGIN
  PERFORM public.league_assert_admin(p_actor_id);
  -- Match the official scheduler's lock order: round, then match. Bumping the
  -- round version invalidates a concurrent whole-round save that passed its
  -- HTTP precheck before this recovery was committed.
  SELECT round_id INTO v_round_id FROM public.league_matches WHERE id=p_match_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='ML_RECOVERY_MATCH_STATE_INVALID';
  END IF;
  SELECT schedule_version INTO v_round_version
    FROM public.league_rounds WHERE id=v_round_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='ML_RECOVERY_MATCH_STATE_INVALID';
  END IF;
  SELECT m.*, ph.season_id, ph.code AS phase_code, ph.status AS phase_status,
    s.status AS season_status, rd.play_date AS original_round_date
  INTO v_match
  FROM public.league_matches m
  JOIN public.league_phases ph ON ph.id=m.phase_id
  JOIN public.league_seasons s ON s.id=ph.season_id
  JOIN public.league_rounds rd ON rd.id=m.round_id
  WHERE m.id=p_match_id FOR UPDATE OF m,ph,s;

  IF NOT FOUND OR v_match.schedule_version<>p_expected_schedule_version THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='ML_SCHEDULE_VERSION_CONFLICT';
  END IF;
  IF v_match.match_status<>'postponed' OR v_match.current_result_id IS NOT NULL
     OR v_match.current_special_outcome_id IS NOT NULL
     OR v_match.scheduled_at IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='ML_RECOVERY_MATCH_STATE_INVALID';
  END IF;
  IF v_match.season_status NOT IN ('phase1','phase2')
     OR v_match.phase_status NOT IN ('generated','in_progress')
     OR (v_match.season_status='phase1' AND v_match.phase_code<>'phase1')
     OR (v_match.season_status='phase2' AND v_match.phase_code NOT IN ('serie_a','serie_b')) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='ML_RESULT_SEASON_INACTIVE';
  END IF;
  IF v_reason='' OR char_length(v_reason)>1000 OR p_local_date IS NULL
     OR p_local_time IS NULL OR p_venue_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='ML_RECOVERY_DETAILS_INVALID';
  END IF;
  PERFORM 1 FROM public.league_venues WHERE id=p_venue_id AND is_active;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='ML_RECOVERY_VENUE_INVALID';
  END IF;

  v_local_timestamp := p_local_date + p_local_time;
  v_instant := v_local_timestamp AT TIME ZONE 'Europe/Rome';
  IF v_instant AT TIME ZONE 'Europe/Rome' <> v_local_timestamp
     OR now() >= v_instant - interval '1 hour' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='ML_RECOVERY_DATE_INVALID';
  END IF;

  -- The existing scheduled-match rules now apply to this recovery. A prior
  -- revealed lineup is reopened explicitly and recorded with the reason.
  UPDATE public.league_matches SET
    match_status='scheduled', venue_id=p_venue_id, scheduled_at=v_instant,
    lineups_locked_at=NULL, lineups_reopened_at=now(),
    schedule_version=schedule_version+1, updated_at=now()
  WHERE id=p_match_id;
  UPDATE public.league_rounds SET schedule_version=schedule_version+1, updated_at=now()
    WHERE id=v_round_id;
  INSERT INTO public.league_audit_events(
    season_id,entity_type,entity_id,event_type,actor_type,actor_staff_id,
    before_data,after_data,reason
  ) VALUES (
    v_match.season_id,'match',p_match_id,'match_rescheduled','staff',p_actor_id,
    jsonb_build_object('status',v_match.match_status,'scheduled_at',v_match.scheduled_at,
      'original_round_date',v_match.original_round_date,'round_id',v_match.round_id,
      'round_schedule_version',v_round_version,
      'lineups_locked_at',v_match.lineups_locked_at),
    jsonb_build_object('status','scheduled','scheduled_at',v_instant,
      'venue_id',p_venue_id,'round_id',v_match.round_id,
      'round_schedule_version',v_round_version+1,'lineups_reopened',true),v_reason
  );
  RETURN jsonb_build_object('ok',true,'match_id',p_match_id,
    'scheduled_at',v_instant,'round_id',v_match.round_id,
    'schedule_version',v_match.schedule_version+1,
    'round_schedule_version',v_round_version+1);
EXCEPTION WHEN unique_violation THEN
  RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='ML_SCHEDULE_SLOT_CONFLICT';
END; $$;

REVOKE ALL ON FUNCTION public.league_reschedule_postponed_match(uuid,uuid,integer,date,time without time zone,uuid,text)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.league_reschedule_postponed_match(uuid,uuid,integer,date,time without time zone,uuid,text)
  TO service_role;
