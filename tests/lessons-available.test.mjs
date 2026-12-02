import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import sharp from 'sharp';
import ts from 'typescript';
import { renderPoster } from '../src/lib/lessonPosterV13/src/renderer.mjs';

const require = createRequire(import.meta.url);
const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('frozen V1.3 renderer graphics remain functional with MOVI Sharp', async () => {
  const now = Date.parse('2026-12-01T10:00:00+01:00');
  for (const maestro of ['claudio', 'erika', 'lorenzo']) {
    for (const tipologia of ['disponibile', 'gruppo', 'tema', 'guidata']) {
      const input = { tipologia, maestro, sede: 'SALUZZO', data: '2026-12-05', inizio: '19:00', durata: 90,
        posti: tipologia === 'disponibile' ? undefined : 2, tema: tipologia === 'tema' ? 'Bandeja e controllo della rete' : undefined };
      for (const livello of [undefined, 'intermedio']) {
        const { jpeg, plan } = await renderPoster({ ...input, livello }, { now });
        const meta = await sharp(jpeg).metadata();
        assert.deepEqual([meta.width, meta.height, meta.format], [1080, 1920, 'jpeg']);
        assert.equal(Boolean(plan.level), Boolean(livello));
      }
    }
  }
});

test('teacher editorial overrides preserve frozen photograph and renderer positions', async () => {
  const base = { tipologia: 'guidata', maestro: 'claudio', sede: 'CENTALLO', data: '2026-12-05', inizio: '19:00', durata: 90, posti: 3 };
  const original = await renderPoster(base, { now: Date.parse('2026-12-01T10:00:00+01:00') });
  const changed = await renderPoster({ ...base, teacherFullName: 'claudio fabbri', teacherQualification: 'Istruttore I° grado FITP' }, { now: Date.parse('2026-12-01T10:00:00+01:00') });
  assert.equal(changed.plan.teacher.file, original.plan.teacher.file);
  assert.equal(changed.plan.teacher.x, original.plan.teacher.x);
  assert.equal(changed.plan.teacher.y, original.plan.teacher.y);
  assert.equal(changed.plan.teacher.first, 'CLAUDIO');
  assert.equal(changed.plan.teacher.last, 'FABBRI');
  await assert.rejects(renderPoster({ ...base, teacherFullName: 'Claudio' }), /Nome e cognome/);
});

test('contact and WhatsApp text use approved contact and safe grammatical forms', async () => {
  const source = await read('src/lib/lessons.ts');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const box = { exports: {}, require: name => name === './playerProfile' ? { playerProfileClubs: ['Saluzzo','Manta','Costigliole','Centallo','Revello'], playerProfileLevels: ['principiante','intermedio','avanzato'] } : require(name), Intl, Date, Number, Object, encodeURIComponent };
  vm.runInNewContext(code, box);
  const m = box.exports;
  const offer = { kind: 'gruppo', starts_at: '2026-12-05T18:00:00Z', venue: 'Saluzzo', seats_available: 1,
    teacher: { renderer_key: 'erika', grammatical_gender: 'femminile', full_name: 'Erika Castello', whatsapp: '+393331234567', has_whatsapp_consent: true } };
  assert.match(m.lessonShareText(offer), /1 posto disponibile/);
  assert.match(m.lessonShareText(offer), /la maestra/);
  assert.ok(m.lessonShareText(offer).startsWith('🎾'));
  assert.match(m.lessonContactUrl(offer), /^https:\/\/wa\.me\/393331234567\?text=/);
  assert.equal(m.lessonContactUrl({ ...offer, teacher: { ...offer.teacher, has_whatsapp_consent: false } }), null);
  assert.equal(m.lessonContactUrl({ ...offer, teacher: { ...offer.teacher, whatsapp: '123' } }), null);
});

