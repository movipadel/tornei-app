import { X509Certificate, createHash } from 'node:crypto';
import { budgets } from '../budgets.mjs';
// Configuration only, no connections and no factory activation.
export function posterPoolConfig(role, password, ca) {
    if (!['daily_slots_editorial_reader', 'daily_slots_poster_coordinator'].includes(role) || !password || createHash('sha256').update(ca).digest('hex') !== '700723581420dd1ac98fd7e9ac529f0ef210eadcaf87fc868a3ad7d114c2f3b7')
        throw Error('POSTER_CONFIG');
    new X509Certificate(ca);
    const host = 'aws-1-eu-west-2.pooler.supabase.com';
    return { host, port: 6543, database: 'postgres', user: role + '.unhalrlrnqxgfatbybrc', password, ssl: { ca, rejectUnauthorized: true, servername: host }, max: 1, connectionTimeoutMillis: budgets.acquire, idleTimeoutMillis: 30000, maxLifetimeSeconds: 300,
        options: `-c statement_timeout=${budgets.statement} -c lock_timeout=${budgets.lock} -c transaction_timeout=${budgets.transaction} -c idle_in_transaction_session_timeout=${budgets.idleTransaction}` };
}
