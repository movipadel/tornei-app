import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import test from 'node:test';
import pg from 'pg';
import { reconcileHistoricalCircuitResults } from '../../scripts/circuit-ranking-historical-reconciliation.mjs';
import { buildCanonicalCircuitRanking } from '../../src/lib/circuitCanonicalRanking.ts';
import { resolvePersonalCircuit } from '../../src/lib/personalCircuit.ts';

const md5 = (value) => createHash('md5').update(value).digest('hex');
const names = [
  'Frenk Demo', 'Alessandra Demo', 'Tiziana Demo', 'Stefano Demo', 'Andrea Demo',
  'Silvana Demo', 'Luca Demo', 'Daniele Demo', 'Emanuela Demo', 'Guido Demo',
  'Fabio Demo', 'Gloria Demo', 'Lorenzo Demo', 'Maddalena Demo', 'Sabrina Demo',
  'Alberto Demo', 'Claudia Demo', 'Federico Demo', 'Emanuele Demo', 'Ezio Demo',
];
const portions = [
  [450, 450], [100, 200, 200, 200], [450, 250], [250, 400], [200, 400],
  [275, 275], [450], [400], [150, 250], [400], [200, 150], [350], [350],
  [350], [350], [300], [300], [100, 100, 100], [200], [200],
];
const historicOrder = [2, 9, 13, 15, 3, 4, 8, 1];