test('public WhatsApp contact copy is UTF-8 safe for all kinds and uses the Rome year', async () => {
  const source = await read('src/lib/lessons.ts');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const box = { exports: {}, require: name => name === './playerProfile' ? { playerProfileClubs: [], playerProfileLevels: [] } : require(name), Intl, Date, Number, Object, encodeURIComponent };
  vm.runInNewContext(code, box);
  const m = box.exports;
  const teacher = { full_name: 'Erika Castello', whatsapp: '+393331234567', has_whatsapp_consent: true };
  const now = Date.parse('2026-12-01T10:00:00+01:00');
  for (const kind of ['disponibile', 'gruppo', 'tema', 'guidata']) {
    const url = m.lessonContactUrl({ kind, starts_at: '2026-12-02T18:30:00+01:00', venue: 'Costigliole', teacher }, now);
    const parsed = new URL(url);
    assert.equal(parsed.origin, 'https://wa.me');
    assert.equal(parsed.pathname, '/393331234567');
    assert.equal(parsed.searchParams.get('text'), `Ciao Erika! Ho visto sull'app MOVI la tua proposta di ${m.lessonPresentation[kind].title.toLowerCase()} del 2 dicembre alle 18:30 a Costigliole. È ancora disponibile?`);
    assert.doesNotMatch(url, /%EF%BF%BD|🎾/u);
  }
  const yearOffer = { kind: 'guidata', starts_at: '2027-01-02T18:30:00+01:00', venue: 'Costigliole', teacher };
  assert.match(new URL(m.lessonContactUrl(yearOffer, Date.parse('2026-12-31T22:30:00Z'))).searchParams.get('text'), /2 gennaio 2027 alle 18:30/u);
  assert.match(new URL(m.lessonContactUrl(yearOffer, Date.parse('2026-12-31T23:30:00Z'))).searchParams.get('text'), /2 gennaio alle 18:30/u);
});

test('public lesson schedule follows V1.2 Rome-day reinforcement and keeps actual date and time', async () => {
  const source = await read('src/lib/lessons.ts');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const box = { exports: {}, require: name => name === './playerProfile' ? { playerProfileClubs: [], playerProfileLevels: [] } : require(name), Intl, Date, Number, Object };
  vm.runInNewContext(code, box);
  const { lessonPublicSchedule } = box.exports;
  const now = Date.parse('2026-12-01T08:00:00+01:00');
  const schedule = (starts_at, duration_minutes = 90) => lessonPublicSchedule({ starts_at, duration_minutes }, now);
  assert.equal(schedule('2026-12-01T09:00:00+01:00').reinforcement, 'STAMATTINA');
  assert.equal(schedule('2026-12-01T15:00:00+01:00').reinforcement, 'OGGI POMERIGGIO');
  assert.equal(schedule('2026-12-01T19:00:00+01:00').reinforcement, 'STASERA');
  assert.equal(schedule('2026-12-02T19:00:00+01:00').reinforcement, 'DOMANI');
  assert.equal(schedule('2026-12-03T19:00:00+01:00').reinforcement, '');
  assert.match(schedule('2026-12-01T19:00:00+01:00').date, /Martedì 1 dicembre/);
  assert.equal(schedule('2026-12-01T19:00:00+01:00').time, '19:00 – 20:30');
  assert.equal(schedule('2026-12-01T23:30:00+01:00').time, '23:30 – 01:00 (+1 giorno)');
  assert.equal(schedule('2026-12-01T19:00:00+01:00').duration, 90);
});

