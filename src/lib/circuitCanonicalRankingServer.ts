import "server-only";

import { supabaseAdmin } from "@/lib/supabaseAdmin";
import type { CanonicalCircuitIdentity, CircuitRankingResult } from "@/lib/circuitCanonicalRanking";

type Database = ReturnType<typeof supabaseAdmin>;
export type FullCircuitResult = CircuitRankingResult & {
  tournament_name: string | null;
  tournament_type: string | null;
  tournament_date: string | null;
  player_phone: string | null;
  placement: number | null;
  created_at: string;
};

const PAGE_SIZE = 500;
const MAX_RESULTS = 10000;

/** Page explicitly: PostgREST's implicit row cap must never truncate sporting totals. */
export async function fetchCompleteCircuitResults(db: Database, groupIds: readonly string[]): Promise<FullCircuitResult[]> {
  if (!groupIds.length) return [];
  const rows: FullCircuitResult[] = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const query = await db.from("circuit_results")
      .select("id,circuit_id,ranking_group_id,source_tournament_id,tournament_name,tournament_type,tournament_date,player_key,player_name,player_phone,player_identity_id,placement,points,created_at")
      .in("ranking_group_id", [...groupIds])
      .order("id", { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1);
    if (query.error || !query.data) throw new Error("CIRCUIT_RESULTS_UNAVAILABLE");
    rows.push(...query.data as FullCircuitResult[]);
    if (rows.length > MAX_RESULTS) throw new Error("CIRCUIT_RESULTS_OVER_SAFE_BOUND");
    if (query.data.length < PAGE_SIZE) return rows;
  }
}

/** Use the existing player_identity_canonical RPC for merged lineage; invalid lineage stays unresolved. */
export async function loadCircuitRankingIdentities(
  db: Database,
  results: readonly CircuitRankingResult[],
): Promise<Map<string, CanonicalCircuitIdentity>> {
  const sourceIds = [...new Set(results.flatMap((row) => row.player_identity_id ? [row.player_identity_id] : []))];
  const identities = new Map<string, { id: string; full_name: string; status: string; merged_into_player_id: string | null }>();
  for (let offset = 0; offset < sourceIds.length; offset += 100) {
    const query = await db.from("player_identities")
      .select("id,full_name,status,merged_into_player_id")
      .in("id", sourceIds.slice(offset, offset + 100));
    if (query.error || !query.data) throw new Error("CIRCUIT_IDENTITIES_UNAVAILABLE");
    for (const row of query.data) identities.set(row.id, row);
  }

  const canonicalBySource = new Map<string, string>();
  for (const id of sourceIds) {
    const identity = identities.get(id);
    if (!identity) continue;
    if (identity.status === "active" && !identity.merged_into_player_id) {
      canonicalBySource.set(id, id);
    } else if (identity.status === "merged" && identity.merged_into_player_id) {
      const resolved = await db.rpc("player_identity_canonical", { p_id: id });
      if (resolved.error || !resolved.data || typeof resolved.data !== "string") continue;
      canonicalBySource.set(id, resolved.data);
    }
  }

  const missing = [...new Set(canonicalBySource.values())].filter((id) => !identities.has(id));
  for (let offset = 0; offset < missing.length; offset += 100) {
    const query = await db.from("player_identities")
      .select("id,full_name,status,merged_into_player_id")
      .in("id", missing.slice(offset, offset + 100));
    if (query.error || !query.data) throw new Error("CIRCUIT_IDENTITIES_UNAVAILABLE");
    for (const row of query.data) identities.set(row.id, row);
  }

  const result = new Map<string, CanonicalCircuitIdentity>();
  for (const [sourceId, canonicalId] of canonicalBySource) {
    const canonical = identities.get(canonicalId);
    if (canonical?.status === "active" && !canonical.merged_into_player_id && canonical.full_name.trim()) {
      result.set(sourceId, { id: canonicalId, full_name: canonical.full_name });
    }
  }
  return result;
}
