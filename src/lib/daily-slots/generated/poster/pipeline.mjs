// Operational entry point. No remote reader or publication permission is wired in 05A.
export const SYNTHETIC_RECEIPT_IDS = Object.freeze([
    'e8014130-935e-4603-8a25-a0cc7100fbf5',
    '3dee0fb6-c588-469a-a16d-5d13a1e589cd',
]);
export const noPoster = (reason) => ({ kind: 'skipped', reason, publication_eligible: false, artifacts: null });
export function consumeOperationalPoster(snapshot) {
    if (!snapshot || typeof snapshot !== 'object')
        return noPoster('INVALID_SNAPSHOT');
    const s = snapshot;
    for (const key of ['latestReceived', 'latestSuccess']) {
        const row = s[key];
        if (row && typeof row === 'object' && 'receipt_id' in row &&
            SYNTHETIC_RECEIPT_IDS.some(id => id === row.receipt_id))
            return noPoster('SYNTHETIC_RECEIPT');
    }
    // No caller-controlled boolean, publication_eligible flag, UUID or fixture
    // can authorize consumption. The future trusted approval mechanism is a proposal only.
    return noPoster('REAL_ACQUISITION_AUTHORIZATION_REQUIRED');
}