test('Rome form end time and teacher grammar preserve custom descriptions', async () => {
  const source = await read('src/lib/lessons.ts');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const box = { exports: {}, require: name => name === './playerProfile' ? { playerProfileClubs: [], playerProfileLevels: [] } : require(name), Intl, Date, Number, Object };
  vm.runInNewContext(code, box);
  const m = box.exports;
  assert.equal(m.lessonFormEndTime('2026-12-01', '19:00', 90), '19:00 – 20:30');
  assert.equal(m.lessonFormEndTime('2026-12-01', '23:30', 90), '23:30 – 01:00 (+1 giorno)');
  assert.equal(m.lessonFormEndTime('2026-03-29', '02:30', 90), null);
  assert.equal(m.lessonGuidedDescription('femminile'), '3 partecipanti + la maestra, che gioca un set in coppia con ognuno.');
  assert.equal(m.lessonEffectiveDescription({ kind: 'guidata', description: m.lessonPresentation.guidata.description, teacher: { grammatical_gender: 'femminile' } }), m.lessonGuidedDescription('femminile'));
  assert.equal(m.lessonEffectiveDescription({ kind: 'guidata', description: '3 partecipanti + l’istruttore, che gioca un set in coppia con ognuno.', teacher: { grammatical_gender: 'maschile' } }), m.lessonGuidedDescription('maschile'));
  assert.equal(m.lessonEffectiveDescription({ kind: 'guidata', description: 'Descrizione personalizzata', teacher: { grammatical_gender: 'femminile' } }), 'Descrizione personalizzata');
  const femaleOffer = { kind: 'guidata', description: m.lessonPresentation.guidata.description, teacher: { full_name: 'Erika Castello', grammatical_gender: 'femminile' } };
  const description = m.lessonEffectiveDescription(femaleOffer);
  assert.match(m.lessonShareText({ ...femaleOffer, description }), /3 partecipanti \+ la maestra/);
  const { plan } = await renderPoster({ tipologia: 'guidata', maestro: 'erika', sede: 'SALUZZO', data: '2099-12-05', inizio: '19:00', durata: 90, posti: 3, descrizione: description });
  assert.equal(plan.description, description);
});

test('FOCUS TECNICO is consistent across the saved proposal, public card and frozen poster', async () => {
  const source = await read('src/lib/lessons.ts');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const box = { exports: {}, require: name => name === './playerProfile' ? { playerProfileClubs: [], playerProfileLevels: [] } : require(name) };
  vm.runInNewContext(code, box);
  const { lessonPresentation, lessonPublicTitle } = box.exports;
  assert.equal(lessonPresentation.tema.title, 'FOCUS TECNICO');
  assert.equal(lessonPublicTitle('tema'), 'FOCUS TECNICO');
  for (const kind of ['disponibile', 'gruppo', 'guidata']) assert.equal(lessonPublicTitle(kind), lessonPresentation[kind].title);
  const { plan } = await renderPoster({ tipologia: 'tema', maestro: 'claudio', sede: 'CENTALLO', data: '2099-12-05', inizio: '19:00', durata: 90, posti: 3, tema: 'Bandeja' });
  assert.deepEqual(plan.type.title, ['FOCUS', 'TECNICO']);
});

test('saved level and group reach the V1.3 JPEG independently, without storing it', async () => {
  const route = await read('src/app/api/admin/lessons/[id]/poster/route.ts');
  assert.match(route, /lessonPosterV13\/src\/renderer\.mjs/);
  assert.match(route, /livello: offer\.level, gruppo: offer\.audience_group/);
  assert.match(route, /'Cache-Control': 'private, no-store'/);
  const base = { tipologia: 'tema', maestro: 'claudio', sede: 'CENTALLO', data: '2099-12-05', inizio: '19:00', durata: 90, posti: 3, tema: 'Bandeja' };
  for (const [livello, gruppo, expected] of [
    ['principiante', null, ['LIVELLO', 'PRINCIPIANTE']],
    [null, 'femminile', ['GRUPPO', 'FEMMINILE']],
    ['principiante', 'femminile', ['LIVELLO', 'PRINCIPIANTE', 'GRUPPO', 'FEMMINILE']],
    [null, null, []],
  ]) {
    const { jpeg, plan, bounds } = await renderPoster({ ...base, livello, gruppo });
    assert.deepEqual(bounds.filter(item => item.row === 'level').map(item => item.text), expected);
    assert.equal(plan.level, livello?.toUpperCase());
    assert.equal(plan.group, gruppo?.toUpperCase());
    assert.deepEqual([(await sharp(jpeg).metadata()).width, (await sharp(jpeg).metadata()).height], [1080, 1920]);
  }
});

