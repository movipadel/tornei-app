import { Rejection } from '../validation.mjs';
import { budgets } from '../budgets.mjs';
export class TransactionFailure extends Rejection {
    transactionOutcome;
    constructor(code, outcome) { super(503, code); this.transactionOutcome = outcome; }
}
export class TransactionEngine {
    pool;
    constructor(pool) { this.pool = pool; }
    async transaction(work, signal) {
        const deadline = new AbortController();
        const deadlineTimer = setTimeout(() => deadline.abort(), budgets.db);
        signal = signal ? AbortSignal.any([signal, deadline.signal]) : deadline.signal;
        const started = performance.now();
        let client;
        let begun = false, committing = false, discard = false;
        const onClientError = () => { discard = true; };
        let outcome = 'UNKNOWN';
        let pending;
        const check = () => { if (signal?.aborted || performance.now() - started >= budgets.db)
            throw new Rejection(503, 'PERSISTENCE_TIMEOUT'); };
        const send = (text, values = []) => {
            const result = client.query(text, values);
            pending = result;
            // Observe ACKs even when the application no longer awaits the result.
            void result.then(() => { if (text === 'COMMIT') {
                outcome = 'COMMIT_CONFIRMED';
                begun = false;
            } if (text === 'ROLLBACK') {
                outcome = 'ROLLBACK_CONFIRMED';
                begun = false;
            } }, () => { });
            void result.then(() => { if (pending === result)
                pending = undefined; }, () => { if (pending === result)
                pending = undefined; });
            return result;
        };
        const untilAbort = async (result) => {
            let abort;
            try {
                return await Promise.race([result, new Promise((_, reject) => {
                        abort = () => reject(new Rejection(503, 'PERSISTENCE_TIMEOUT'));
                        if (signal.aborted)
                            abort();
                        else
                            signal.addEventListener('abort', abort, { once: true });
                    })]);
            }
            finally {
                signal.removeEventListener('abort', abort);
            }
        };
        const cleanup = async () => {
            const end = performance.now() + budgets.cleanup;
            const drain = async (p) => {
                let timer;
                try {
                    await Promise.race([p.catch(() => { }), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('CLEANUP_TIMEOUT')), Math.max(1, end - performance.now())); })]);
                }
                finally {
                    clearTimeout(timer);
                }
            };
            try {
                if (pending)
                    await drain(pending);
                if (begun && !committing) {
                    if (performance.now() >= end)
                        throw new Error('CLEANUP_TIMEOUT');
                    const rollback = send('ROLLBACK');
                    await drain(rollback);
                    if (outcome !== 'ROLLBACK_CONFIRMED')
                        discard = true;
                }
            }
            catch {
                discard = true;
            }
            if (pending || begun || outcome === 'UNKNOWN')
                discard = true;
        };
        try {
            check();
            // pg-pool owns its 2s timeout and removes expired waiters. Await it:
            // no detached acquisition can deliver a client after this invocation ends.
            client = await this.pool.connect();
            client.on('error', onClientError);
            check();
            const query = async (text, values = []) => {
                check();
                const ms = Math.max(1, Math.min(budgets.statement, Math.floor(budgets.db - (performance.now() - started))));
                await untilAbort(send("SELECT set_config('statement_timeout',$1,true),set_config('lock_timeout',$2,true)", [String(ms), String(Math.min(budgets.lock, ms))]));
                check();
                return untilAbort(send(text, values));
            };
            // Mark BEGIN in-flight: if ACK is lost it is not safe to assume no transaction.
            begun = true;
            await untilAbort(send('BEGIN'));
            check();
            await untilAbort(send("SELECT set_config('transaction_timeout',$1,true),set_config('idle_in_transaction_session_timeout',$2,true)", [String(budgets.transaction), String(budgets.idleTransaction)]));
            const value = await work(client, query);
            check();
            // Setup the final statement budget before marking COMMIT dispatched.
            await query("SELECT 1");
            check();
            committing = true;
            await untilAbort(send('COMMIT'));
            check();
            return value;
        }
        catch (error) {
            if (client)
                await cleanup();
            if (signal?.aborted)
                discard = true;
            const code = error.code;
            const acquisitionTimeout = !client && /timeout exceeded when trying to connect|Connection terminated due to connection timeout/.test(error.message ?? '');
            throw new TransactionFailure(signal?.aborted || acquisitionTimeout || ['57014', '55P03', '25P03', '25P04', 'PERSISTENCE_TIMEOUT'].includes(code ?? '') ? 'PERSISTENCE_TIMEOUT' : 'PERSISTENCE_UNAVAILABLE', outcome);
        }
        finally {
            clearTimeout(deadlineTimer);
            // pg Client.end destroys a non-pipelined socket with an active query.
            // Pending promises have observers, cannot enqueue business work, and the
            // discarded client cannot return to the pool. No CancelRequest is sent.
            const destroy = discard || begun || !!pending;
            client?.release(destroy);
            // A discarded socket can still emit its terminal error on the next tick.
            // Keep the observer until the client is collected; healthy idle clients
            // return to pg-pool's own error handling without accumulating listeners.
            if (!destroy)
                client?.removeListener('error', onClientError);
        }
    }
    close() { return this.pool.end(); }
}
