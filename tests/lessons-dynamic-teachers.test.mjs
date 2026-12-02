import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import sharp from 'sharp';
import ts from 'typescript';
import { renderPoster } from '../src/lib/lessonPosterV13/src/renderer.mjs';

const require = createRequire(import.meta.url);
const source = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

async function processor() {
  const code = ts.transpileModule(await source('src/lib/lessonTeacherPhotoImage.ts'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  const box = { exports: {}, Buffer, Uint8Array, Error, Number, Object,
    require: name => name === './padelleria' ? {
      imageExtension: (bytes, mime) => {
        if (bytes.length > 5 * 1024 * 1024) throw Error('Immagine: massimo 5 MiB');
        if (mime === 'image/png' && Buffer.from(bytes.subarray(0, 8)).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return 'png';
        if (mime === 'image/webp' && Buffer.from(bytes.subarray(0, 4)).toString() === 'RIFF' && Buffer.from(bytes.subarray(8, 12)).toString() === 'WEBP') return 'webp';
        throw Error('Formato non valido');
      },
    } : name === './padelleriaImageVariants' ? { MAX_IMAGE_BYTES: 5 * 1024 * 1024, MAX_IMAGE_PIXELS: 20_000_000 } : require(name),
  };
  vm.runInNewContext(code, box);
  return box.exports.processLessonTeacherPhoto;
}

async function transparentPortrait() {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="750" height="1500">
    <ellipse cx="535" cy="520" rx="115" ry="155" fill="#d5a890"/>
    <path d="M300 1500 Q305 770 535 760 Q740 800 740 1500Z" fill="#17385d"/>
  </svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

test('teacher photo validates real format, alpha, pixels and makes one private-ready WebP', async () => {
  const process = await processor();
  const sourceBytes = await transparentPortrait();
  const result = await process(sourceBytes, 'image/png');
  const meta = await sharp(result.bytes).metadata();
  assert.equal(meta.format, 'webp');
  assert.equal(meta.height, 1425);
  assert.equal(meta.hasAlpha, true);
  assert.equal(result.sha256, createHash('sha256').update(result.bytes).digest('hex'));
  assert.ok(result.bytes.length < 5 * 1024 * 1024);
  await assert.rejects(process(sourceBytes, 'image/webp'), /Formato non valido/);
  await assert.rejects(process(Buffer.from('not-an-image'), 'image/png'), /Formato non valido/);
  const opaque = await sharp({ create: { width: 750, height: 1500, channels: 3, background: '#204060' } }).png().toBuffer();
  await assert.rejects(process(opaque, 'image/png'), /Formato o dimensioni/);
  const short = await sharp(sourceBytes).resize({ height: 900 }).png().toBuffer();
  await assert.rejects(process(short, 'image/png'), /almeno 1425/);
});

test('dynamic private portrait renders all four V1.3 lesson titles without a saved offer', async () => {
  const process = await processor();
  const photoBytes = (await process(await transparentPortrait(), 'image/png')).bytes;
  for (const [tipologia, title] of [
    ['disponibile', 'ALLENATI'], ['gruppo', 'UNISCITI'], ['tema', 'FOCUS'], ['guidata', 'PARTITA'],
  ]) {
    const { jpeg, plan } = await renderPoster({
      tipologia, maestro: null, teacherFullName: 'Mario Prova', teacherQualification: 'Preparatore atletico',
      sede: 'SALUZZO', data: '2099-12-05', inizio: '19:00', durata: 90,
      posti: tipologia === 'disponibile' ? undefined : 2,
      tema: tipologia === 'tema' ? 'Bandeja' : undefined,
    }, { photoBytes });
    assert.equal(plan.type.title[0], title);
    assert.deepEqual([(await sharp(jpeg).metadata()).width, (await sharp(jpeg).metadata()).height], [1080, 1920]);
  }
  await assert.rejects(renderPoster({ tipologia: 'tema', maestro: null }), /fotografia del maestro/);
});

test('custom photo overrides a legacy teacher but bundled photo remains the default', async () => {
  const process = await processor();
  const photoBytes = (await process(await transparentPortrait(), 'image/png')).bytes;
  const input = { tipologia: 'disponibile', maestro: 'claudio', sede: 'SALUZZO', data: '2099-12-05', inizio: '19:00', durata: 90 };
  const original = await renderPoster(input);
  const custom = await renderPoster(input, { photoBytes });
  assert.equal(original.plan.teacher.file, 'CLAUDIO_FABBRI.png');
  assert.equal(custom.plan.teacher.file, 'CLAUDIO_FABBRI.png');
  assert.notEqual(createHash('sha256').update(original.jpeg).digest('hex'), createHash('sha256').update(custom.jpeg).digest('hex'));
});

test('teacher photo stays in private server routes, absent from public lesson payload', async () => {
  const publicRoute = await source('src/app/api/lessons/route.ts');
  const previewRoute = await source('src/app/api/admin/lessons/teachers/[id]/photo/route.ts');
  const demoRoute = await source('src/app/api/admin/lessons/teachers/[id]/demo-poster/route.ts');
  assert.doesNotMatch(publicRoute, /poster_photo_path|photo_url|storage\.from/);
  assert.match(previewRoute, /guardAdmin\(req\)/);
  assert.match(previewRoute, /'Cache-Control': 'private, no-store'/);
  assert.match(demoRoute, /guardAdmin\(req\)/);
  assert.match(demoRoute, /'Cache-Control': 'private, no-store'/);
  assert.doesNotMatch(demoRoute, /from\('movi_lesson_offers'\)\.insert/);
});

test('concurrent photo retry never deletes a path another request attached', async () => {
  const code = ts.transpileModule(await source('src/app/api/admin/lessons/teachers/[id]/photo/route.ts'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  const teacherId = randomUUID();
  const requestId = randomUUID();
  const path = `teachers/${teacherId}/${requestId}.webp`;
  const sha256 = createHash('sha256').update('synthetic').digest('hex');
  const run = async (attached, denied = false) => {
    let queries = 0;
    let removed = 0;
    const sb = {
      from: () => ({
        select() { return this; }, eq() { return this; },
        update() { return { eq() { return this; }, select() { return this; }, async maybeSingle() { return { data: null, error: null }; } }; },
        async maybeSingle() {
          return queries++ === 0
            ? { data: { id: teacherId, poster_photo_path: null, poster_photo_sha256: null, revision: 1 }, error: null }
            : { data: { poster_photo_path: attached ? path : 'teachers/elsewhere/elsewhere.webp', poster_photo_sha256: sha256, revision: 2 }, error: null };
        },
      }),
      storage: { from: () => ({ async upload() { return { error: null }; }, async remove() { removed++; return { error: null }; } }) },
    };
    const mocks = {
      '@/lib/adminGuard': { guardAdmin: async () => denied ? Response.json({ error: 'Forbidden' }, { status: 403 }) : null },
      '@/lib/lessonsServer': { isLessonId: () => true, lessonJson: (value, status = 200) => Response.json(value, { status }), lessonMutationAllowed: () => true },
      '@/lib/lessonTeacherPhotoImage': { LESSON_TEACHER_PHOTO_BUCKET: 'movi-lesson-teacher-photos', processLessonTeacherPhoto: async () => ({ bytes: Buffer.from('synthetic'), sha256, width: 712, height: 1425 }) },
      '@/lib/lessonTeacherPhotoServer': { lessonTeacherPhotoSource: async () => null },
      '@/lib/supabaseAdmin': { supabaseAdmin: () => sb },
    };
    const box = { exports: {}, require: name => mocks[name] ?? require(name), Buffer, Request, Response, File, Uint8Array, Number, String, Error, URL, Date };
    vm.runInNewContext(code, box);
    const form = new FormData();
    form.set('photo', new File([Buffer.from('synthetic')], 'portrait.png', { type: 'image/png' }));
    form.set('revision', '1'); form.set('request_id', requestId);
    const response = await box.exports.PUT(new Request('http://127.0.0.1/api/admin/lessons/teachers/photo', { method: 'PUT', body: form }), { params: Promise.resolve({ id: teacherId }) });
    return { status: response.status, body: await response.json(), removed };
  };
  const same = await run(true);
  assert.equal(same.status, 200);
  assert.equal(same.body.data.revision, 2);
  assert.equal(same.removed, 0);
  const other = await run(false);
  assert.equal(other.status, 409);
  assert.equal(other.body.cleanup_pending, true);
  assert.equal(other.removed, 0);
  const staff = await run(false, true);
  assert.equal(staff.status, 403);
  assert.equal(staff.removed, 0);
});
