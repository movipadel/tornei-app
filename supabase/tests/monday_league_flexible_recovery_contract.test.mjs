import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const migration = read("supabase/migrations/20261120100000_monday_league_reschedule_postponed_match.sql");
const hardening = read("supabase/migrations/20261130100000_monday_league_postponed_lifecycle_hardening.sql");
const recoveryRoute = read("src/app/api/admin/monday-league/schedule/recovery/route.ts");
const roundRoute = read("src/app/api/admin/monday-league/schedule/round/route.ts");
const calendar = read("src/app/admin/monday-league/calendario/page.tsx");
const resultsAdmin = read("src/app/admin/monday-league/risultati/page.tsx");
const recoveryForm = read("src/app/admin/monday-league/calendario/RecoveryMatchForm.tsx");
const captainMigration = read("supabase/migrations/20261107142512_monday_league_postponed_recovery_multi_match.sql");
const teamModel = read("src/lib/monday-league/public-read-model.ts");
const captainUi = read("src/components/monday-league/CaptainMatchActions.tsx");
const publicUi = read("src/components/monday-league/PublicLeagueViews.tsx");

test("Admin recovery uses its own authorized, versioned single-match RPC", () => {
  assert.match(recoveryRoute, /guardOperatorPermission\("monday_league\.manage"\)/);
  assert.match(recoveryRoute, /league_reschedule_postponed_match/);
  assert.match(recoveryRoute, /p_expected_schedule_version: version/);
  assert.match(recoveryRoute, /p_local_date: localDate/);
  assert.match(recoveryRoute, /p_local_time: localTime/);
  assert.match(migration, /league_assert_admin\(p_actor_id\)/);
  assert.match(migration, /FOR UPDATE OF m,ph,s/);
  assert.match(migration, /schedule_version<>p_expected_schedule_version/);
  assert.match(migration, /match_status<>'postponed'/);
  assert.match(migration, /current_result_id IS NOT NULL/);
  assert.match(migration, /current_special_outcome_id IS NOT NULL/);
  assert.match(migration, /REVOKE ALL ON FUNCTION public\.league_reschedule_postponed_match/);
  assert.match(migration, /TO service_role/);
});

test("recovery date is Europe/Rome local time and preserves original round", () => {
  assert.match(recoveryForm, /type="date"/);
  assert.match(recoveryForm, /type="time"/);
  assert.match(recoveryForm, /Europe\/Rome/);
  assert.doesNotMatch(recoveryForm, /isIsoMonday|weekday=1|getDay\(/);
  assert.match(migration, /AT TIME ZONE 'Europe\/Rome'/);
  assert.doesNotMatch(migration, /isodow|weekday=1/);
  assert.match(migration, /original_round_date/);
  assert.match(migration, /'round_id',v_match\.round_id/);
  assert.match(migration, /match_status='scheduled', venue_id=p_venue_id, scheduled_at=v_instant/);
  assert.match(migration, /UPDATE public\.league_rounds SET schedule_version=schedule_version\+1/);
  assert.doesNotMatch(migration, /SET play_date=/);
});

test("normal Monday scheduling cannot overwrite a recovery through the Admin route", () => {
  assert.match(calendar, /Programma recupero/);
  assert.match(calendar, /RecoveryMatchForm/);
  assert.match(resultsAdmin, /Programma recupero/);
  assert.match(resultsAdmin, /calendario\?phase=\$\{data\.phase\.id\}&match=\$\{match\.id\}/);
  assert.match(calendar, /focusMatchId/);
  assert.match(calendar, /isIsoMonday\(playDate\)/);
  assert.match(calendar, /data\.recoveryMatchIds\.includes\(match\.id\)/);
  assert.match(roundRoute, /match\.match_status === "postponed"/);
  assert.match(roundRoute, /event_type", "match_rescheduled"/);
  assert.ok(migration.indexOf("FROM public.league_rounds WHERE id=v_round_id FOR UPDATE")
    < migration.indexOf("WHERE m.id=p_match_id FOR UPDATE OF m,ph,s"));
});

test("scheduled recovery follows existing captain and standings paths", () => {
  assert.match(captainMigration, /p_status='scheduled' AND p_scheduled_at IS NOT NULL/);
  assert.match(captainMigration, /p_locked_at IS NULL AND now\(\)<p_scheduled_at-interval '1 hour'/);
  assert.match(captainMigration, /v_match\.match_status='scheduled' AND v_match\.scheduled_at IS NOT NULL AND now\(\)>=v_match\.scheduled_at/);
  assert.match(teamModel, /match\.workflowStatus === "scheduled" && match\.scheduledAt/);
  assert.match(migration, /lineups_locked_at=NULL, lineups_reopened_at=now\(\)/);
  assert.doesNotMatch(migration, /league_get_standings|league_result_submissions|league_match_sets/);
});

test("an undated postponement is informational across captain read and write paths", () => {
  assert.match(hardening, /CREATE OR REPLACE FUNCTION public\.league_lineup_actionable/);
  assert.match(hardening, /CREATE OR REPLACE FUNCTION public\.league_captain_submit_result/);
  assert.match(hardening, /CREATE OR REPLACE FUNCTION public\.league_get_captain_result_matches/);
  assert.doesNotMatch(hardening, /p_status='postponed' OR|v_match\.match_status='postponed' OR|m\.match_status='postponed' OR/);
  assert.match(captainUi, /Rinviata · in attesa della data del recupero/);
  assert.match(captainUi, /Potrai inviare la formazione dopo la nuova programmazione/);
  assert.match(captainUi, /match\.status === "postponed"\)/);
});

test("the recovered effective date is displayed and direct round saves cannot overwrite it", () => {
  assert.match(publicUi, /function formatMatchDate/);
  assert.match(publicUi, /formatMatchDate\(team\.nextMatch, team\.nextMatch\.playDate\)/);
  assert.match(publicUi, /formatMatchDate\(match, date \?\? null\)/);
  assert.match(hardening, /CREATE OR REPLACE FUNCTION public\.league_schedule_round/);
  assert.match(hardening, /ML_RECOVERY_ROUND_PROTECTED/);
  assert.match(hardening, /a\.event_type = 'match_rescheduled'/);
  assert.match(hardening, /extract\(isodow FROM p_play_date\) <> 1/);
});
