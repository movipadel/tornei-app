export const MAX_BYTES = 16 * 1024;
export const MAX_AGE_MS = 15 * 60 * 1000;
export const FUTURE_SKEW_MS = 60 * 1000;
const names = { saluzzo: 'Saluzzo', manta: 'Manta', costigliole: 'Costigliole', centallo: 'Centallo', revello: 'Revello' };
export const ERROR_CODES = ['PLANNING_UNAVAILABLE', 'PLANNING_NOT_LOADED', 'FIELD_MISMATCH', 'SLOTS_UNVERIFIABLE', 'SLOT_LIMIT_EXCEEDED', 'ACCESS_RESTRICTED', 'UNKNOWN_ERROR'];
export class Rejection extends Error {
    status;
    code;
    constructor(status, code) { super(code); this.status = status; this.code = code; }
}
function insist(ok, code) { if (!ok)
    throw new Rejection(422, code); }
function object(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
function keys(v, expected) {
    insist(Object.keys(v).length === expected.length && expected.every(k => Object.hasOwn(v, k)), 'INVALID_FIELDS');
}
export function romeParts(ms) {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
    }).formatToParts(ms).map(p => [p.type, p.value]));
    return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}:${p.second}` };
}
export function validate(value, now) {
    insist(object(value), 'INVALID_OBJECT');
    keys(value, ['schema_version', 'date', 'timezone', 'acquired_at', 'season', 'duration_minutes', 'minimum_start_time', 'status', 'publication_eligible', 'venues', 'total_unique_slots', 'venues_with_availability', 'errors']);
    const p = value;
    insist(p.schema_version === '1.0', 'SCHEMA_VERSION');
    insist(typeof p.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(p.date), 'INVALID_DATE');
    const dateMs = Date.parse(p.date + 'T00:00:00Z');
    insist(Number.isFinite(dateMs) && new Date(dateMs).toISOString().slice(0, 10) === p.date, 'INVALID_DATE');
    insist(p.timezone === 'Europe/Rome', 'TIMEZONE');
    insist(typeof p.acquired_at === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?\+0[12]:00$/.test(p.acquired_at), 'INVALID_TIMESTAMP');
    const acquired = Date.parse(p.acquired_at);
    insist(Number.isFinite(acquired), 'INVALID_TIMESTAMP');
    const local = romeParts(acquired);
    insist(local.date === p.date && local.date === p.acquired_at.slice(0, 10) && local.time === p.acquired_at.slice(11, 19), 'TIMESTAMP_DATE_OR_OFFSET');
    insist(now - acquired <= MAX_AGE_MS && acquired - now <= FUTURE_SKEW_MS && romeParts(now).date === p.date, 'STALE_OR_FUTURE');
    const md = p.date.slice(5);
    const winter = md >= '10-15' || md <= '04-15';
    insist(p.season === (winter ? 'winter' : 'summer'), 'SEASON');
    insist(p.duration_minutes === 90, 'DURATION');
    insist(p.minimum_start_time === '17:00', 'MINIMUM_TIME');
    insist(p.publication_eligible === false, 'PUBLICATION_DISABLED');
    insist(p.status === 'SUCCESS' || p.status === 'PARTIAL', 'OVERALL_STATUS');
    insist(Array.isArray(p.errors), 'ERRORS_ARRAY');
    insist(Array.isArray(p.venues) && p.venues.length === 5, 'VENUE_COUNT');
    const seen = new Set();
    let total = 0;
    let available = 0;
    let failed = 0;
    for (const v of p.venues) {
        insist(object(v), 'VENUE_OBJECT');
        keys(v, ['id', 'name', 'status', 'slots']);
        insist(typeof v.id === 'string' && Object.hasOwn(names, v.id), 'UNKNOWN_VENUE');
        insist(!seen.has(v.id), 'DUPLICATE_VENUE');
        seen.add(v.id);
        insist(v.name === names[v.id], 'VENUE_NAME');
        insist(['OK_WITH_SLOTS', 'OK_NO_SLOTS', 'EXCLUDED_SEASONAL', 'ERROR'].includes(v.status), 'VENUE_STATUS');
        insist(Array.isArray(v.slots), 'SLOTS_ARRAY');
        insist(v.slots.length <= (v.id === 'revello' ? 4 : 8), 'SLOT_LIMIT');
        if (v.id === 'revello' && winter)
            insist(v.status === 'EXCLUDED_SEASONAL', 'REVELLO_WINTER');
        else
            insist(v.status !== 'EXCLUDED_SEASONAL', 'INVALID_EXCLUSION');
        insist(v.status === 'OK_WITH_SLOTS' ? v.slots.length > 0 : v.slots.length === 0, 'VENUE_SLOTS_STATUS');
        let previous = '';
        for (const slot of v.slots) {
            insist(typeof slot === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(slot), 'SLOT_FORMAT');
            insist(slot >= '17:00', 'SLOT_BEFORE_MINIMUM');
            insist(slot > previous, 'SLOT_ORDER_OR_DUPLICATE');
            insist(Date.parse(`${p.date}T${slot}:00${p.acquired_at.slice(-6)}`) > acquired, 'SLOT_PAST');
            previous = slot;
        }
        total += v.slots.length;
        if (v.slots.length)
            available++;
        if (v.status === 'ERROR')
            failed++;
    }
    insist(p.total_unique_slots === total && p.venues_with_availability === available && total <= (winter ? 32 : 36), 'TOTALS');
    insist(p.status === 'SUCCESS' ? failed === 0 && p.errors.length === 0 : failed > 0 && p.errors.length > 0, 'OVERALL_ERRORS');
    const errorVenues = new Set();
    for (const error of p.errors) {
        insist(object(error), 'ERROR_OBJECT');
        keys(error, ['venue_id', 'code']);
        insist(typeof error.venue_id === 'string' && Object.hasOwn(names, error.venue_id), 'ERROR_UNKNOWN_VENUE');
        insist(!errorVenues.has(error.venue_id), 'ERROR_DUPLICATE');
        insist(ERROR_CODES.includes(error.code), 'ERROR_CODE');
        insist(p.venues.some((v) => v.id === error.venue_id && v.status === 'ERROR'), 'ERROR_ORPHAN');
        errorVenues.add(error.venue_id);
    }
    insist(errorVenues.size === failed, 'ERROR_MISSING');
    return p;
}
