export type CircuitRankingResult = {
  id: string;
  circuit_id: string;
  ranking_group_id: string;
  source_tournament_id: string | null;
  player_identity_id: string | null;
  player_key: string | null;
  player_name: string | null;
  points: number | null;
};

export type CanonicalCircuitIdentity = {
  id: string;
  full_name: string;
};

export type CanonicalCircuitRankingRow = {
  position: number;
  ranking_key: string;
  player_name: string;
  total_points: number;
  events_played: number;
  // Internal Admin compatibility only. Never include this in a public DTO.
  player_key: string;
};

export type CircuitRankingDiagnostics = {
  unresolved_result_ids: string[];
  duplicate_canonical_stage_results: Array<{ ranking_key: string; source_tournament_id: string; result_ids: string[] }>;
};

/** Pure sporting calculation. Identity lineage is resolved by the existing DB domain before calling this. */
export function buildCanonicalCircuitRanking(
  results: readonly CircuitRankingResult[],
  identities: ReadonlyMap<string, CanonicalCircuitIdentity>,
): { ranking: CanonicalCircuitRankingRow[]; diagnostics: CircuitRankingDiagnostics } {
  const grouped = new Map<string, {
    ranking_key: string;
    player_name: string;
    total_points: number;
    events_played: number;
    keys: Set<string>;
  }>();
  const unresolved_result_ids: string[] = [];
  const stageRows = new Map<string, string[]>();

  for (const result of results) {
    if (!result.id || !result.circuit_id || !result.ranking_group_id) {
      throw new Error("CIRCUIT_RANKING_RESULT_ID_REQUIRED");
    }
    const identity = result.player_identity_id ? identities.get(result.player_identity_id) : undefined;
    const ranking_key = `${result.circuit_id}:${result.ranking_group_id}:${identity ? `identity:${identity.id}` : `result:${result.id}`}`;
    if (!identity) unresolved_result_ids.push(result.id);
    const current = grouped.get(ranking_key) ?? {
      ranking_key,
      player_name: identity?.full_name.trim() || String(result.player_name ?? "").trim() || "-",
      total_points: 0,
      events_played: 0,
      keys: new Set<string>(),
    };
    current.total_points += Number(result.points ?? 0);
    current.events_played += 1; // Preserve the established count-per-result rule.
    if (result.player_key) current.keys.add(result.player_key);
    grouped.set(ranking_key, current);

    if (identity && result.source_tournament_id) {
      const stageKey = `${ranking_key}:${result.source_tournament_id}`;
      const ids = stageRows.get(stageKey) ?? [];
      ids.push(result.id);
      stageRows.set(stageKey, ids);
    }
  }

  const ranking = [...grouped.values()]
    .sort((a, b) => b.total_points - a.total_points ||
      a.player_name.localeCompare(b.player_name, "it") ||
      a.ranking_key.localeCompare(b.ranking_key))
    .map((row, index) => ({
      position: index + 1,
      ranking_key: row.ranking_key,
      player_name: row.player_name,
      total_points: row.total_points,
      events_played: row.events_played,
      player_key: [...row.keys].sort()[0] ?? "",
    }));
  const duplicate_canonical_stage_results = [...stageRows.entries()]
    .filter(([, ids]) => ids.length > 1)
    .map(([stageKey, ids]) => ({
      ranking_key: stageKey.slice(0, stageKey.lastIndexOf(":")),
      source_tournament_id: stageKey.slice(stageKey.lastIndexOf(":") + 1),
      result_ids: [...ids].sort(),
    }))
    .sort((a, b) => a.ranking_key.localeCompare(b.ranking_key) || a.source_tournament_id.localeCompare(b.source_tournament_id));

  return {
    ranking,
    diagnostics: { unresolved_result_ids: unresolved_result_ids.sort(), duplicate_canonical_stage_results },
  };
}
