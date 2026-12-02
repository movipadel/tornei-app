import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildCanonicalCircuitRanking } from "../src/lib/circuitCanonicalRanking.ts";
import { formatCircuitRankingDisplayName } from "../src/lib/circuitRankingDisplayName.ts";

const row = (id, name, identityId, points, stage = id, key = id) => ({
  id, circuit_id: "circuit", ranking_group_id: "group", source_tournament_id: stage,
  player_identity_id: identityId, player_key: key, player_name: name, points,
});

test("linked historical aliases aggregate by canonical identity without changing source rows", () => {
  const rows = Object.freeze([
    Object.freeze(row("r1", "Frank Dema", "frenk", 450, "stage1")),
    Object.freeze(row("r2", "Frenk Dema", "frenk", 450, "stage2")),
  ]);
  const { ranking } = buildCanonicalCircuitRanking(rows, new Map([["frenk", { id: "frenk", full_name: "Frenk Dema" }]]));
  assert.equal(ranking.length, 1);
  assert.deepEqual([ranking[0].player_name, ranking[0].total_points, ranking[0].events_played], ["Frenk Dema", 900, 2]);
  assert.equal(formatCircuitRankingDisplayName(ranking[0].player_name), "FRENK DEMA");
  assert.equal(rows[0].player_name, "Frank Dema");
});

test("different canonical identities with the same name stay distinct; unresolved rows stay provisional", () => {
  const rows = [row("one", "Same", "p1", 100), row("two", "Same", "p2", 100),
    row("three", "Same", null, 100), row("four", "Same", "missing", 100)];
  const identities = new Map([["p1", { id: "p1", full_name: "Same" }], ["p2", { id: "p2", full_name: "Same" }]]);
  const { ranking, diagnostics } = buildCanonicalCircuitRanking(rows, identities);
  assert.equal(ranking.length, 4);
  assert.deepEqual(diagnostics.unresolved_result_ids, ["four", "three"]);
  assert.deepEqual(ranking.map((value) => value.position), [1, 2, 3, 4]);
});

test("public projection retains uppercase presentation without private identity fields", () => {
  const route = readFileSync("src/app/api/circuits/[slug]/route.ts", "utf8");
  const page = readFileSync("src/app/circuiti/[slug]/page.tsx", "utf8");
  assert.match(route, /buildCanonicalCircuitRanking\(results, canonicalIdentities\)/);
  assert.match(route, /sharedRanking\.map\(\(row\) => \(\{/);
  assert.doesNotMatch(route, /player_key: row\.player_key/);
  assert.match(page, /formatCircuitRankingDisplayName\(row\.display_name\)/);
  assert.match(page, /row\.display_name\.toLocaleLowerCase\("it"\)/);
});
