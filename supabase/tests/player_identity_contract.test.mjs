import test from 'node:test';
import assert from 'node:assert/strict';
import {ownsCircuitResult} from '../../src/lib/playerIdentity.ts';
import {buildCanonicalCircuitRanking} from '../../src/lib/circuitCanonicalRanking.ts';
test('certified circuit identity wins over keys, including negative ownership',()=>{
 assert.equal(ownsCircuitResult({player_identity_id:'mine',player_key:'old'},['mine'],[]),true);
 assert.equal(ownsCircuitResult({player_identity_id:'other',player_key:'myphone'},['mine'],['myphone']),false);
 assert.equal(ownsCircuitResult({player_identity_id:null,player_key:'myphone'},[],['myphone']),true);
});
test('canonical UUID linkage changes grouping without changing raw points',()=>{
 const rows=[{player_name:' Test ',points:100,player_key:'a'},{player_name:'Test',points:90,player_key:'b'},{player_name:'Other',points:80,player_key:'c'}]
  .map((r,i)=>({...r,id:`result-${i}`,circuit_id:'circuit',ranking_group_id:'group',source_tournament_id:`stage-${i}`,player_identity_id:i<2?'same':'other'}));
 const ranking=buildCanonicalCircuitRanking(rows,new Map([['same',{id:'same',full_name:'Test'}],['other',{id:'other',full_name:'Other'}]])).ranking;
 assert.deepEqual(ranking.map(r=>r.total_points),[190,80]);
 assert.equal(ranking.reduce((sum,r)=>sum+r.total_points,0),270);
});
