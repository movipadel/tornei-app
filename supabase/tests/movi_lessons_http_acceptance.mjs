// Explicit local-only acceptance runner. Requires Next.js on 127.0.0.1:3101.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

if (process.env.MOVI_LESSONS_LOCAL_VERIFIED !== '1') throw Error('Verified local runner required');
const status = JSON.parse(execFileSync(process.execPath, ['node_modules/supabase/dist/supabase.js', 'status', '-o', 'json'], { encoding: 'utf8' }));
if (status.API_URL !== 'http://127.0.0.1:55421' || status.DB_URL !== 'postgresql://postgres:postgres@127.0.0.1:55422/postgres' || status.linked_project) throw Error('STOP: target is not local MOVI');
const db = createClient(status.API_URL, status.SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const check = result => { if (result.error) throw result.error; return result.data; };
const teacher = check(await db.from('movi_lesson_teachers').select('*').eq('renderer_key', 'claudio').single());
const offerId = randomUUID();
let teacherChanged = false;
let offerInserted = false;
try {
  check(await db.from('movi_lesson_teachers').update({ whatsapp: '+393331234567', whatsapp_public_consent_at: new Date().toISOString(), revision: teacher.revision + 1 }).eq('id', teacher.id).eq('revision', teacher.revision).select('id').single());
  teacherChanged = true;
  check(await db.from('movi_lesson_offers').insert({ id: offerId, kind: 'disponibile', teacher_id: teacher.id, venue: 'Saluzzo', starts_at: new Date(Date.now() + 3 * 86400000).toISOString(), duration_minutes: 90, seats_available: null, level: null, audience_group: 'misto', description: 'Disponibilità sintetica locale', is_published: true }));
  offerInserted = true;
  const response = await fetch('http://127.0.0.1:3101/api/lessons', { cache: 'no-store' });
  assert.equal(response.status, 200);
  const payload = await response.json();
  const offer = payload.data.find(item => item.id === offerId);
  assert.ok(offer, 'Public offer must be visible');
  assert.equal(offer.level, null);
  assert.equal(offer.audience_group, 'misto');
  assert.equal(offer.teacher.full_name, teacher.full_name);
  assert.equal(offer.teacher.whatsapp, '+393331234567');
  assert.equal(offer.teacher.has_whatsapp_consent, true);
  assert.equal('whatsapp_public_consent_at' in offer.teacher, false);
  assert.equal('photo_url' in offer.teacher, false);
  assert.equal('revision' in offer, false);
  assert.equal((await fetch('http://127.0.0.1:3101/lezioni')).status, 200);
  assert.equal((await fetch('http://127.0.0.1:3101/')).status, 200);
  assert.equal((await fetch('http://127.0.0.1:3101/api/admin/lessons')).status, 401);
  assert.equal((await fetch('http://127.0.0.1:3101/api/staff/daily-slots')).status, 401);
  console.log('LOCAL_LESSONS_HTTP_ACCEPTANCE=PASS');
  if (process.env.MOVI_LESSONS_PREVIEW_HOLD === '1') await new Promise(resolve => setTimeout(resolve, 180_000));
} finally {
  if (offerInserted) check(await db.from('movi_lesson_offers').delete().eq('id', offerId));
  if (teacherChanged) check(await db.from('movi_lesson_teachers').update({
    full_name: teacher.full_name, qualification: teacher.qualification,
    grammatical_gender: teacher.grammatical_gender, whatsapp: teacher.whatsapp,
    whatsapp_public_consent_at: teacher.whatsapp_public_consent_at,
    is_active: teacher.is_active, revision: teacher.revision, updated_at: teacher.updated_at,
  }).eq('id', teacher.id));
}