test('real reconciliation procedure on a synthetic 32-result local fixture, fully rolled back', async (t) => {
  const client = new pg.Client({ host: '127.0.0.1', port: 55422, user: 'postgres', password: 'postgres', database: 'postgres' });
  await client.connect();
  const initial = (await client.query(`SELECT (SELECT count(*)::int FROM public.users) AS users,
    (SELECT count(*)::int FROM auth.users) AS auth_users,
    (SELECT count(*)::int FROM public.circuit_results) AS results`)).rows[0];
  await client.query('BEGIN');
  try {
    const circuitId = randomUUID(), groupId = randomUUID(), actorId = randomUUID();
    const stageIds = Array.from({ length: 4 }, () => randomUUID());
    const accountIds = historicOrder.map(() => randomUUID());
    const authIds = historicOrder.map(() => randomUUID());
    const identityIds = names.map(() => randomUUID());
    const phone = (index) => `+39349088${String(index + 101).padStart(4, '0')}`;
    const key = (index) => `349088${String(index + 101).padStart(4, '0')}`;
    await client.query(`INSERT INTO public.staff_users(id,full_name,email,role,is_active)
      VALUES($1,'Synthetic ranking admin',$2,'admin',true)`, [actorId, `ranking-${actorId}@example.invalid`]);
    await client.query(`INSERT INTO public.circuits(id,name,slug,tournament_type,status)
      VALUES($1,'Synthetic ranking circuit',$2,'Baraonda','active')`, [circuitId, `synthetic-ranking-${circuitId}`]);
    await client.query(`INSERT INTO public.circuit_ranking_groups(id,circuit_id,category,level)
      VALUES($1,$2,'Libero','principiante')`, [groupId, circuitId]);
    for (let i = 0; i < historicOrder.length; i++) {
      const p = historicOrder[i];
      await client.query(`INSERT INTO auth.users(id,email,email_confirmed_at,created_at,updated_at)
        VALUES($1,$2,now(),now(),now())`, [authIds[i], `ranking-${authIds[i]}@example.invalid`]);
      await client.query(`INSERT INTO public.users(id,full_name,phone,email,gender,auth_user_id,auth_migration_state)
        VALUES($1,$2,$3,$4,'M',$5,'linked')`, [accountIds[i], names[p], phone(p), `ranking-${authIds[i]}@example.invalid`, authIds[i]]);
    }
    for (let i = 0; i < names.length; i++) {
      if (i === 13 || i === 15) continue; // Two customer accounts have no sports identity.
      const historicIndex = historicOrder.indexOf(i);
      const accountId = historicIndex >= 0 ? accountIds[historicIndex] : null;
      await client.query(`INSERT INTO public.player_identities(id,full_name,normalized_phone,account_user_id)
        VALUES($1,$2,$3,$4)`, [identityIds[i], names[i], phone(i), accountId]);
    }
    const resultRows = [], associations = [];
    for (let i = 0; i < names.length; i++) {
      const historicalIndex = historicOrder.indexOf(i);
      for (let j = 0; j < portions[i].length; j++) {
        const historical = historicalIndex >= 0 && j === 0;
        const resultId = randomUUID();
        const stage = historical ? 0 : (historicalIndex >= 0 ? j : j + 1);
        const stageId = stageIds[Math.min(stage, 3)];
        const snapshotName = i === 0 && j === 0 ? 'Frank Demo'
          : i === 10 && j === 0 ? 'FABIO DEMO'
          : i === 17 && j === 0 ? 'FEDERICO DEMO'
          : historical ? names[i].toUpperCase() : names[i];
        const playerKey = i === 0 && j === 0 ? `${key(i)}-old` : key(i);
        const points = portions[i][j];
        await client.query(`INSERT INTO public.circuit_results(id,circuit_id,ranking_group_id,source_tournament_id,
          tournament_name,tournament_type,tournament_date,player_key,player_name,player_phone,placement,points,player_identity_id)
          VALUES($1,$2,$3,$4,'Synthetic Misto stage','Baraonda',$5,$6,$7,$8,$9,$10,$11)`,
          [resultId,circuitId,groupId,stageId,`2026-11-${String(4+stage*7).padStart(2,'0')}`,
            playerKey,snapshotName,phone(i),historical ? historicalIndex+1 : i+1,points,historical ? null : identityIds[i]]);
        resultRows.push({ id: resultId, circuit_id: circuitId, ranking_group_id: groupId,
          source_tournament_id: stageId, player_identity_id: historical ? null : identityIds[i],
          player_key: playerKey, player_name: snapshotName, points });
        if (historical) associations.push({ resultId, historicalName: snapshotName, playerKeyMd5: md5(playerKey),
          placement: historicalIndex+1, points, targetIdentityId: [13,15].includes(i) ? null : identityIds[i],
          accountUserId: accountIds[historicalIndex] });
      }
    }
    const manifest = { administrativeDecisionDate: '2026-12-02', circuitId, rankingGroupId: groupId,
      sourceTournamentId: stageIds[0], stageDate: '2026-11-04',
      baseline: { results: 32, points: 8800, stages: 4, unlinked: 8 },
      associations: associations.sort((a,b) => a.placement-b.placement) };
    assert.equal(resultRows.length, 32);
    assert.equal(resultRows.reduce((n,r) => n+r.points, 0), 8800);
    assert.equal(resultRows.filter((r) => !r.player_identity_id).length, 8);
    assert.equal((await client.query('SELECT count(*)::int AS n FROM public.tournaments WHERE id=$1', [stageIds[0]])).rows[0].n, 0);

    await t.test('dry-run validates eight rows without mutation', async () => {
      const state = await reconcileHistoricalCircuitResults(client, manifest, actorId, { testSavepoint: true });
      assert.equal(state.state, 'DRY_RUN');
      assert.equal(state.identitiesToCreate, 2);
      assert.equal((await client.query('SELECT count(*)::int AS n FROM public.circuit_results WHERE source_tournament_id=$1 AND player_identity_id IS NULL', [stageIds[0]])).rows[0].n, 8);
    });

    await t.test('wrong source, group and eighth-row conflict reject without a partial link', async () => {
      for (const invalid of [
        { ...manifest, rankingGroupId: randomUUID() },
        { ...manifest, sourceTournamentId: randomUUID() },
        { ...manifest, associations: manifest.associations.map((a,i) => i===7 ? { ...a, points: a.points+1 } : a) },
      ]) await assert.rejects(reconcileHistoricalCircuitResults(client, invalid, actorId, { execute: true, testSavepoint: true }));
      assert.equal((await client.query('SELECT count(*)::int AS n FROM public.circuit_results WHERE source_tournament_id=$1 AND player_identity_id IS NULL', [stageIds[0]])).rows[0].n, 8);
    });

    await t.test('unauthorized actor rejected by the existing identity domain', async () => {
      await assert.rejects(reconcileHistoricalCircuitResults(client, manifest, randomUUID(), { execute: true, testSavepoint: true }), /ADMIN_REQUIRED/);
    });

    await t.test('same-stage canonical collision is rejected', async () => {
      await client.query('SAVEPOINT collision_fixture');
      try {
        const first=manifest.associations[0];
        await client.query(`INSERT INTO public.circuit_results(id,circuit_id,ranking_group_id,source_tournament_id,
          tournament_name,tournament_type,tournament_date,player_key,player_name,placement,points,player_identity_id)
          VALUES($1,$2,$3,$4,'Synthetic Misto stage','Baraonda','2026-11-04',$5,'Collision Demo',9,1,$6)`,
          [randomUUID(),circuitId,groupId,stageIds[0],`collision-${randomUUID()}`,first.targetIdentityId]);
        await assert.rejects(reconcileHistoricalCircuitResults(client,{...manifest,baseline:null},actorId,
          {execute:true,testSavepoint:true}),/SAME_STAGE_CANONICAL_COLLISION/);
      } finally { await client.query('ROLLBACK TO SAVEPOINT collision_fixture'); }
    });

    await t.test('a failure on the eighth decision rolls back the first seven and new identities', async () => {
      await client.query('SAVEPOINT late_failure_fixture');
      try {
        const last=manifest.associations[7];
        const historical=resultRows.find(r=>r.id===last.resultId);
        const ref=`${stageIds[0]}:key:${historical.player_key}`;
        await client.query(`SELECT public.player_identity_case('circuit_identity_ambiguity','circuit',$1,
          jsonb_build_object('reason','synthetic late failure'))`,[ref]);
        const identitiesBefore=(await client.query('SELECT count(*)::int AS n FROM public.player_identities')).rows[0].n;
        await assert.rejects(reconcileHistoricalCircuitResults(client,manifest,actorId,
          {execute:true,testSavepoint:true}),/HISTORICAL_CASE_ALREADY_EXISTS/);
        assert.equal((await client.query('SELECT count(*)::int AS n FROM public.player_identities')).rows[0].n,identitiesBefore);
        assert.equal((await client.query('SELECT count(*)::int AS n FROM public.circuit_results WHERE source_tournament_id=$1 AND player_identity_id IS NULL',[stageIds[0]])).rows[0].n,8);
      } finally { await client.query('ROLLBACK TO SAVEPOINT late_failure_fixture'); }
    });

    await t.test('two account-owned sports identities created meanwhile are reused', async () => {
      await client.query('SAVEPOINT reuse_fixture');
      try {
        for(const index of [13,15]) {
          const historicalIndex=historicOrder.indexOf(index);
          await client.query(`INSERT INTO public.player_identities(id,full_name,normalized_phone,account_user_id)
            VALUES($1,$2,$3,$4)`,[identityIds[index],names[index],phone(index),accountIds[historicalIndex]]);
        }
        const state=await reconcileHistoricalCircuitResults(client,manifest,actorId,{execute:true,testSavepoint:true});
        assert.equal(state.createdSportsIdentities,0);
      } finally { await client.query('ROLLBACK TO SAVEPOINT reuse_fixture'); }
    });

    await t.test('real domain command links eight rows and creates exactly two sports identities', async () => {
      const before = (await client.query('SELECT count(*)::int AS n FROM public.player_identities')).rows[0].n;
      const state = await reconcileHistoricalCircuitResults(client, manifest, actorId, { execute: true, testSavepoint: true });
      assert.deepEqual(state, { state: 'APPLIED', resultRows: 8, createdSportsIdentities: 2 });
      const after = (await client.query('SELECT count(*)::int AS n FROM public.player_identities')).rows[0].n;
      assert.equal(after-before, 2);
      const linked = (await client.query(`SELECT count(*)::int AS n, sum(points)::int AS points
        FROM public.circuit_results WHERE source_tournament_id=$1 AND player_identity_id IS NOT NULL`, [stageIds[0]])).rows[0];
      assert.deepEqual(linked, { n: 8, points: 2200 });
      const identities = new Map((await client.query(`SELECT id,full_name FROM public.player_identities
        WHERE id=ANY($1::uuid[]) OR account_user_id=ANY($2::uuid[])`, [identityIds,accountIds])).rows.map((r) => [r.id, { id:r.id, full_name:r.full_name }]));
      const all = (await client.query(`SELECT id,circuit_id,ranking_group_id,source_tournament_id,player_identity_id,
        player_key,player_name,points FROM public.circuit_results WHERE ranking_group_id=$1`, [groupId])).rows;
      const beforeById = new Map(resultRows.map((row) => [row.id, row]));
      for (const row of all.filter((candidate) => !associations.some((item) => item.resultId === candidate.id))) {
        const before = beforeById.get(row.id);
        assert.deepEqual(Object.fromEntries(Object.keys(before).map((field) => [field, row[field]])), before);
      }
      const { ranking, diagnostics } = buildCanonicalCircuitRanking(all, identities);
      assert.equal(ranking.length, 20);
      assert.equal(ranking.reduce((n,r) => n+r.total_points,0), 8800);
      assert.equal(ranking.reduce((n,r) => n+r.events_played,0), 32);
      assert.equal(diagnostics.unresolved_result_ids.length, 0);
      assert.deepEqual(ranking.map((r) => [r.position, r.player_name, r.total_points, r.events_played]), [
        [1,'Frenk Demo',900,2], [2,'Alessandra Demo',700,4], [3,'Tiziana Demo',700,2],
        [4,'Stefano Demo',650,2], [5,'Andrea Demo',600,2], [6,'Silvana Demo',550,2],
        [7,'Luca Demo',450,1], [8,'Daniele Demo',400,1], [9,'Emanuela Demo',400,2],
        [10,'Guido Demo',400,1], [11,'Fabio Demo',350,2], [12,'Gloria Demo',350,1],
        [13,'Lorenzo Demo',350,1], [14,'Maddalena Demo',350,1], [15,'Sabrina Demo',350,1],
        [16,'Alberto Demo',300,1], [17,'Claudia Demo',300,1], [18,'Federico Demo',300,3],
        [19,'Emanuele Demo',200,1], [20,'Ezio Demo',200,1],
      ]);
      assert.equal(ranking.find((r) => r.player_name==='Frenk Demo')?.total_points, 900);
      assert.equal(ranking.find((r) => r.player_name==='Fabio Demo')?.total_points, 350);
      assert.equal(ranking.find((r) => r.player_name==='Federico Demo')?.events_played, 3);
      for (const index of [0, 10, 17]) {
        const personal = resolvePersonalCircuit(all, [identityIds[index]], [], identities, { buildCanonicalCircuitRanking });
        assert.equal(personal.state, 'ready');
        assert.deepEqual(personal.rank, ranking.find((row) => row.player_name === names[index]));
      }
    });

    await t.test('retry validates exact postconditions without extra events or identities', async () => {
      const before = (await client.query('SELECT count(*)::int AS n FROM public.player_identity_events')).rows[0].n;
      const state = await reconcileHistoricalCircuitResults(client, manifest, actorId, { execute: true, testSavepoint: true });
      assert.equal(state.state, 'ALREADY_APPLIED');
      assert.equal((await client.query('SELECT count(*)::int AS n FROM public.player_identity_events')).rows[0].n, before);
    });

    await t.test('identity advisory lock prevents a concurrent creator', async () => {
      const competing = new pg.Client({host:'127.0.0.1',port:55422,user:'postgres',password:'postgres',database:'postgres'});
      await competing.connect();
      try {
        const lock = await competing.query(`SELECT pg_try_advisory_xact_lock(hashtextextended('movi-player-identities-v1',0)) AS acquired`);
        assert.equal(lock.rows[0].acquired,false);
      } finally { await competing.end(); }
    });
  } finally {
    await client.query('ROLLBACK');
    const after = (await client.query(`SELECT (SELECT count(*)::int FROM public.users) AS users,
      (SELECT count(*)::int FROM auth.users) AS auth_users,
      (SELECT count(*)::int FROM public.circuit_results) AS results`)).rows[0];
    assert.deepEqual(after, initial);
    await client.end();
  }
});