test('protected poster route renders the saved V1.3 offer as an in-memory JPEG', async () => {
  const source = await read('src/app/api/admin/lessons/[id]/poster/route.ts');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const offer = {
    id: '10000000-0000-4000-8000-000000000001', revision: 1, kind: 'tema',
    starts_at: '2099-12-05T18:00:00Z', duration_minutes: 90, seats_available: 3,
    venue: 'Centallo', level: 'principiante', audience_group: 'femminile',
    theme: 'Bandeja', description: 'Bandeja',
    teacher: { renderer_key: 'claudio', full_name: 'Claudio Fabbri', qualification: 'Istruttore', is_active: true, revision: 1 },
  };
  const box = { exports: {}, URL, Response, Request, Date, Number, Object, Map, Uint8Array,
    require: name => name === '@/lib/operatorAuthorization' ? {
      guardOperatorPermission: async () => null, getCurrentOperator: async () => ({ sid: 'synthetic-admin' }),
    } : name === '@/lib/lessonsServer' ? {
      getLessonOffer: async () => offer, lessonJson: (body, status) => Response.json(body, { status }),
    } : name === '@/lib/lessonTeacherPhotoServer' ? { lessonTeacherPhotoSource: async () => null }
      : name === '@/lib/lessonPosterV13/src/renderer.mjs' ? { renderPoster } : require(name),
  };
  vm.runInNewContext(code, box);
  const response = await box.exports.GET(
    new Request(`https://movi.invalid/api/admin/lessons/${offer.id}/poster?revision=1`),
    { params: Promise.resolve({ id: offer.id }) },
  );
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'image/jpeg');
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  const image = await sharp(Buffer.from(await response.arrayBuffer())).metadata();
  assert.deepEqual([image.width, image.height, image.format], [1080, 1920, 'jpeg']);
  assert.equal(source.includes('storage.from('), false);
});

test('lesson group is optional, independent of level and validated for all four kinds', async () => {
  const source = await read('src/lib/lessonsServer.ts');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const box = { exports: {}, Date, Number, Object, String, Promise, RegExp,
    require: name => name === 'server-only' ? {} : name === './supabaseAdmin' ? {} : name === './lessons' ? {
      lessonGroups: ['maschile','femminile','misto'], lessonKinds: ['disponibile','gruppo','tema','guidata'],
      lessonPresentation: { disponibile: { description: 'Disponibilità' }, gruppo: { description: 'Gruppo' }, tema: { description: '' }, guidata: { description: 'Guidata' } },
    } : name === './playerProfile' ? { playerProfileClubs: ['Saluzzo'], playerProfileLevels: ['principiante','intermedio','avanzato'] }
      : name === './lessonPosterV13/src/renderer.mjs' ? { resolveStart: (date, time) => Date.parse(`${date}T${time}:00+01:00`) } : require(name),
  };
  vm.runInNewContext(code, box);
  const { parseLessonOffer } = box.exports;
  const base = { teacher_id: '10000000-0000-4000-8000-000000000001', venue: 'Saluzzo', duration_minutes: 90,
    seats_available: 2, theme: 'Bandeja', date: '2099-12-05', time: '19:00', description: 'Proposta sintetica' };
  const cases = [
    { level: null, audience_group: null },
    { level: 'intermedio', audience_group: null },
    { level: null, audience_group: 'femminile' },
    { level: 'principiante', audience_group: 'misto' },
  ];
  for (const kind of ['disponibile', 'gruppo', 'tema', 'guidata']) {
    for (const combination of cases) {
      const parsed = await parseLessonOffer({ ...base, kind, ...combination });
      assert.equal(parsed.level, combination.level);
      assert.equal(parsed.audience_group, combination.audience_group);
    }
  }
  await assert.rejects(parseLessonOffer({ ...base, kind: 'gruppo', audience_group: 'tutti' }), /Gruppo non valido/);
  const migration = await read('supabase/migrations/20261201162937_lessons_available_staff_permissions.sql');
  assert.match(migration, /audience_group text CHECK \(audience_group IS NULL OR audience_group IN \('maschile','femminile','misto'\)\)/);
});

