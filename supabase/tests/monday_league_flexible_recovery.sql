\set ON_ERROR_STOP on
BEGIN;

-- Synthetic G3/G4 incident. The transaction is always rolled back.
INSERT INTO public.users(id,full_name,phone,email,gender) VALUES
 ('a7100000-0000-4000-8000-000000000001','Recovery Captain A','+390000009701','recovery-a@example.invalid','M'),
 ('a7100000-0000-4000-8000-000000000002','Recovery Player A','+390000009702','recovery-pa@example.invalid','M'),
 ('a7100000-0000-4000-8000-000000000003','Recovery Captain B','+390000009703','recovery-b@example.invalid','F'),
 ('a7100000-0000-4000-8000-000000000004','Recovery Player B','+390000009704','recovery-pb@example.invalid','F'),
 ('a7100000-0000-4000-8000-000000000005','Recovery Captain C','+390000009705','recovery-c@example.invalid','M'),
 ('a7100000-0000-4000-8000-000000000006','Recovery Player C','+390000009706','recovery-pc@example.invalid','M'),
 ('a7100000-0000-4000-8000-000000000007','Recovery Captain D','+390000009707','recovery-d@example.invalid','F'),
 ('a7100000-0000-4000-8000-000000000008','Recovery Player D','+390000009708','recovery-pd@example.invalid','F');
INSERT INTO public.staff_users(id,full_name,email,role,is_active)
 VALUES ('a7200000-0000-4000-8000-000000000001','Recovery Admin','recovery-admin@example.invalid','admin',true);
INSERT INTO public.league_seasons(id,name,slug,status)
 VALUES ('a7300000-0000-4000-8000-000000000001','Recovery Season','recovery-season','phase1');
SET CONSTRAINTS ALL DEFERRED;
INSERT INTO public.league_teams(id,season_id,name,slug,captain_player_id) VALUES
 ('a7400000-0000-4000-8000-000000000001','a7300000-0000-4000-8000-000000000001','Recovery A','recovery-a','a7500000-0000-4000-8000-000000000001'),
 ('a7400000-0000-4000-8000-000000000002','a7300000-0000-4000-8000-000000000001','Recovery B','recovery-b','a7500000-0000-4000-8000-000000000003'),
 ('a7400000-0000-4000-8000-000000000003','a7300000-0000-4000-8000-000000000001','Recovery C','recovery-c','a7500000-0000-4000-8000-000000000005'),
 ('a7400000-0000-4000-8000-000000000004','a7300000-0000-4000-8000-000000000001','Recovery D','recovery-d','a7500000-0000-4000-8000-000000000007');
INSERT INTO public.league_team_players(id,team_id,display_name,user_id) VALUES
 ('a7500000-0000-4000-8000-000000000001','a7400000-0000-4000-8000-000000000001','Recovery Captain A','a7100000-0000-4000-8000-000000000001'),
 ('a7500000-0000-4000-8000-000000000002','a7400000-0000-4000-8000-000000000001','Recovery Player A','a7100000-0000-4000-8000-000000000002'),
 ('a7500000-0000-4000-8000-000000000003','a7400000-0000-4000-8000-000000000002','Recovery Captain B','a7100000-0000-4000-8000-000000000003'),
 ('a7500000-0000-4000-8000-000000000004','a7400000-0000-4000-8000-000000000002','Recovery Player B','a7100000-0000-4000-8000-000000000004'),
 ('a7500000-0000-4000-8000-000000000005','a7400000-0000-4000-8000-000000000003','Recovery Captain C','a7100000-0000-4000-8000-000000000005'),
 ('a7500000-0000-4000-8000-000000000006','a7400000-0000-4000-8000-000000000003','Recovery Player C','a7100000-0000-4000-8000-000000000006'),
 ('a7500000-0000-4000-8000-000000000007','a7400000-0000-4000-8000-000000000004','Recovery Captain D','a7100000-0000-4000-8000-000000000007'),
 ('a7500000-0000-4000-8000-000000000008','a7400000-0000-4000-8000-000000000004','Recovery Player D','a7100000-0000-4000-8000-000000000008');
INSERT INTO public.league_phases(id,season_id,code,name,sequence,status)
 VALUES ('a7600000-0000-4000-8000-000000000001','a7300000-0000-4000-8000-000000000001','phase1','Fase 1',1,'in_progress');
INSERT INTO public.league_phase_teams(phase_id,team_id,seed_position,tie_break_order) VALUES
 ('a7600000-0000-4000-8000-000000000001','a7400000-0000-4000-8000-000000000001',1,1),
 ('a7600000-0000-4000-8000-000000000001','a7400000-0000-4000-8000-000000000002',2,2),
 ('a7600000-0000-4000-8000-000000000001','a7400000-0000-4000-8000-000000000003',3,3),
 ('a7600000-0000-4000-8000-000000000001','a7400000-0000-4000-8000-000000000004',4,4);
