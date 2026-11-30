// Inject an already target/TLS-verified READ ONLY executor. No pg pool/factory here.
// One SQL snapshot: latest received is never replaced with an older SUCCESS.
export const editorialReadSql = `SELECT r.identity_id, s.stream_id,
 jsonb_build_object('latestReceived', CASE WHEN r.receipt_id IS NULL THEN NULL ELSE
 jsonb_build_object('receipt_id',r.receipt_id,'received_at',r.received_at,'payload_hash',r.payload_hash,'payload',p.payload) END,
 'latestSuccess', CASE WHEN r.status='SUCCESS' AND s.latest_success=r.receipt_id THEN
 jsonb_build_object('receipt_id',r.receipt_id,'received_at',r.received_at,'payload_hash',r.payload_hash,'payload',p.payload) ELSE NULL END) AS snapshot
 FROM daily_slots.streams s LEFT JOIN daily_slots.receipts r ON r.receipt_id=s.latest_received AND r.stream_id=s.stream_id
 LEFT JOIN daily_slots.payloads p ON p.receipt_id=r.receipt_id AND p.stream_id=r.stream_id AND p.received_at=r.received_at
 WHERE s.stream_id='daily-slots'`;
export async function readEditorial(execute) {
    const { rows } = await execute(editorialReadSql);
    if (rows.length !== 1 || typeof rows[0].identity_id !== 'string' || rows[0].stream_id !== 'daily-slots' || !rows[0].snapshot)
        throw Error('EDITORIAL_SOURCE_UNAVAILABLE');
    return { identityId: rows[0].identity_id, streamId: 'daily-slots', snapshot: rows[0].snapshot };
}
