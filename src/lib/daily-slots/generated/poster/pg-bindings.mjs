import { randomUUID } from 'node:crypto';
import { TransactionEngine } from '../persistence/transaction-engine.mjs';
import { readEditorial } from './editorial-reader.mjs';
export class PosterTransport extends TransactionEngine {
    constructor(pool) { super(pool); }
    async read() { return this.transaction(async (_c, q) => { await q('SET TRANSACTION READ ONLY'); const r = (await q('SELECT current_user AS role,current_database() AS db')).rows[0]; if (r.role !== 'daily_slots_editorial_reader' || r.db !== 'postgres')
        throw Error('READER_TARGET'); return readEditorial(sql => q(sql)); }); }
    async mutate(fn) {
        return this.transaction(async (_c, q) => {
            const identity = (await q('SELECT current_user AS role,current_database() AS db')).rows[0];
            if (identity.role !== 'daily_slots_poster_coordinator' || identity.db !== 'postgres')
                throw Error('COORDINATOR_TARGET');
            const result = await q("SELECT state,extract(epoch from clock_timestamp())*1000 AS now FROM daily_slots.poster_state WHERE singleton FOR UPDATE");
            if (result.rows.length !== 1)
                throw Error('POSTER_STATE_MISSING');
            const state = result.rows[0].state;
            const value = fn(state, Number(result.rows[0].now));
            await q('UPDATE daily_slots.poster_state SET state=$1::jsonb WHERE singleton', [JSON.stringify(state)]);
            return value;
        });
    }
}
export const emptyState = () => ({ epoch: 0, lease: null, current: null, paths: {} });
// Short transactions only. No socket/SQL lock spans rendering or object I/O.
// Retired paths never become current again; a stale delete cannot hit new paths.
export class PgVersionStore {
    mutate;
    token = '';
    key = '';
    constructor(transport) { this.mutate = transport.mutate.bind(transport); }
    namespaceKey() { if (!this.token)
        throw Error('LEASE_REQUIRED'); return this.key; }
    fenced(fn) { return this.mutate((s, now) => { if (!this.token || s.lease?.token !== this.token || s.lease.until <= now)
        throw Error('LEASE_LOST'); return fn(s, now); }); }
    async withLock(run) {
        if (this.token)
            throw Error('INSTANCE_BUSY');
        const token = randomUUID();
        this.key = await this.mutate((s, now) => { if (s.lease && s.lease.until > now)
            throw Error('POSTER_BUSY'); for (const p of Object.values(s.paths))
            if (p.state === 'staged')
                p.state = 'retired'; s.epoch++; s.lease = { token, until: now + 120000 }; return s.epoch + ':' + token; });
        this.token = token;
        try {
            return await run();
        }
        finally {
            try {
                await this.fenced(s => { for (const p of Object.values(s.paths))
                    if (p.token === token && p.state === 'staged')
                        p.state = 'retired'; s.lease = null; });
            }
            catch { /* Uncertain release remains leased until expiry; never steal/retry automatically. */ }
            this.token = '';
        }
    }
    current() { return this.fenced(s => structuredClone(s.current)); }
    pending() { return this.fenced(s => Object.entries(s.paths).filter(([, p]) => p.state === 'retired').map(([p]) => p)); }
    stage(paths) { return this.fenced(s => { for (const path of paths) {
        if (s.current?.paths.includes(path))
            continue;
        if (s.paths[path])
            throw Error('PATH_REUSE');
        s.paths[path] = { token: this.token, state: 'staged' };
    } }); }
    publish(v) {
        return this.fenced(s => {
            if (!Number.isFinite(Date.parse(v.receivedAt)) || !Number.isFinite(v.evaluatedAt) || s.current && (Date.parse(v.receivedAt) < Date.parse(s.current.receivedAt) || (v.receiptId === s.current.receiptId && v.evaluatedAt < s.current.evaluatedAt)))
                throw Error('STALE_SOURCE');
            if (!v.paths.every(p => s.paths[p]?.token === this.token && s.paths[p].state === 'staged'))
                throw Error('STALE_PUBLICATION');
            for (const path of s.current?.paths ?? [])
                s.paths[path].state = 'retired';
            for (const path of v.paths)
                s.paths[path].state = 'current';
            s.current = structuredClone(v);
        });
    }
    forget(path) { return this.fenced((s, now) => { if (s.paths[path]?.state !== 'retired')
        throw Error('CURRENT_DELETE_DENIED'); s.paths[path].deletedAt = now; }); }
}