INSERT INTO public.league_rounds(id,phase_id,round_number,status) VALUES
 ('a7700000-0000-4000-8000-000000000003','a7600000-0000-4000-8000-000000000001',3,'scheduled'),
 ('a7700000-0000-4000-8000-000000000004','a7600000-0000-4000-8000-000000000001',4,'scheduled'),
 ('a7700000-0000-4000-8000-000000000005','a7600000-0000-4000-8000-000000000001',5,'scheduled');
INSERT INTO public.league_matches(id,phase_id,round_id,home_team_id,away_team_id,venue_id,scheduled_at,match_status)
SELECT x.id::uuid,'a7600000-0000-4000-8000-000000000001',x.round_id::uuid,
 x.home_id::uuid,x.away_id::uuid,v.id,now()+x.offset_value,'scheduled'
FROM (VALUES
 ('a7800000-0000-4000-8000-000000000003','a7700000-0000-4000-8000-000000000003','a7400000-0000-4000-8000-000000000001','a7400000-0000-4000-8000-000000000002',interval '4 hours'),
 ('a7800000-0000-4000-8000-000000000007','a7700000-0000-4000-8000-000000000003','a7400000-0000-4000-8000-000000000003','a7400000-0000-4000-8000-000000000004',interval '6 hours'),
 ('a7800000-0000-4000-8000-000000000004','a7700000-0000-4000-8000-000000000004','a7400000-0000-4000-8000-000000000001','a7400000-0000-4000-8000-000000000003',interval '8 hours'),
 ('a7800000-0000-4000-8000-000000000006','a7700000-0000-4000-8000-000000000004','a7400000-0000-4000-8000-000000000002','a7400000-0000-4000-8000-000000000004',interval '9 hours'),
 ('a7800000-0000-4000-8000-000000000005','a7700000-0000-4000-8000-000000000005','a7400000-0000-4000-8000-000000000001','a7400000-0000-4000-8000-000000000004',interval '12 hours')
) x(id,round_id,home_id,away_id,offset_value)
CROSS JOIN LATERAL (SELECT id FROM public.league_venues ORDER BY code LIMIT 1) v;
INSERT INTO public.league_match_team_slots(match_id,round_id,team_id,side)
SELECT id,round_id,home_team_id,'home' FROM public.league_matches WHERE phase_id='a7600000-0000-4000-8000-000000000001'
UNION ALL SELECT id,round_id,away_team_id,'away' FROM public.league_matches WHERE phase_id='a7600000-0000-4000-8000-000000000001';
SET CONSTRAINTS ALL IMMEDIATE;
SET LOCAL ROLE service_role;
SET CONSTRAINTS ALL DEFERRED;

UPDATE public.league_rounds SET play_date=date_trunc('week',now() AT TIME ZONE 'Europe/Rome')::date+7
  WHERE id='a7700000-0000-4000-8000-000000000003';

DO $test$
DECLARE
  admin constant uuid := 'a7200000-0000-4000-8000-000000000001';
  captain constant uuid := 'a7100000-0000-4000-8000-000000000001';
  team constant uuid := 'a7400000-0000-4000-8000-000000000001';
  match_id constant uuid := 'a7800000-0000-4000-8000-000000000003';
  original_round constant uuid := 'a7700000-0000-4000-8000-000000000003';
  venue uuid;
  base_monday date := date_trunc('week',now() AT TIME ZONE 'Europe/Rome')::date + 7;
  dates date[];
  test_date date;
  local_time timestamp without time zone;
  outcome jsonb;
  lineups jsonb;
  results jsonb;
  original_date date;
  failed boolean;