test('lesson mutation requires same-origin request and public data omits consent timestamp', async () => {
  const source = await read('src/lib/lessonsServer.ts');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const offers = [{ id: '10000000-0000-4000-8000-000000000001', teacher_id: '20000000-0000-4000-8000-000000000002', starts_at: '2099-12-01T10:00:00Z', is_published: true }];
  const teachers = [{ id: offers[0].teacher_id, renderer_key: 'erika', full_name: 'Erika Castello', qualification: 'Istruttrice', grammatical_gender: 'femminile', whatsapp: '+393331234567', whatsapp_public_consent_at: '2026-12-01T00:00:00Z', is_active: true, revision: 2 }];
  const query = rows => ({ select() { return this; }, gt() { return this; }, eq() { return this; }, order() { return this; }, limit: async () => ({ data: rows, error: null }), then: resolve => resolve({ data: rows, error: null }) });
  const box = { exports: {}, URL, Response, Request, Date, Buffer, RegExp, Number, Object, String, Promise,
    require: name => name === 'server-only' ? {} : name === './supabaseAdmin' ? { supabaseAdmin: () => ({ from: table => query(table === 'movi_lesson_offers' ? offers : teachers), storage: { from: () => ({ getPublicUrl: path => ({ data: { publicUrl: `https://storage.invalid/${path}` } }) }) } }) }
      : name === './lessons' ? { lessonKinds: [], lessonPresentation: {}, lessonEffectiveDescription: offer => offer.description, validWhatsapp: value => /^\+[1-9]\d{7,14}$/.test(value) }
      : name === './playerProfile' ? { playerProfileClubs: [], playerProfileLevels: [] } : require(name) };
  vm.runInNewContext(code, box);
  const m = box.exports;
  assert.equal(m.lessonMutationAllowed(new Request('https://movi.invalid/api/admin/lessons', { method: 'POST' })), false);
  assert.equal(m.lessonMutationAllowed(new Request('https://movi.invalid/api/admin/lessons', { method: 'POST', headers: { origin: 'https://evil.invalid' } })), false);
  assert.equal(m.lessonMutationAllowed(new Request('https://movi.invalid/api/admin/lessons', { method: 'POST', headers: { origin: 'https://movi.invalid' } })), true);
  const proxied = { origin: 'http://127.0.0.1:3101', host: '127.0.0.1:3101', 'x-forwarded-proto': 'http' };
  assert.equal(m.lessonMutationAllowed(new Request('http://localhost:3101/api/admin/lessons', { method: 'POST', headers: proxied })), true);
  assert.equal(m.lessonMutationAllowed(new Request('http://localhost:3101/api/admin/lessons', { method: 'POST', headers: { ...proxied, origin: 'http://localhost:3101' } })), false);
  assert.equal(m.lessonMutationAllowed(new Request('http://localhost:3101/api/admin/lessons', { method: 'POST', headers: { ...proxied, origin: 'http://evil.invalid' } })), false);
  assert.equal(m.lessonMutationAllowed(new Request('http://localhost:3101/api/admin/lessons', { method: 'POST', headers: { ...proxied, 'sec-fetch-site': 'cross-site' } })), false);
  const offerRoute = await read('src/app/api/admin/lessons/[id]/route.ts');
  assert.doesNotMatch(offerRoute, /fotografia del maestro prima di pubblicare/);
  const publicOffer = (await m.listLessonOffers(true))[0];
  assert.equal(publicOffer.teacher.whatsapp_public_consent_at, null);
  assert.equal(publicOffer.teacher.has_whatsapp_consent, true);
  assert.equal('photo_path' in publicOffer.teacher, false);
  assert.equal('photo_url' in publicOffer.teacher, false);
  assert.equal(publicOffer.teacher.whatsapp, '+393331234567');
});

