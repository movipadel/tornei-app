import { createHash } from 'node:crypto';
export const digest = (s) => createHash('sha256').update(s).digest('hex');
export function canonical(v) {
    if (Array.isArray(v))
        return '[' + v.map(canonical).join(',') + ']';
    if (v && typeof v === 'object') {
        const object = v;
        return '{' + Object.keys(object).sort().map(k => JSON.stringify(k) + ':' + canonical(object[k])).join(',') + '}';
    }
    const result = JSON.stringify(v);
    if (result === undefined)
        throw new Error('Not JSON');
    return result;
}