BEGIN
  SELECT venue_id INTO venue FROM public.league_matches WHERE id=match_id;
  UPDATE public.league_matches SET scheduled_at=(base_monday+'20:00'::time) AT TIME ZONE 'Europe/Rome'
    WHERE id=match_id;
  PERFORM public.league_set_match_workflow_state(admin,match_id,1,'postponed','Test rinvio');
  UPDATE public.league_matches SET lineups_locked_at=now() WHERE id=match_id;

  -- An undated postponement is informational, even through direct RPC calls.
  lineups := public.league_get_captain_lineup_matches(captain,team);
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(lineups) item
    WHERE item->>'matchId'=match_id::text AND item->>'status'='postponed'
      AND NOT (item->>'canSubmitLineup')::boolean) THEN
    RAISE EXCEPTION 'POSTPONED_LINEUP_READ_OPEN';
  END IF;
  failed := false;
  BEGIN
    PERFORM public.league_write_lineup(captain,NULL,match_id,team,
      ARRAY['a7500000-0000-4000-8000-000000000001',
            'a7500000-0000-4000-8000-000000000002']::uuid[],NULL);
  EXCEPTION WHEN OTHERS THEN failed := SQLERRM='ML_LINEUP_LOCKED'; END;
  IF NOT failed THEN RAISE EXCEPTION 'POSTPONED_LINEUP_WRITE_OPEN'; END IF;
  results := public.league_get_captain_result_matches(captain,team);
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(results) item
    WHERE item->>'matchId'=match_id::text) THEN
    RAISE EXCEPTION 'POSTPONED_RESULT_READ_OPEN';
  END IF;
  failed := false;
  BEGIN
    PERFORM public.league_captain_submit_result(captain,match_id,
      '[{"homeGames":6,"awayGames":0},{"homeGames":6,"awayGames":0}]'::jsonb);
  EXCEPTION WHEN OTHERS THEN failed := SQLERRM='ML_RESULT_SUBMISSION_NOT_OPEN'; END;
  IF NOT failed THEN RAISE EXCEPTION 'POSTPONED_RESULT_WRITE_OPEN'; END IF;

  -- Existing official-round scheduling must still reject a Tuesday.
  failed := false;
  BEGIN
    PERFORM public.league_schedule_round(admin,original_round,1,base_monday+1,'[]'::jsonb);
  EXCEPTION WHEN OTHERS THEN failed := SQLERRM='ML_ROUND_DATE_NOT_MONDAY'; END;
  IF NOT failed THEN RAISE EXCEPTION 'NORMAL_MONDAY_RULE_LOST'; END IF;

  -- The original round's venue/time slot may already be occupied elsewhere.
  SELECT scheduled_at AT TIME ZONE 'Europe/Rome' INTO local_time
    FROM public.league_matches WHERE id='a7800000-0000-4000-8000-000000000004';
  failed := false;
  BEGIN
    PERFORM public.league_reschedule_postponed_match(admin,match_id,2,
      local_time::date,local_time::time,venue,'Test conflitto sede');
  EXCEPTION WHEN OTHERS THEN failed := SQLERRM='ML_SCHEDULE_SLOT_CONFLICT'; END;
  IF NOT failed THEN RAISE EXCEPTION 'VENUE_COLLISION_NOT_REJECTED'; END IF;

  -- Tuesday, Wednesday, Friday, weekend, following Tuesday, weeks later.
  dates := ARRAY[base_monday+1,base_monday+2,base_monday+4,
    base_monday+5,base_monday+6,base_monday+8,base_monday+22];
  FOREACH test_date IN ARRAY dates LOOP
    outcome := public.league_reschedule_postponed_match(admin,match_id,
      (SELECT schedule_version FROM public.league_matches WHERE id=match_id),
      test_date,'20:00',venue,'Recupero concordato');
    IF (SELECT match_status FROM public.league_matches WHERE id=match_id)<>'scheduled'
       OR (SELECT round_id FROM public.league_matches WHERE id=match_id)<>original_round
       OR (SELECT play_date FROM public.league_rounds WHERE id=original_round)<>base_monday
       OR (SELECT lineups_locked_at FROM public.league_matches WHERE id=match_id) IS NOT NULL
       OR (SELECT scheduled_at AT TIME ZONE 'Europe/Rome' FROM public.league_matches WHERE id=match_id)
          <> test_date+'20:00'::time THEN
      RAISE EXCEPTION 'RECOVERY_STATE_WRONG %',test_date;
    END IF;
    IF test_date=dates[1] THEN
      IF (SELECT schedule_version FROM public.league_rounds WHERE id=original_round)<>2 THEN
        RAISE EXCEPTION 'ROUND_VERSION_NOT_ADVANCED';
      END IF;
      failed := false;
      BEGIN
        PERFORM public.league_schedule_round(admin,original_round,1,base_monday,'[]'::jsonb);
      EXCEPTION WHEN OTHERS THEN failed := SQLERRM='ML_SCHEDULE_VERSION_CONFLICT'; END;
      IF NOT failed THEN RAISE EXCEPTION 'CONCURRENT_ROUND_SAVE_NOT_REJECTED'; END IF;
      failed := false;
      BEGIN
        PERFORM public.league_schedule_round(admin,original_round,
          (SELECT schedule_version FROM public.league_rounds WHERE id=original_round),
          base_monday,jsonb_build_array(
            jsonb_build_object('matchId',match_id,'venueSlotId',NULL),
            jsonb_build_object('matchId','a7800000-0000-4000-8000-000000000007','venueSlotId',NULL)));
      EXCEPTION WHEN OTHERS THEN failed := SQLERRM='ML_RECOVERY_ROUND_PROTECTED'; END;
      IF NOT failed THEN RAISE EXCEPTION 'RECOVERY_OVERWRITTEN_BY_ROUND_SAVE'; END IF;
    END IF;
    SELECT (before_data->>'original_round_date')::date INTO original_date
      FROM public.league_audit_events
      WHERE entity_id=match_id AND event_type='match_rescheduled'
      ORDER BY id DESC LIMIT 1;
    IF original_date<>base_monday THEN RAISE EXCEPTION 'ORIGINAL_DATE_LOST'; END IF;
    lineups := public.league_get_captain_lineup_matches(captain,team);
    IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(lineups) item
      WHERE item->>'matchId'=match_id::text AND item->>'status'='scheduled'
        AND (item->>'canSubmitLineup')::boolean
        AND (item->>'scheduledAt')::timestamptz=(outcome->>'scheduled_at')::timestamptz) THEN
      RAISE EXCEPTION 'CAPTAIN_LINEUP_NOT_OPEN %',test_date;
    END IF;
    PERFORM public.league_write_lineup(captain,NULL,match_id,team,
      ARRAY['a7500000-0000-4000-8000-000000000001',
            'a7500000-0000-4000-8000-000000000002']::uuid[],NULL);
    lineups := public.league_get_captain_lineup_matches(captain,team);
    IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(lineups) item
      WHERE item->>'matchId'=match_id::text AND item->'ownLineup' IS NOT NULL
        AND (item->'ownLineup'->>'revision')::integer>=1) THEN
      RAISE EXCEPTION 'RECOVERY_LINEUP_NOT_PERSISTED';
    END IF;
    results := public.league_get_captain_result_matches(captain,team);
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(results) item
      WHERE item->>'matchId'=match_id::text AND (item->>'canSubmitResult')::boolean) THEN
      RAISE EXCEPTION 'RESULT_OPENED_BEFORE_EFFECTIVE_DATE %',test_date;
    END IF;
    IF test_date<>dates[array_length(dates,1)] THEN
      PERFORM public.league_set_match_workflow_state(admin,match_id,
        (SELECT schedule_version FROM public.league_matches WHERE id=match_id),
        'postponed','Nuova data concordata');
    END IF;
  END LOOP;

  failed := false;
  BEGIN
    PERFORM public.league_reschedule_postponed_match(admin,match_id,2,
      base_monday+23,'20:00',venue,'Retry non valido');
  EXCEPTION WHEN OTHERS THEN failed := SQLERRM='ML_SCHEDULE_VERSION_CONFLICT'; END;
  IF NOT failed THEN RAISE EXCEPTION 'STALE_RETRY_NOT_REJECTED'; END IF;

  -- The usual one-hour deadline applies to a recovered match.
  UPDATE public.league_matches SET scheduled_at=now()+interval '30 minutes' WHERE id=match_id;
  failed := false;
  BEGIN
    PERFORM public.league_write_lineup(captain,NULL,match_id,team,
      ARRAY['a7500000-0000-4000-8000-000000000001',
            'a7500000-0000-4000-8000-000000000002']::uuid[],NULL);
  EXCEPTION WHEN OTHERS THEN failed := SQLERRM='ML_LINEUP_LOCKED'; END;
  IF NOT failed THEN RAISE EXCEPTION 'RECOVERY_LINEUP_DEADLINE_BYPASSED'; END IF;

  -- Simulate the passage of time only inside this rolled-back fixture.
  UPDATE public.league_matches SET scheduled_at=now()-interval '2 hours' WHERE id=match_id;
  results := public.league_get_captain_result_matches(captain,team);
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(results) item
    WHERE item->>'matchId'=match_id::text AND (item->>'canSubmitResult')::boolean) THEN
    RAISE EXCEPTION 'CAPTAIN_RESULT_NOT_OPEN';
  END IF;
  PERFORM public.league_captain_submit_result(captain,match_id,
    '[{"homeGames":6,"awayGames":0},{"homeGames":6,"awayGames":0}]'::jsonb);
  results := public.league_get_captain_result_matches(
    'a7100000-0000-4000-8000-000000000003',
    'a7400000-0000-4000-8000-000000000002');
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(results) item
    WHERE item->>'matchId'=match_id::text AND (item->>'canContestResult')::boolean) THEN
    RAISE EXCEPTION 'AWAY_CONFIRMATION_WINDOW_REGRESSION';
  END IF;
  IF (SELECT match_status FROM public.league_matches WHERE id=match_id)<>'submitted'
     OR (SELECT round_id FROM public.league_matches WHERE id=match_id)<>original_round
     OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(
       public.league_get_standings('a7600000-0000-4000-8000-000000000001'::uuid)->'rows') item
       WHERE item->>'team_id'=team::text AND (item->>'points')::integer>=3) THEN
    RAISE EXCEPTION 'RESULT_STANDINGS_REGRESSION';
  END IF;
  IF (SELECT count(*) FROM public.league_result_submissions rs WHERE rs.match_id='a7800000-0000-4000-8000-000000000003'::uuid)<>1 THEN
    RAISE EXCEPTION 'DUPLICATE_RESULT_CREATED';
  END IF;
  PERFORM public.league_admin_confirm_result(admin,match_id,
    (SELECT current_result_id FROM public.league_matches WHERE id=match_id));
  IF (SELECT match_status FROM public.league_matches WHERE id=match_id)<>'confirmed'
     OR (SELECT count(*) FROM public.league_result_submissions rs WHERE rs.match_id='a7800000-0000-4000-8000-000000000003'::uuid)<>1
     OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(
       public.league_get_standings('a7600000-0000-4000-8000-000000000001'::uuid)->'rows') item
       WHERE item->>'team_id'=team::text AND (item->>'points')::integer=3) THEN
    RAISE EXCEPTION 'RESULT_CONFIRMATION_STANDINGS_REGRESSION';
  END IF;

  -- Existing production can contain a staff-submitted result with no effective
  -- match date. Create that historical shape directly in this rolled-back fixture.
  INSERT INTO public.league_matches(id,phase_id,round_id,home_team_id,away_team_id,
    scheduled_at,match_status)
  VALUES('a7800000-0000-4000-8000-000000000008',
    'a7600000-0000-4000-8000-000000000001',
    'a7700000-0000-4000-8000-000000000005',
    'a7400000-0000-4000-8000-000000000002',
    'a7400000-0000-4000-8000-000000000003',NULL,'submitted');
  INSERT INTO public.league_match_team_slots(match_id,round_id,team_id,side)
  VALUES
    ('a7800000-0000-4000-8000-000000000008','a7700000-0000-4000-8000-000000000005','a7400000-0000-4000-8000-000000000002','home'),
    ('a7800000-0000-4000-8000-000000000008','a7700000-0000-4000-8000-000000000005','a7400000-0000-4000-8000-000000000003','away');
  INSERT INTO public.league_result_submissions(id,match_id,revision,status,submitter_type,
    submitted_by_staff_id,home_sets_won,away_sets_won,home_games_won,away_games_won)
  VALUES('a7900000-0000-4000-8000-000000000008',
    'a7800000-0000-4000-8000-000000000008',1,'submitted','staff',admin,2,0,12,0);
  INSERT INTO public.league_match_sets(result_submission_id,set_number,home_games,away_games)
  VALUES
    ('a7900000-0000-4000-8000-000000000008',1,6,0),
    ('a7900000-0000-4000-8000-000000000008',2,6,0);
  UPDATE public.league_matches
  SET current_result_id='a7900000-0000-4000-8000-000000000008'
  WHERE id='a7800000-0000-4000-8000-000000000008';
  results := public.league_get_captain_result_matches(
    'a7100000-0000-4000-8000-000000000003',
    'a7400000-0000-4000-8000-000000000002');
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(results) item
    WHERE item->>'matchId'='a7800000-0000-4000-8000-000000000008'
      AND item->>'status'='submitted'
      AND item->>'resultId'='a7900000-0000-4000-8000-000000000008') THEN
    RAISE EXCEPTION 'LEGACY_SUBMITTED_NULL_DATE_HIDDEN';
  END IF;
  PERFORM public.league_admin_confirm_result(admin,
    'a7800000-0000-4000-8000-000000000008',
    'a7900000-0000-4000-8000-000000000008');
  IF NOT EXISTS (SELECT 1 FROM public.league_matches m
    JOIN public.league_result_submissions r ON r.id=m.current_result_id
    WHERE m.id='a7800000-0000-4000-8000-000000000008'
      AND m.match_status='confirmed' AND m.scheduled_at IS NULL
      AND r.status='confirmed') THEN
    RAISE EXCEPTION 'LEGACY_SUBMITTED_NULL_DATE_CONFIRMATION_REGRESSION';
  END IF;
END $test$;
SET CONSTRAINTS ALL IMMEDIATE;

ROLLBACK;
