import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { SignJWT } from 'jose';

if (process.env.PADELLERIA_LOCAL_VERIFIED !== '1' ||
    process.env.SUPABASE_URL !== 'http://127.0.0.1:55421' ||
    process.env.NEXT_PUBLIC_APP_URL !== 'http://localhost:3100') {
  throw new Error('VERIFIED_LOCAL_HTTP_RUNNER_REQUIRED');
}
const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});
const base = 'http://127.0.0.1:3100';
const slug = 'padelseries-demo-attivita';
const response = async (path, cookie = '') => {
  const result = await fetch(base + path, { headers: cookie ? { Cookie: cookie } : {} });
  return { status: result.status, body: await result.json() };
};

const { data: circuit, error: circuitError } = await db.from('circuits')
  .select('id').eq('slug', slug).maybeSingle();
const { data: admin, error: adminError } = await db.from('staff_users')
  .select('id,role,is_active').eq('email', 'padelleria-admin@example.invalid').maybeSingle();
assert.ifError(circuitError);
assert.ifError(adminError);
assert.ok(circuit && admin?.role === 'admin' && admin.is_active, 'Local circuit/Admin fixtures required');

const unauthenticated = await response(`/api/admin/circuits/${circuit.id}/rankings`);
assert.equal(unauthenticated.status, 401);
const adminToken = await new SignJWT({ sid: admin.id, role: 'admin' })
  .setProtectedHeader({ alg: 'HS256' }).setIssuedAt().setExpirationTime('1h')
  .sign(new TextEncoder().encode('padelleria-local-only-session-secret-2026'));
const adminCookie = `staff_session=${adminToken}`;

const login = await fetch(base + '/api/auth/login', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: 'requests-demo-1@example.invalid', password: 'Requests-Local-2026!' }),
});
assert.equal(login.status, 200, 'Synthetic local Auth fixture must authenticate');
const userCookie = login.headers.getSetCookie().map((part) => part.split(';')[0]).join('; ');
assert.ok(userCookie);

const [publicView, adminView, activities] = await Promise.all([
  response(`/api/circuits/${slug}`),
  response(`/api/admin/circuits/${circuit.id}/rankings`, adminCookie),
  response('/api/user/activities?limit=50', userCookie),
]);
assert.equal(publicView.status, 200);
assert.equal(adminView.status, 200);
assert.equal(activities.status, 200);
const publicGroups = publicView.body.ranking_groups;
const adminGroups = adminView.body.data.ranking_groups;
const activityRows = activities.body.data.filter((row) => row.type === 'circuit' && row.title === 'PadelSeries Demo Attività');
assert.ok(publicGroups.length >= 2 && activityRows.length >= 2);

let compared = 0;
for (const group of publicGroups) {
  const adminGroup = adminGroups.find((item) => item.id === group.id);
  assert.ok(adminGroup);
  assert.deepEqual(adminGroup.ranking.map(({ position, player_name, total_points, events_played }) =>
    [position, player_name, total_points, events_played]),
  group.ranking.map(({ position, player_name, total_points, events_played }) =>
    [position, player_name, total_points, events_played]));
  for (const row of group.ranking) {
    assert.ok(!('player_key' in row) && !('player_identity_id' in row) && !('account_user_id' in row));
  }
  const personal = await response(`/api/user/circuits/${slug}?group=${group.id}`, userCookie);
  assert.equal(personal.status, 200);
  assert.equal(personal.body.state, 'ready');
  const activity = activityRows.find((row) => row.classification_id === group.id);
  assert.ok(activity);
  const rank = group.ranking.find((row) => row.position === personal.body.position.position);
  assert.ok(rank);
  assert.deepEqual([personal.body.position.points, personal.body.position.events_played],
    [rank.total_points, rank.events_played]);
  assert.deepEqual([activity.position, activity.points, activity.events_played],
    [rank.position, rank.total_points, rank.events_played]);
  compared += 1;
}
console.log(`Circuit ranking LOCAL HTTP parity PASS: ${compared} groups; public/Admin/personal/activities; no fixture writes.`);
