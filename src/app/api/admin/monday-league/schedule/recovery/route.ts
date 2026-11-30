import { NextResponse } from "next/server";
import { guardOperatorPermission } from "@/lib/operatorAuthorization";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { getMondayLeagueAdminActorId, mondayLeagueErrorResponse } from "@/lib/monday-league/admin-server";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export async function POST(req: Request) {
  const denied = await guardOperatorPermission("monday_league.manage");
  if (denied) return denied;
  const actor = await getMondayLeagueAdminActorId();
  if (!actor) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const body = await req.json().catch(() => ({}));
  const matchId = String(body.match_id ?? "");
  const venueId = String(body.venue_id ?? "");
  const localDate = String(body.local_date ?? "");
  const localTime = String(body.local_time ?? "");
  const reason = String(body.reason ?? "").trim();
  const version = Number(body.expected_schedule_version);
  if (!UUID.test(matchId) || !UUID.test(venueId) || !DATE.test(localDate)
      || !TIME.test(localTime) || !Number.isSafeInteger(version) || version < 1
      || !reason || reason.length > 1000) {
    return NextResponse.json({ error: "Dati del recupero non validi" }, { status: 400 });
  }

  const { data, error } = await supabaseAdmin().rpc("league_reschedule_postponed_match", {
    p_actor_id: actor,
    p_match_id: matchId,
    p_expected_schedule_version: version,
    p_local_date: localDate,
    p_local_time: localTime,
    p_venue_id: venueId,
    p_reason: reason,
  });
  if (error) return mondayLeagueErrorResponse(error);
  return NextResponse.json(data);
}
