import { romeParts } from './validation.mjs';
// Separate future application projection, not an ingest policy or a V1 extension.
// A caller MUST supply an editorial threshold; none is approved or configured here.
export function projectForApp(snapshot, now, policy) {
    if (!Number.isFinite(policy.delayAfterMs) || policy.delayAfterMs < 0)
        throw new Error('Editorial policy required');
    const today = romeParts(now);
    const complete = snapshot.latestSuccess?.payload.date === today.date ? snapshot.latestSuccess : null;
    const latest = snapshot.latestReceived?.payload.date === today.date ? snapshot.latestReceived : null;
    return {
        date: today.date,
        lastAttemptAt: latest?.payload.acquired_at ?? null,
        incomplete: latest?.payload.status === 'PARTIAL',
        freshness: complete ? (now - Date.parse(complete.payload.acquired_at) > policy.delayAfterMs ? 'DELAYED' : 'CURRENT') : null,
        availability: complete ? {
            acquired_at: complete.payload.acquired_at,
            venues: complete.payload.venues.map(v => ({ id: v.id, name: v.name, acquisition_status: v.status, slots: v.slots.filter(slot => slot + ':00' > today.time) }))
        } : null
    };
}
