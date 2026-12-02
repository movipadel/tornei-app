import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { buildCanonicalCircuitRanking } from '../src/lib/circuitCanonicalRanking.ts';
import { resolvePersonalCircuit } from '../src/lib/personalCircuit.ts';

const make = (id, name, identityId, points, group='group', stage=id, key=id) => ({
  id,circuit_id:'circuit',ranking_group_id:group,source_tournament_id:stage,
  player_identity_id:identityId,player_name:name,player_key:key,points,
  tournament_name:`Stage ${stage}`,tournament_date:'2026-11-04',placement:1,
});
const id = (name, canonical) => ({ id: canonical, full_name: name });
const identities = new Map([
  ['p1',id('Demo One','p1')],['p2',id('Demo Two','p2')],
  ['old-p1',id('Demo One','p1')],['homonym',id('Demo One','homonym')],
]);

test('one verified identity merges changed names and keys but preserves raw sum and count', () => {
  const rows=[make('a','Old Name','p1',450,'group','stage1','old-key'),make('b','Demo One','p1',450,'group','stage2','new-key')];
  const before=structuredClone(rows);
  const {ranking,diagnostics}=buildCanonicalCircuitRanking(rows,identities);
  assert.deepEqual(ranking.map(r=>[r.player_name,r.total_points,r.events_played]),[['Demo One',900,2]]);
  assert.deepEqual(diagnostics,{unresolved_result_ids:[],duplicate_canonical_stage_results:[]});
  assert.deepEqual(rows,before);
});

test('distinct verified identities with same name or same key never merge', () => {
  const rows=[make('a','Same','p1',200,'group','stage1','same-key'),make('b','Same','homonym',150,'group','stage2','same-key')];
  assert.equal(buildCanonicalCircuitRanking(rows,identities).ranking.length,2);
});

test('merged source ID is grouped only after an existing-domain canonical resolution', () => {
  const rows=[make('a','Old','old-p1',100),make('b','New','p1',200)];
  assert.equal(buildCanonicalCircuitRanking(rows,identities).ranking[0].total_points,300);
  const noResolution=new Map([['p1',identities.get('p1')]]);
  assert.equal(buildCanonicalCircuitRanking(rows,noResolution).ranking.length,2);
});

test('unlinked or invalid lineage results each receive a stable result-scoped provisional key', () => {
  const rows=[make('a','Demo One',null,100,'group','stage1','same'),make('b','Demo One',null,90,'group','stage2','same'),make('c','Demo One','missing',80,'group','stage3','same')];
  const {ranking,diagnostics}=buildCanonicalCircuitRanking(rows,identities);
  assert.equal(ranking.length,3);
  assert.equal(new Set(ranking.map(r=>r.ranking_key)).size,3);
  assert.deepEqual(diagnostics.unresolved_result_ids,['a','b','c']);
});

test('ranking group and circuit boundaries remain independent', () => {
  const rows=[make('a','One','p1',100,'g1'),make('b','One','p1',200,'g2'),{...make('c','One','p1',300,'g1'),circuit_id:'other'}];
  assert.equal(buildCanonicalCircuitRanking(rows,identities).ranking.length,3);
});

test('equal points use Italian name and then stable identity/result key, independent of input order', () => {
  const rows=[make('a','Zeta','p2',100),make('b','Alfa','p1',100),make('c','Alfa','homonym',100)];
  const names=new Map([['p1',id('Alfa','p1')],['p2',id('Zeta','p2')],['homonym',id('Alfa','homonym')]]);
  const forward=buildCanonicalCircuitRanking(rows,names).ranking;
  const shuffled=buildCanonicalCircuitRanking([...rows].reverse(),names).ranking;
  assert.deepEqual(forward,shuffled);
  assert.deepEqual(forward.map(r=>r.player_name),['Alfa','Alfa','Zeta']);
  assert.deepEqual(forward.map(r=>r.position),[1,2,3]);
});

test('same canonical identity twice in one stage is diagnosed without dropping points', () => {
  const rows=[make('a','One','p1',100,'g','stage'),make('b','One','old-p1',50,'g','stage')];
  const {ranking,diagnostics}=buildCanonicalCircuitRanking(rows,identities);
  assert.equal(ranking[0].total_points,150);
  assert.equal(ranking[0].events_played,2);
  assert.deepEqual(diagnostics.duplicate_canonical_stage_results[0].result_ids,['a','b']);
});

test('personal result uses the exact shared canonical row, never another homonym', () => {
  const rows=[make('a','Same','p1',100,'group','one','mine'),make('b','Same','homonym',300,'group','two','mine')];
  const resolution=resolvePersonalCircuit(rows,['p1'],['mine'],identities,{buildCanonicalCircuitRanking});
  assert.equal(resolution.state,'ready');
  assert.equal(resolution.rank.total_points,100);
  assert.equal(resolution.rank.position,2);
});

test('empty dataset and missing tournament row are safe', () => {
  assert.deepEqual(buildCanonicalCircuitRanking([],identities).ranking,[]);
  const row=make('historic','Old','p1',100,'g','deleted-tournament');
  assert.equal(buildCanonicalCircuitRanking([row],identities).ranking[0].total_points,100);
});

test('all four ranking surfaces call the same authority and public DTO omits private fields', () => {
  const read=(path)=>readFileSync(path,'utf8');
  for(const path of ['src/app/api/circuits/[slug]/route.ts','src/app/api/admin/circuits/[id]/rankings/route.ts',
    'src/app/api/user/circuits/[slug]/route.ts','src/lib/activitiesServer.ts']) {
    assert.match(read(path),/buildCanonicalCircuitRanking/);
  }
  assert.match(read('src/lib/personalCircuit.ts'),/dependencies\.buildCanonicalCircuitRanking/);
  const publicRoute=read('src/app/api/circuits/[slug]/route.ts');
  assert.match(publicRoute,/const ranking: PublicRankingRow\[\] = sharedRanking\.map/);
  assert.doesNotMatch(publicRoute,/player_key: row\.player_key/);
  assert.match(read('src/app/api/admin/circuits/[id]/rankings/route.ts'),/guardOperatorPermission\("circuits\.manage"\)/);
  assert.match(read('src/lib/playerIdentityServer.ts'),/resultPlayerIds: \[\.\.\.playerIds, \.\.\.merged\.data\.map/);
  assert.match(read('src/lib/activitiesServer.ts'),/player_identity_id\.in\.\(\$\{resultPlayerIds\.join/);
  const loader=read('src/lib/circuitCanonicalRankingServer.ts');
  assert.match(loader,/\.range\(offset, offset \+ PAGE_SIZE - 1\)/);
  assert.match(loader,/rows\.length > MAX_RESULTS/);
  assert.match(loader,/query\.data\.length < PAGE_SIZE/);
});
