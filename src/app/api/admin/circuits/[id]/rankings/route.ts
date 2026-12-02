import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { guardOperatorPermission } from "@/lib/operatorAuthorization";
import { buildCanonicalCircuitRanking } from "@/lib/circuitCanonicalRanking";
import { fetchCompleteCircuitResults, loadCircuitRankingIdentities, type FullCircuitResult } from "@/lib/circuitCanonicalRankingServer";

export const runtime = "nodejs";

type PlayedStageResult = {
  player_key: string;
  player_name: string;
  player_phone: string | null;
  points: number;
  placement: number | null;
};

type PlayedStage = {
  source_tournament_id: string | null;
  tournament_name: string;
  tournament_type: string;
  tournament_date: string | null;
  results: PlayedStageResult[];
};

function normalizePlayerName(value?: string | null) {
  return String(value ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .toUpperCase();
}

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const denied = await guardOperatorPermission("circuits.manage");
  if (denied) return denied;

  const { id: circuitId } = await ctx.params;
  const sb = supabaseAdmin();

  const { data: circuit, error: circuitErr } = await sb
    .from("circuits")
    .select("id,name,slug,tournament_type,status,created_at,updated_at")
    .eq("id", circuitId)
    .single();

  if (circuitErr) {
    return NextResponse.json({ error: circuitErr.message }, { status: 500 });
  }

  if (!circuit) {
    return NextResponse.json({ error: "Circuito non trovato" }, { status: 404 });
  }

  const { data: groups, error: groupsErr } = await sb
    .from("circuit_ranking_groups")
    .select("id,category,level")
    .eq("circuit_id", circuitId)
    .order("category", { ascending: true })
    .order("level", { ascending: true });

  if (groupsErr) {
    return NextResponse.json({ error: groupsErr.message }, { status: 500 });
  }

  const resultsByGroupId = new Map<string, FullCircuitResult[]>();
  const groupIds = (groups ?? []).map((group) => group.id);
  let allResults: FullCircuitResult[];
  let canonicalIdentities: Awaited<ReturnType<typeof loadCircuitRankingIdentities>>;
  try {
    allResults = await fetchCompleteCircuitResults(sb, groupIds);
    canonicalIdentities = await loadCircuitRankingIdentities(sb, allResults);
  } catch {
    return NextResponse.json({ error: "Classifica non disponibile" }, { status: 503 });
  }
  if (groupIds.length > 0) {
    for (const row of allResults) {
      const current = resultsByGroupId.get(row.ranking_group_id) ?? [];
      current.push(row);
      resultsByGroupId.set(row.ranking_group_id, current);
    }
  }

  const rankingGroups = [];

  for (const group of groups ?? []) {
    const typedResults = resultsByGroupId.get(group.id) ?? [];

    const playedStagesMap = new Map<string, PlayedStage>();

    for (const row of typedResults) {
      const playerKey = String(row.player_key ?? "");
      if (!playerKey) continue;

      const stageKey = [
        String(row.source_tournament_id ?? ""),
        String(row.tournament_name ?? ""),
        String(row.tournament_type ?? ""),
        String(row.tournament_date ?? ""),
      ].join("__");

      const stage = playedStagesMap.get(stageKey) ?? {
        source_tournament_id: row.source_tournament_id ?? null,
        tournament_name: String(row.tournament_name ?? "-"),
        tournament_type: String(row.tournament_type ?? "-"),
        tournament_date: row.tournament_date ?? null,
        results: [],
      };

      stage.results.push({
        player_key: playerKey,
        player_name: String(row.player_name ?? "-"),
        player_phone: row.player_phone ?? null,
        points: Number(row.points ?? 0),
        placement: row.placement ?? null,
      });

      playedStagesMap.set(stageKey, stage);
    }

    const { ranking, diagnostics } = buildCanonicalCircuitRanking(typedResults, canonicalIdentities);
    if (diagnostics.duplicate_canonical_stage_results.length) {
      console.error("CIRCUIT_RANKING_DUPLICATE_CANONICAL_STAGE", {
        group_id: group.id, count: diagnostics.duplicate_canonical_stage_results.length,
      });
    }

    const played_stages = Array.from(playedStagesMap.values())
      .map((stage) => ({
        ...stage,
        results: [...stage.results].sort((a, b) => {
          const aPlacement = a.placement ?? Number.MAX_SAFE_INTEGER;
          const bPlacement = b.placement ?? Number.MAX_SAFE_INTEGER;

          if (aPlacement !== bPlacement) return aPlacement - bPlacement;
          if (b.points !== a.points) return b.points - a.points;
          return a.player_name.localeCompare(b.player_name, "it");
        }),
      }))
      .sort((a, b) => {
        const aDate = a.tournament_date ?? "";
        const bDate = b.tournament_date ?? "";

        if (aDate !== bDate) return bDate.localeCompare(aDate, "it");
        return a.tournament_name.localeCompare(b.tournament_name, "it");
      });

          const duplicatesByName = new Map<
      string,
      {
        normalized_name: string;
        names: Set<string>;
        keys: Set<string>;
        phones: Set<string>;
      }
    >();

    for (const row of typedResults) {
      const normalizedName = normalizePlayerName(row.player_name);
      const playerKey = String(row.player_key ?? "").trim();

      if (!normalizedName || !playerKey) continue;

      const current =
        duplicatesByName.get(normalizedName) ?? {
          normalized_name: normalizedName,
          names: new Set<string>(),
          keys: new Set<string>(),
          phones: new Set<string>(),
        };

      if (row.player_name) current.names.add(String(row.player_name));
      current.keys.add(playerKey);
      if (row.player_phone) current.phones.add(String(row.player_phone));

      duplicatesByName.set(normalizedName, current);
    }

    const possible_duplicates = Array.from(duplicatesByName.values())
      .filter((x) => x.keys.size > 1)
      .map((x) => ({
        normalized_name: x.normalized_name,
        names: Array.from(x.names),
        player_keys: Array.from(x.keys),
        player_phones: Array.from(x.phones),
      }));

        rankingGroups.push({
      id: group.id,
      category: group.category,
      level: group.level,
      ranking,
      played_stages,
      possible_duplicates,
    });
  }

  return NextResponse.json({
    data: {
      circuit,
      ranking_groups: rankingGroups,
    },
  });
}
