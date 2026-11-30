import { projectForApp } from './editorial-projection.mjs';
import { validate, romeParts } from './validation.mjs';
import { canonical, digest } from './content.mjs';
import { SYNTHETIC_RECEIPT_IDS } from './poster/pipeline.mjs';
import { PosterTransport } from './poster/pg-bindings.mjs';
const empty = () => ({ state: 'unavailable', date: null, acquiredAt: null, venues: [], total: 0, venueCount: 0 });
// Authorization must come from trusted server config, never JSON/browser inputs.
export function appAvailability(source, now, auth) {
    try {
        const r = source.snapshot.latestReceived, s = source.snapshot.latestSuccess;
        if (!Number.isFinite(now) || !auth?.enabled || !auth.identityId || source.identityId !== auth.identityId || source.streamId !== 'daily-slots' || !r || !s || !Number.isFinite(Date.parse(auth.realReceivedFrom)) || Date.parse(r.received_at) < Date.parse(auth.realReceivedFrom) || !/^[a-f0-9-]{36}$/.test(r.receipt_id) || SYNTHETIC_RECEIPT_IDS.some(id => id === r.receipt_id))
            return empty();
        const received = Date.parse(r.received_at);
        if (!Number.isFinite(received) || received > now)
            return empty();
        const p = validate(r.payload, received);
        if (p.status !== 'SUCCESS' || p.date !== romeParts(now).date || now - Date.parse(p.acquired_at) > 86400000 || digest(canonical(p)) !== r.payload_hash || s.receipt_id !== r.receipt_id || s.payload_hash !== r.payload_hash || s.received_at !== r.received_at || digest(canonical(s.payload)) !== r.payload_hash)
            return empty();
        const projected = projectForApp({ latestReceived: { ...r, payload: p }, latestSuccess: { ...s, payload: p } }, now, { delayAfterMs: 86400000 });
        const order = ['saluzzo', 'manta', 'costigliole', 'centallo', 'revello'];
        const venues = projected.availability.venues.map(v => ({ id: v.id, name: v.name, slots: [...new Set(v.slots)].sort() })).filter(v => v.slots.length).sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
        const total = venues.reduce((n, v) => n + v.slots.length, 0);
        return { state: total ? 'available' : 'empty', date: p.date, acquiredAt: p.acquired_at, venues, total, venueCount: venues.length };
    }
    catch {
        return empty();
    }
}
// Existing SELECT-only reader role; caller supplies a server-only TLS pool.
// Not connected to the operational factory or the synthetic Function.
export async function readAppAvailability(pool, now, auth) {
    if (!auth?.enabled)
        return empty();
    const transport = new PosterTransport(pool);
    try {
        return appAvailability(await transport.read(), now, auth);
    }
    catch {
        return empty();
    }
    finally {
        await transport.close();
    }
}