test('Staff Daily Slots returns only availability and never exposes administrative settings', async () => {
  const source = await read('src/app/api/staff/daily-slots/route.ts');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  let calls = 0;
  let allowed = false;
  const box = { exports: {}, Response, require: name => name.includes('operatorAuthorization') ? {
    guardOperatorPermission: async key => { assert.equal(key, 'daily_slots.view'); return allowed ? null : new Response(null, { status: 403 }); },
  } : name.includes('admin-bridge') ? {
    dailySlotsBridge: async kind => { calls++; assert.equal(kind, 'admin'); return Response.json({ settings: { secret: true }, recent: [{ id: 'hidden' }], courts: [{ id: 'hidden' }], today: { total: 2, at: null, venues: [{ name: 'Saluzzo', slots: ['19:00'] }], posterValid: true, posterUrl: 'https://private.invalid' } }); },
  } : require(name) };
  vm.runInNewContext(code, box);
  assert.equal((await box.exports.GET()).status, 403);
  assert.equal(calls, 0);
  allowed = true;
  const response = await box.exports.GET();
  assert.equal(response.status, 200);
  const value = await response.json();
  assert.deepEqual(Object.keys(value), ['today']);
  assert.equal(value.today.posterUrl, '/api/staff/daily-slots/poster');
  assert.equal(JSON.stringify(value).includes('secret'), false);
  assert.equal(JSON.stringify(value).includes('hidden'), false);
  assert.equal(JSON.stringify(value).includes('private.invalid'), false);
});

test('13 Staff permissions, protected routes, physical cleanup and independent Home card', async () => {
  const [permissions, migration, home, lessonRoute, teacherRoute, posterRoute, staffPoster, cron] = await Promise.all([
    read('src/lib/operatorPermissions.ts'), read('supabase/migrations/20261201162937_lessons_available_staff_permissions.sql'),
    read('src/app/page.tsx'), read('src/app/api/admin/lessons/route.ts'),
    read('src/app/api/admin/lessons/teachers/[id]/route.ts'), read('src/app/api/admin/lessons/[id]/poster/route.ts'),
    read('src/app/api/staff/daily-slots/poster/route.ts'), read('src/app/api/cron/movi-lessons-cleanup/route.ts'),
  ]);
  assert.equal((permissions.match(/key: "[a-z_]+\.(?:manage|view)"/g) ?? []).length, 13);
  assert.match(permissions, /daily_slots\.view/); assert.match(permissions, /lessons\.manage/);
  assert.match(migration, /ENABLE ROW LEVEL SECURITY/g);
  assert.match(migration, /CREATE FUNCTION public\.movi_lesson_cleanup_expired/);
  assert.match(migration, /DELETE FROM public\.movi_lesson_offers/);
  assert.match(migration, /'daily_slots\.view','lessons\.manage'/);
  assert.ok(home.indexOf('<DailySlotsCard') < home.indexOf('<LessonHomeCard'));
  assert.ok(home.indexOf('<LessonHomeCard') < home.indexOf('Tornei in evidenza'));
  assert.match(lessonRoute, /lessonOperatorRequest/);
  assert.match(teacherRoute, /guardAdmin/);
  assert.match(posterRoute, /guardOperatorPermission\('lessons\.manage'\)/);
  assert.match(staffPoster, /guardOperatorPermission\('daily_slots\.view'\)/);
  assert.match(cron, /MOVI_LESSONS_CLEANUP_ENABLED/);
});
