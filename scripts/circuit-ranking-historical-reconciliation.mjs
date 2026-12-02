import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const hash = (value) => createHash('md5').update(value).digest('hex');
const normalizedName = (value) => String(value ?? '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('it');
const immutable = (row) => {
  const historical = { ...row };
  delete historical.player_identity_id;
  return historical;
};

/** One transaction, one real Admin actor, the existing case/command/audit domain. */
export async function reconcileHistoricalCircuitResults(client, manifest, actorId, { execute = false, testSavepoint = false } = {}) {
  if (!actorId || !/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(actorId)) throw new Error('REAL_ADMIN_ACTOR_REQUIRED');
  if (!Array.isArray(manifest.associations) || manifest.associations.length !== 8 ||
      new Set(manifest.associations.map((item) => item.resultId)).size !== 8) throw new Error('EXACT_EIGHT_RESULT_MANIFEST_REQUIRED');
  await client.query(testSavepoint ? 'SAVEPOINT circuit_ranking_reconciliation_test' : 'BEGIN');
  try {
    if (!execute && !testSavepoint) await client.query('SET TRANSACTION READ ONLY');
    await client.query("SET LOCAL lock_timeout = '3s'");
    await client.query("SET LOCAL statement_timeout = '60s'");
    await client.query('SELECT public.player_identity_admin($1::uuid)', [actorId]);
    if (execute) {
      await client.query('SELECT public.player_identity_lock()');
      await client.query('LOCK TABLE public.circuit_results IN SHARE ROW EXCLUSIVE MODE');
    }
    const ids = manifest.associations.map((item) => item.resultId);
    const rowsResult = await client.query(`SELECT id,circuit_id,ranking_group_id,source_tournament_id,tournament_date::text AS tournament_date,
      player_name,player_key,player_phone,placement,points,player_identity_id,created_at,
      tournament_name,tournament_type FROM public.circuit_results WHERE id = ANY($1::uuid[]) ORDER BY id ${execute ? 'FOR UPDATE' : ''}`, [ids]);
    if (rowsResult.rows.length !== 8) throw new Error('HISTORICAL_RESULT_SET_CHANGED');
    const rows = new Map(rowsResult.rows.map((row) => [row.id, row]));
    const baseline = await client.query(`SELECT count(*)::int AS results, coalesce(sum(points),0)::int AS points,
      count(DISTINCT source_tournament_id)::int AS stages,
      count(*) FILTER (WHERE player_identity_id IS NULL)::int AS unlinked
      FROM public.circuit_results WHERE ranking_group_id=$1::uuid`, [manifest.rankingGroupId]);
    const actualBaseline = baseline.rows[0];
    const alreadyLinked = manifest.associations.filter((item) => rows.get(item.resultId)?.player_identity_id).length;
    if (alreadyLinked !== 0 && alreadyLinked !== 8) throw new Error('PARTIAL_RECONCILIATION_REQUIRES_REVIEW');
    if (!alreadyLinked && manifest.baseline) assert.deepEqual(actualBaseline, manifest.baseline, 'CERTIFIED_BASELINE_CHANGED');

    for (const item of manifest.associations) {
      const row = rows.get(item.resultId);
      const mismatches = [
        [!row, 'missing'],
        [row?.circuit_id !== manifest.circuitId, 'circuit'],
        [row?.ranking_group_id !== manifest.rankingGroupId, 'ranking_group'],
        [row?.source_tournament_id !== manifest.sourceTournamentId, 'source'],
        [row?.tournament_date !== manifest.stageDate, 'date'],
        [row?.player_name !== item.historicalName, 'name'],
        [Number(row?.placement) !== item.placement, 'placement'],
        [Number(row?.points) !== item.points, 'points'],
        [hash(String(row?.player_key ?? '')) !== item.playerKeyMd5, 'player_key_hash'],
      ].filter(([failed]) => failed).map(([, field]) => field);
      if (mismatches.length) throw new Error(`HISTORICAL_RESULT_DRIFT:${item.resultId}:${mismatches.join(',')}`);
      const count = await client.query(`SELECT count(*)::int AS n FROM public.circuit_results
        WHERE source_tournament_id=$1::uuid AND player_key=$2`, [manifest.sourceTournamentId, row.player_key]);
      if (count.rows[0].n !== 1) throw new Error(`SOURCE_KEY_NOT_UNIQUE:${item.resultId}`);
      const account = await client.query(`SELECT id,full_name,phone,identity_status,merged_into_user_id,auth_user_id
        FROM public.users WHERE id=$1::uuid ${execute ? 'FOR UPDATE' : ''}`, [item.accountUserId]);
      const user = account.rows[0];
      if (!user || user.identity_status !== 'active' || user.merged_into_user_id || !user.auth_user_id ||
          normalizedName(user.full_name) !== normalizedName(row.player_name)) {
        throw new Error(`CONFIRMED_ACCOUNT_DRIFT:${item.resultId}`);
      }
      const phoneMatch = await client.query(`SELECT public.normalize_user_mobile_e164($1) =
        public.normalize_user_mobile_e164($2) AS same`, [user.phone, row.player_phone]);
      if (!phoneMatch.rows[0].same) throw new Error(`CONFIRMED_ACCOUNT_PHONE_DRIFT:${item.resultId}`);
      const activeAccounts = await client.query(`SELECT count(*)::int AS n FROM public.users
        WHERE identity_status='active' AND public.normalize_user_mobile_e164(phone)=public.normalize_user_mobile_e164($1)`, [user.phone]);
      if (activeAccounts.rows[0].n !== 1) throw new Error(`CONFIRMED_ACCOUNT_AMBIGUITY:${item.resultId}`);
    }

    const targets = new Map();
    let createdSportsIdentities = 0;
    for (const item of manifest.associations) {
      const row = rows.get(item.resultId);
      let target;
      if (item.targetIdentityId) {
        const found = await client.query(`SELECT id,full_name,normalized_phone,status,merged_into_player_id,account_user_id,updated_at::text AS updated_at
          FROM public.player_identities WHERE id=$1::uuid ${execute ? 'FOR UPDATE' : ''}`, [item.targetIdentityId]);
        target = found.rows[0];
        if (!target || target.account_user_id !== item.accountUserId) throw new Error(`CONFIRMED_IDENTITY_DRIFT:${item.resultId}`);
      } else {
        const linked = await client.query(`SELECT id,full_name,normalized_phone,status,merged_into_player_id,account_user_id,updated_at::text AS updated_at
          FROM public.player_identities WHERE account_user_id=$1::uuid ${execute ? 'FOR UPDATE' : ''}`, [item.accountUserId]);
        if (linked.rows.length > 1) throw new Error(`ACCOUNT_IDENTITY_AMBIGUITY:${item.resultId}`);
        target = linked.rows[0];
        if (!target) {
          const candidates = await client.query(`SELECT id,full_name,normalized_phone,status,merged_into_player_id,account_user_id,updated_at::text AS updated_at
            FROM public.player_identities WHERE status<>'merged' AND normalized_phone=public.normalize_user_mobile_e164($1)
            ${execute ? 'FOR UPDATE' : ''}`, [row.player_phone]);
          if (candidates.rows.length > 1 || candidates.rows.some((candidate) =>
            candidate.account_user_id || normalizedName(candidate.full_name) !== normalizedName(row.player_name))) {
            throw new Error(`SPORTS_IDENTITY_AMBIGUITY:${item.resultId}`);
          }
          target = candidates.rows[0];
          if (!target && execute) {
            const created = await client.query(`SELECT public.player_identity_command($1::uuid,'create',$2::jsonb) AS result`,
              [actorId, JSON.stringify({ full_name: (await client.query('SELECT full_name FROM public.users WHERE id=$1::uuid', [item.accountUserId])).rows[0].full_name, phone: row.player_phone })]);
            target = (await client.query(`SELECT id,full_name,normalized_phone,status,merged_into_player_id,account_user_id,updated_at::text AS updated_at
              FROM public.player_identities WHERE id=$1::uuid FOR UPDATE`, [created.rows[0].result.id])).rows[0];
            createdSportsIdentities += 1;
          }
        }
        if (target && !target.account_user_id && execute) {
          const linkedAccount = await client.query(`SELECT public.player_identity_command($1::uuid,'link_account',$2::jsonb) AS result`,
            [actorId, JSON.stringify({ player_id: target.id, account_user_id: item.accountUserId, updated_at: target.updated_at })]);
          if (linkedAccount.rows[0].result?.state !== 'linked') throw new Error(`ACCOUNT_LINK_REVIEW_REQUIRED:${item.resultId}`);
          target.account_user_id = item.accountUserId;
        }
      }
      if (target && (target.status !== 'active' || target.merged_into_player_id ||
          normalizedName(target.full_name) !== normalizedName(row.player_name) || target.account_user_id !== item.accountUserId)) {
        throw new Error(`TARGET_IDENTITY_INVALID:${item.resultId}`);
      }
      if (target) {
        const canonical = await client.query(`SELECT public.player_identity_canonical($1::uuid) AS id`, [target.id]);
        if (canonical.rows[0].id !== target.id) throw new Error(`TARGET_CANONICAL_DRIFT:${item.resultId}`);
        const collision = await client.query(`SELECT count(*)::int AS n FROM public.circuit_results
          WHERE ranking_group_id=$1::uuid AND source_tournament_id=$2::uuid AND id<>$3::uuid
          AND player_identity_id IS NOT NULL AND public.player_identity_canonical(player_identity_id)=$4::uuid`,
          [manifest.rankingGroupId, manifest.sourceTournamentId, item.resultId, target.id]);
        if (collision.rows[0].n) throw new Error(`SAME_STAGE_CANONICAL_COLLISION:${item.resultId}`);
      }
      targets.set(item.resultId, target?.id ?? null);
    }
    const chosen = [...targets.values()].filter(Boolean);
    if (new Set(chosen).size !== chosen.length) throw new Error('MANIFEST_TARGET_COLLISION');

    if (alreadyLinked === 8) {
      for (const item of manifest.associations) {
        const row = rows.get(item.resultId);
        if (!targets.get(item.resultId) || row.player_identity_id !== targets.get(item.resultId)) {
          throw new Error('ALREADY_APPLIED_POSTCONDITION_FAILED');
        }
        const ref = `${manifest.sourceTournamentId}:key:${row.player_key}`;
        const audit = await client.query(`SELECT count(*)::int AS n FROM public.player_identity_cases c
          JOIN public.player_identity_identifiers i ON i.related_case_id=c.id AND i.source_kind='circuit' AND i.source_ref=$1
          WHERE c.status='resolved' AND i.player_identity_id=$2::uuid AND c.decision->>'player_id'=$2::text`,
          [ref, row.player_identity_id]);
        if (audit.rows[0].n !== 1) throw new Error('ALREADY_APPLIED_AUDIT_FAILED');
      }
      await client.query(testSavepoint ? 'ROLLBACK TO SAVEPOINT circuit_ranking_reconciliation_test' : 'ROLLBACK');
      return { state: 'ALREADY_APPLIED', resultRows: 8, createdSportsIdentities: 0 };
    }
    if (!execute) {
      await client.query(testSavepoint ? 'ROLLBACK TO SAVEPOINT circuit_ranking_reconciliation_test' : 'ROLLBACK');
      return { state: 'DRY_RUN', resultRows: 8, existingIdentityTargets: chosen.length, identitiesToCreate: 8 - chosen.length };
    }

    for (const item of manifest.associations) {
      const row = rows.get(item.resultId);
      const targetId = targets.get(item.resultId);
      if (!targetId) throw new Error(`TARGET_CREATION_FAILED:${item.resultId}`);
      const ref = `${manifest.sourceTournamentId}:key:${row.player_key}`;
      const preexisting = await client.query(`SELECT count(*)::int AS n FROM public.player_identity_cases
        WHERE source_kind='circuit' AND source_ref=$1`, [ref]);
      if (preexisting.rows[0].n) throw new Error(`HISTORICAL_CASE_ALREADY_EXISTS:${item.resultId}`);
      const evidence = { reason: 'explicit_admin_confirmation', admin_confirmation_date: manifest.administrativeDecisionDate,
        result_id: item.resultId, full_name: row.player_name, phone: row.player_phone, player_key: row.player_key };
      const made = await client.query(`SELECT public.player_identity_case('circuit_identity_ambiguity','circuit',
        $1,$2::jsonb,ARRAY[$3::uuid],ARRAY[$4::uuid]) AS id`,
        [ref, JSON.stringify(evidence), targetId, item.accountUserId]);
      const caseId = made.rows[0].id;
      const caseRow = await client.query('SELECT version,status FROM public.player_identity_cases WHERE id=$1::uuid FOR UPDATE', [caseId]);
      if (caseRow.rows[0]?.status !== 'open') throw new Error(`HISTORICAL_CASE_STATE_INVALID:${item.resultId}`);
      const decision = await client.query(`SELECT public.player_identity_command($1::uuid,'resolve_case',$2::jsonb) AS result`,
        [actorId, JSON.stringify({ case_id: caseId, version: caseRow.rows[0].version,
          reason: `MOVI Admin confirmation ${manifest.administrativeDecisionDate}: historical result ${item.resultId}`,
          decision: 'confirm', player_id: targetId })]);
      if (decision.rows[0].result?.state !== 'saved') throw new Error(`CASE_DECISION_FAILED:${item.resultId}`);
      await client.query(`INSERT INTO public.player_identity_events(player_identity_id,case_id,actor_admin_id,action,details)
        VALUES($1::uuid,$2::uuid,$3::uuid,'historical_result_admin_confirmation',$4::jsonb)`,
        [targetId, caseId, actorId, JSON.stringify({ result_id: item.resultId, date: manifest.administrativeDecisionDate })]);
      const changed = await client.query('SELECT player_identity_id FROM public.circuit_results WHERE id=$1::uuid', [item.resultId]);
      if (changed.rows[0]?.player_identity_id !== targetId) throw new Error(`EXACT_RESULT_LINK_FAILED:${item.resultId}`);
    }

    const after = await client.query(`SELECT id,circuit_id,ranking_group_id,source_tournament_id,tournament_date::text AS tournament_date,
      player_name,player_key,player_phone,placement,points,player_identity_id,created_at,tournament_name,tournament_type
      FROM public.circuit_results WHERE id=ANY($1::uuid[]) ORDER BY id`, [ids]);
    for (const row of after.rows) {
      assert.deepEqual(immutable(row), immutable(rows.get(row.id)), `HISTORICAL_FIELDS_CHANGED:${row.id}`);
      if (row.player_identity_id !== targets.get(row.id)) throw new Error(`RESULT_TARGET_CHANGED:${row.id}`);
    }
    const totals = await client.query(`SELECT count(*)::int AS results,coalesce(sum(points),0)::int AS points,
      count(DISTINCT source_tournament_id)::int AS stages FROM public.circuit_results WHERE ranking_group_id=$1::uuid`,
      [manifest.rankingGroupId]);
    if (totals.rows[0].results !== actualBaseline.results || totals.rows[0].points !== actualBaseline.points ||
        totals.rows[0].stages !== actualBaseline.stages) throw new Error('RANKING_BASELINE_CHANGED_DURING_REPAIR');
    await client.query(testSavepoint ? 'RELEASE SAVEPOINT circuit_ranking_reconciliation_test' : 'COMMIT');
    return { state: 'APPLIED', resultRows: 8, createdSportsIdentities };
  } catch (error) {
    await client.query(testSavepoint ? 'ROLLBACK TO SAVEPOINT circuit_ranking_reconciliation_test' : 'ROLLBACK');
    throw error;
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = new Set(process.argv.slice(2));
  const execute = args.has('--execute');
  const actorId = process.argv[process.argv.indexOf('--admin-actor') + 1];
  const connectionString = process.env.MOVI_RECONCILIATION_DATABASE_URL;
  if (!connectionString) throw new Error('MOVI_RECONCILIATION_DATABASE_URL_REQUIRED');
  const url = new URL(connectionString);
  const local = ['127.0.0.1', 'localhost'].includes(url.hostname);
  if (!local && (args.has('--allow-production') === false || args.has('--project-ref=unhalrlrnqxgfatbybrc') === false)) {
    throw new Error('PRODUCTION_TARGET_REQUIRES_EXPLICIT_FUTURE_AUTHORIZATION');
  }
  const manifest = JSON.parse(await readFile(new URL('./circuit-ranking-historical-manifest.json', import.meta.url), 'utf8'));
  const client = new pg.Client({ connectionString });
  try {
    await client.connect();
    const outcome = await reconcileHistoricalCircuitResults(client, manifest, actorId, { execute });
    console.log(JSON.stringify(outcome));
  } finally {
    await client.end();
  }
}
