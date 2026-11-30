-- Forward-only lifecycle hardening after the unpublished single-match recovery RPC.
-- An undated postponement is informational; only a newly scheduled effective
-- datetime opens the ordinary captain lineup and result windows.
CREATE OR REPLACE FUNCTION public.league_lineup_actionable(
  p_status text, p_scheduled_at timestamptz, p_locked_at timestamptz,
  p_result_id uuid, p_special_id uuid, p_season_status text,
  p_phase_code text, p_phase_status text
) RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog,public AS $$
  SELECT p_result_id IS NULL AND p_special_id IS NULL
    AND p_season_status IN ('draft','phase1','phase2')
    AND p_phase_status IN ('generated','in_progress')
    AND ((p_season_status IN ('draft','phase1') AND p_phase_code='phase1')
      OR (p_season_status='phase2' AND p_phase_code IN ('serie_a','serie_b')))
    AND p_status='scheduled' AND p_scheduled_at IS NOT NULL
      AND p_locked_at IS NULL AND now()<p_scheduled_at-interval '1 hour';
$$;

CREATE OR REPLACE FUNCTION public.league_captain_submit_result(
  p_actor_user_id uuid,p_match_id uuid,p_sets jsonb
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SET search_path=pg_catalog,public AS $$
DECLARE v_match record; v_totals jsonb; v_result_id uuid:=gen_random_uuid(); v_set jsonb; v_number integer:=0;
BEGIN
  SELECT m.*,ph.season_id,ph.status AS phase_status,s.status AS season_status
    INTO v_match FROM public.league_matches m
    JOIN public.league_phases ph ON ph.id=m.phase_id
    JOIN public.league_seasons s ON s.id=ph.season_id
    WHERE m.id=p_match_id FOR UPDATE OF m,ph,s;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='ML_MATCH_NOT_FOUND'; END IF;
  IF p_actor_user_id IS NULL OR NOT public.league_is_captain(p_actor_user_id,v_match.home_team_id) THEN
    RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='ML_HOME_CAPTAIN_REQUIRED'; END IF;
  IF v_match.season_status NOT IN ('phase1','phase2') OR v_match.phase_status NOT IN ('generated','in_progress') THEN
    RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='ML_RESULT_SEASON_INACTIVE'; END IF;
  IF NOT (
    v_match.match_status='scheduled' AND v_match.scheduled_at IS NOT NULL AND now()>=v_match.scheduled_at
  ) THEN
    RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='ML_RESULT_SUBMISSION_NOT_OPEN'; END IF;
  IF v_match.current_result_id IS NOT NULL OR v_match.current_special_outcome_id IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='ML_RESULT_ALREADY_EXISTS'; END IF;
  v_totals:=public.league_validate_match_sets(p_sets);
  INSERT INTO public.league_result_submissions(
    id,match_id,revision,status,submitter_type,submitted_by_user_id,
    home_sets_won,away_sets_won,home_games_won,away_games_won
  ) VALUES (
    v_result_id,p_match_id,1,'submitted','captain',p_actor_user_id,
    (v_totals->>'homeSetsWon')::integer,(v_totals->>'awaySetsWon')::integer,
    (v_totals->>'homeGamesWon')::integer,(v_totals->>'awayGamesWon')::integer
  );
  FOR v_set IN SELECT value FROM jsonb_array_elements(p_sets) LOOP
    v_number:=v_number+1;
    INSERT INTO public.league_match_sets(result_submission_id,set_number,home_games,away_games)
      VALUES(v_result_id,v_number,(v_set->>'homeGames')::integer,(v_set->>'awayGames')::integer);
  END LOOP;
  -- The normal result state machine owns standings and later confirmation.
  UPDATE public.league_matches SET current_result_id=v_result_id,match_status='submitted',updated_at=now()
    WHERE id=p_match_id;
  INSERT INTO public.league_audit_events(season_id,entity_type,entity_id,event_type,actor_type,actor_user_id,after_data)
    VALUES(v_match.season_id,'match',p_match_id,'captain_result_submitted','user',p_actor_user_id,
      jsonb_build_object('result_id',v_result_id,'revision',1,'status','submitted'));
  RETURN jsonb_build_object('ok',true,'result_id',v_result_id,'revision',1,'status','submitted',
    'contest_deadline',(SELECT submitted_at+interval '48 hours' FROM public.league_result_submissions WHERE id=v_result_id));
END; $$;

CREATE OR REPLACE FUNCTION public.league_get_captain_result_matches(p_user_id uuid,p_team_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path=pg_catalog,public AS $$
DECLARE v_season_id uuid; v_items jsonb;
BEGIN
  SELECT season_id INTO v_season_id FROM public.league_teams WHERE id=p_team_id;
  IF NOT FOUND OR p_user_id IS NULL OR NOT public.league_is_captain(p_user_id,p_team_id) THEN RETURN NULL; END IF;

  SELECT coalesce(jsonb_agg(item ORDER BY priority,sort_time DESC,match_id),'[]'::jsonb)
    INTO v_items FROM (
    SELECT m.id AS match_id,coalesce(r.submitted_at,m.scheduled_at) AS sort_time,
      CASE WHEN m.away_team_id=p_team_id AND r.status='submitted' AND now()<r.submitted_at+interval '48 hours' THEN 0
        WHEN m.home_team_id=p_team_id AND m.current_result_id IS NULL THEN 1 ELSE 2 END AS priority,
      jsonb_build_object(
        'matchId',m.id,'roundNumber',rd.round_number,'opponentName',o.name,
        'status',m.match_status,'scheduledAt',m.scheduled_at,'resultId',m.current_result_id,
        'isAwayCaptain',m.away_team_id=p_team_id,
        'canSubmitResult',m.home_team_id=p_team_id AND m.current_result_id IS NULL
          AND m.current_special_outcome_id IS NULL AND
          (m.match_status='scheduled' AND m.scheduled_at IS NOT NULL AND now()>=m.scheduled_at),
        'canContestResult',m.away_team_id=p_team_id AND r.status='submitted'
          AND r.submitter_type='captain' AND now()<r.submitted_at+interval '48 hours'
          AND NOT EXISTS(SELECT 1 FROM public.league_result_contests c
            WHERE c.result_submission_id=r.id AND c.status='open'),
        'effectiveStatus',CASE WHEN r.id IS NOT NULL THEN public.league_effective_result_status(r.id) ELSE NULL END,
        'submittedAt',r.submitted_at,'contestDeadline',r.submitted_at+interval '48 hours',
        'summary',CASE WHEN r.id IS NOT NULL THEN r.home_sets_won::text||'–'||r.away_sets_won::text ELSE NULL END,
        'sets',coalesce((SELECT jsonb_agg(jsonb_build_object('number',st.set_number,
          'homeGames',st.home_games,'awayGames',st.away_games) ORDER BY st.set_number)
          FROM public.league_match_sets st WHERE st.result_submission_id=r.id),'[]'::jsonb),
        'contestSubmitted',EXISTS(SELECT 1 FROM public.league_result_contests c
          WHERE c.result_submission_id=r.id AND c.opened_by_user_id=p_user_id)
      ) AS item
    FROM public.league_matches m
    JOIN public.league_phases ph ON ph.id=m.phase_id AND ph.season_id=v_season_id
    JOIN public.league_seasons s ON s.id=ph.season_id
    JOIN public.league_rounds rd ON rd.id=m.round_id
    JOIN public.league_teams o ON o.id=CASE WHEN m.home_team_id=p_team_id THEN m.away_team_id ELSE m.home_team_id END
    LEFT JOIN public.league_result_submissions r ON r.id=m.current_result_id
    WHERE p_team_id IN (m.home_team_id,m.away_team_id)
      AND s.status IN ('phase1','phase2') AND ph.status IN ('generated','in_progress')
      AND ((s.status='phase1' AND ph.code='phase1')
        OR (s.status='phase2' AND ph.code IN ('serie_a','serie_b')))
      AND (
        (m.home_team_id=p_team_id AND m.current_result_id IS NULL
          AND m.current_special_outcome_id IS NULL AND
          (m.match_status='scheduled' AND m.scheduled_at IS NOT NULL AND now()>=m.scheduled_at))
        OR (r.status IN ('submitted','contested') AND
          (r.status='contested' OR now()<r.submitted_at+interval '48 hours'))
      )
  ) q;
  RETURN v_items;
END; $$;

CREATE OR REPLACE FUNCTION public.league_schedule_round(
    p_actor_id uuid, p_round_id uuid, p_expected_schedule_version integer,
    p_play_date date, p_assignments jsonb
) RETURNS jsonb
    LANGUAGE plpgsql VOLATILE
    SET search_path TO pg_catalog, public
AS $function$
DECLARE
    v_round record;
    v_item jsonb;
    v_match record;
    v_slot record;
    v_assigned integer := 0;
    v_total integer;
    v_instant timestamptz;
    v_before jsonb;
BEGIN
    PERFORM public.league_assert_admin(p_actor_id);
    SELECT r.*, p.season_id, p.status AS phase_status INTO v_round
      FROM public.league_rounds r JOIN public.league_phases p ON p.id = r.phase_id
      WHERE r.id = p_round_id FOR UPDATE OF r, p;
    IF NOT FOUND OR v_round.phase_status NOT IN ('generated','in_progress') THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'ML_SCHEDULE_ROUND_INVALID';
    END IF;
    IF v_round.schedule_version <> p_expected_schedule_version THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'ML_SCHEDULE_VERSION_CONFLICT';
    END IF;
    IF p_play_date IS NULL OR extract(isodow FROM p_play_date) <> 1 THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'ML_ROUND_DATE_NOT_MONDAY';
    END IF;
    IF jsonb_typeof(p_assignments) <> 'array' THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'ML_SCHEDULE_ASSIGNMENTS_INVALID';
    END IF;
    PERFORM 1 FROM public.league_matches WHERE round_id = p_round_id ORDER BY id FOR UPDATE;
    -- A postponed match or an already scheduled recovery must not be reset by
    -- the ordinary Monday round editor, including a direct service-role RPC call.
    IF EXISTS (
      SELECT 1 FROM public.league_matches m
      WHERE m.round_id = p_round_id
        AND (m.match_status = 'postponed' OR EXISTS (
          SELECT 1 FROM public.league_audit_events a
          WHERE a.entity_type = 'match' AND a.entity_id = m.id
            AND a.event_type = 'match_rescheduled'
        ))
    ) THEN
      RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='ML_RECOVERY_ROUND_PROTECTED';
    END IF;
    SELECT count(*) INTO v_total FROM public.league_matches WHERE round_id = p_round_id;
    IF v_total > 8 OR jsonb_array_length(p_assignments) <> v_total
       OR (SELECT count(DISTINCT value->>'matchId') FROM jsonb_array_elements(p_assignments)) <> v_total
       OR EXISTS (
         (SELECT id::text FROM public.league_matches WHERE round_id = p_round_id
          EXCEPT SELECT value->>'matchId' FROM jsonb_array_elements(p_assignments))
       ) THEN RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'ML_SCHEDULE_ASSIGNMENTS_INVALID'; END IF;
    IF (SELECT count(*) FROM jsonb_array_elements(p_assignments) WHERE nullif(value->>'venueSlotId','') IS NOT NULL)
       <> (SELECT count(DISTINCT value->>'venueSlotId') FROM jsonb_array_elements(p_assignments) WHERE nullif(value->>'venueSlotId','') IS NOT NULL) THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'ML_SCHEDULE_SLOT_DUPLICATE';
    END IF;
    SELECT jsonb_agg(jsonb_build_object('id',id,'venue_id',venue_id,'scheduled_at',scheduled_at,'schedule_version',schedule_version,'status',match_status) ORDER BY id)
      INTO v_before FROM public.league_matches WHERE round_id = p_round_id;

    FOR v_item IN SELECT value FROM jsonb_array_elements(p_assignments)
    LOOP
      SELECT * INTO v_match FROM public.league_matches WHERE id = (v_item->>'matchId')::uuid AND round_id = p_round_id;
      IF v_match.match_status NOT IN ('unscheduled','scheduled','postponed') THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'ML_SCHEDULE_MATCH_STATE_INVALID';
      END IF;
      IF nullif(v_item->>'venueSlotId','') IS NULL THEN
        UPDATE public.league_matches SET venue_id=NULL, scheduled_at=NULL, match_status='unscheduled',
          schedule_version=schedule_version+1 WHERE id=v_match.id;
      ELSE
        SELECT s.id,s.venue_id,s.local_time INTO v_slot FROM public.league_venue_slots s
          JOIN public.league_venues v ON v.id=s.venue_id
          WHERE s.id=(v_item->>'venueSlotId')::uuid AND s.is_active AND v.is_active AND s.weekday=1;
        IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='ML_OFFICIAL_SLOT_INVALID'; END IF;
        v_instant := (p_play_date + v_slot.local_time) AT TIME ZONE 'Europe/Rome';
        UPDATE public.league_matches SET venue_id=v_slot.venue_id,scheduled_at=v_instant,
          match_status='scheduled',schedule_version=schedule_version+1 WHERE id=v_match.id;
        v_assigned := v_assigned+1;
      END IF;
    END LOOP;
    UPDATE public.league_rounds SET play_date=p_play_date,
      status=CASE WHEN v_assigned=v_total THEN 'scheduled' ELSE 'scheduling' END,
      schedule_version=schedule_version+1,updated_at=now() WHERE id=p_round_id;
    UPDATE public.league_phases SET status='in_progress',updated_at=now() WHERE id=v_round.phase_id AND status='generated';
    INSERT INTO public.league_audit_events(season_id,entity_type,entity_id,event_type,actor_type,actor_staff_id,before_data,after_data)
    VALUES(v_round.season_id,'round',p_round_id,'round_schedule_saved','staff',p_actor_id,
      jsonb_build_object('play_date',v_round.play_date,'schedule_version',v_round.schedule_version,'matches',coalesce(v_before,'[]'::jsonb)),
      jsonb_build_object('play_date',p_play_date,'schedule_version',v_round.schedule_version+1,'assigned_matches',v_assigned,'total_matches',v_total));
    RETURN jsonb_build_object('ok',true,'round_id',p_round_id,'schedule_version',v_round.schedule_version+1,'scheduled_matches',v_assigned,'total_matches',v_total);
EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='ML_SCHEDULE_SLOT_CONFLICT';
END;
$function$;
REVOKE ALL ON FUNCTION
  public.league_lineup_actionable(text,timestamptz,timestamptz,uuid,uuid,text,text,text),
  public.league_captain_submit_result(uuid,uuid,jsonb),
  public.league_get_captain_result_matches(uuid,uuid),
  public.league_schedule_round(uuid,uuid,integer,date,jsonb)
FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION
  public.league_lineup_actionable(text,timestamptz,timestamptz,uuid,uuid,text,text,text),
  public.league_captain_submit_result(uuid,uuid,jsonb),
  public.league_get_captain_result_matches(uuid,uuid),
  public.league_schedule_round(uuid,uuid,integer,date,jsonb)
TO service_role;