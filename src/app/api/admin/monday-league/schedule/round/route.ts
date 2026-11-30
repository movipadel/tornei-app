import { NextResponse } from "next/server";
import { guardOperatorPermission } from "@/lib/operatorAuthorization";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { getMondayLeagueAdminActorId, mondayLeagueErrorResponse } from "@/lib/monday-league/admin-server";

export async function POST(req: Request) {
  const denied = await guardOperatorPermission("monday_league.manage"); if (denied) return denied;
  const actor = await getMondayLeagueAdminActorId(); if (!actor) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const sb = supabaseAdmin();
  const { data: matches, error: matchError } = await sb.from("league_matches")
    .select("id,match_status").eq("round_id", String(body.round_id ?? ""));
  if (matchError) return mondayLeagueErrorResponse(matchError);
  const matchIds = (matches ?? []).map((match) => match.id);
  const { data: recoveryEvents, error: recoveryError } = matchIds.length
    ? await sb.from("league_audit_events").select("entity_id").eq("event_type", "match_rescheduled").in("entity_id", matchIds).limit(1)
    : { data: [], error: null };
  if (recoveryError) return mondayLeagueErrorResponse(recoveryError);
  if ((matches ?? []).some((match) => match.match_status === "postponed") || (recoveryEvents ?? []).length) {
    return NextResponse.json({ error: "Questa giornata contiene un recupero. Gestisci la partita separatamente." }, { status: 409 });
  }
  const { data, error } = await sb.rpc("league_schedule_round", {
    p_actor_id: actor, p_round_id: String(body.round_id ?? ""),
    p_expected_schedule_version: Number(body.expected_schedule_version), p_play_date: body.play_date || null,
    p_assignments: Array.isArray(body.assignments) ? body.assignments : [],
  });
  if (error) return mondayLeagueErrorResponse(error);
  return NextResponse.json(data);
}
