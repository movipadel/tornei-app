import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { guardAdmin } from '@/lib/adminGuard';
import { isLessonId, lessonJson, lessonMutationAllowed } from '@/lib/lessonsServer';
import { LESSON_TEACHER_PHOTO_BUCKET, processLessonTeacherPhoto } from '@/lib/lessonTeacherPhotoImage';
import { lessonTeacherPhotoSource } from '@/lib/lessonTeacherPhotoServer';
import { supabaseAdmin } from '@/lib/supabaseAdmin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
type Context = { params: Promise<{ id: string }> };
const legacyFiles: Record<string, string> = {
  claudio: 'CLAUDIO_FABBRI.png', erika: 'ERIKA_CASTELLO.png', lorenzo: 'LORENZO_FRAIRE.png',
};

async function boundedPhotoForm(req: Request) {
  if (!req.headers.get('content-type')?.startsWith('multipart/form-data;')) throw new Error('Form fotografico richiesto');
  const reader = req.body?.getReader();
  if (!reader) throw new Error('File richiesto');
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > 5 * 1024 * 1024 + 32768) throw new Error('File troppo grande');
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const parsed = new Request(req.url, { method: 'POST', headers: { 'content-type': req.headers.get('content-type') ?? '' }, body: Buffer.concat(chunks) });
  return parsed.formData();
}

export async function GET(req: Request, context: Context) {
  const denied = await guardAdmin(req);
  if (denied) return denied;
  const { id } = await context.params;
  if (!isLessonId(id)) return lessonJson({ error: 'ID non valido' }, 400);
  try {
    const sb = supabaseAdmin();
    const { data: teacher, error } = await sb.from('movi_lesson_teachers')
      .select('renderer_key,poster_photo_path').eq('id', id).maybeSingle();
    if (error || !teacher) return lessonJson({ error: 'Maestro non disponibile' }, 404);
    const custom = Boolean(teacher.poster_photo_path);
    const bytes = custom ? await lessonTeacherPhotoSource(id) : teacher.renderer_key && legacyFiles[teacher.renderer_key]
      ? await readFile(join(process.cwd(), 'src/lib/lessonPosterV13/ASSET_PRONTI', legacyFiles[teacher.renderer_key])) : null;
    if (!bytes) return lessonJson({ error: 'Fotografia assente' }, 404);
    return new Response(new Uint8Array(bytes), { headers: {
      'Content-Type': custom ? 'image/webp' : 'image/png',
      'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
    } });
  } catch { return lessonJson({ error: 'Fotografia non disponibile' }, 503); }
}

export async function PUT(req: Request, context: Context) {
  const denied = await guardAdmin(req);
  if (denied) return denied;
  if (!lessonMutationAllowed(req)) return lessonJson({ error: 'Origine non consentita' }, 403);
  const { id } = await context.params;
  if (!isLessonId(id)) return lessonJson({ error: 'ID non valido' }, 400);
  try {
    const form = await boundedPhotoForm(req);
    const file = form.get('photo');
    const revision = Number(form.get('revision'));
    const requestId = String(form.get('request_id') ?? '');
    if (!(file instanceof File) || !Number.isInteger(revision) || revision < 1 || !isLessonId(requestId)) {
      return lessonJson({ error: 'File o revisione non validi' }, 400);
    }
    const processed = await processLessonTeacherPhoto(new Uint8Array(await file.arrayBuffer()), file.type);
    const path = `teachers/${id}/${requestId}.webp`;
    const sb = supabaseAdmin();
    const { data: teacher, error } = await sb.from('movi_lesson_teachers')
      .select('id,poster_photo_path,poster_photo_sha256,revision').eq('id', id).maybeSingle();
    if (error || !teacher) return lessonJson({ error: 'Maestro non disponibile' }, 404);
    if (teacher.poster_photo_path === path) {
      return teacher.poster_photo_sha256 === processed.sha256
        ? lessonJson({ data: { id, revision: teacher.revision, cleanup_pending: false } })
        : lessonJson({ error: 'ID upload già utilizzato' }, 409);
    }
    if (teacher.revision !== revision) return lessonJson({ error: 'Maestro modificato da un altro operatore' }, 409);
    const upload = await sb.storage.from(LESSON_TEACHER_PHOTO_BUCKET).upload(path, processed.bytes, {
      contentType: 'image/webp', upsert: false, cacheControl: '0',
    });
    if (upload.error) {
      // A retry can recover a completed Storage write whose DB update did not run.
      const previous = await sb.storage.from(LESSON_TEACHER_PHOTO_BUCKET).download(path);
      const bytes = previous.data ? Buffer.from(await previous.data.arrayBuffer()) : null;
      if (!bytes || createHash('sha256').update(bytes).digest('hex') !== processed.sha256) {
        return lessonJson({ error: 'ID upload già utilizzato o upload non riuscito' }, 409);
      }
    }
    const updated = await sb.from('movi_lesson_teachers').update({
      poster_photo_path: path, poster_photo_sha256: processed.sha256,
      poster_photo_bytes: processed.bytes.length, poster_photo_width: processed.width,
      poster_photo_height: processed.height, revision: revision + 1, updated_at: new Date().toISOString(),
    }).eq('id', id).eq('revision', revision).select('id,revision').maybeSingle();
    if (updated.error || !updated.data) {
      // Another request with the same request_id may have committed this path.
      // Never delete it on a CAS conflict: a concurrent retry could attach it.
      const { data: current } = await sb.from('movi_lesson_teachers')
        .select('poster_photo_path,poster_photo_sha256,revision').eq('id', id).maybeSingle();
      if (current?.poster_photo_path === path && current.poster_photo_sha256 === processed.sha256) {
        return lessonJson({ data: { id, revision: current.revision, cleanup_pending: false } });
      }
      return lessonJson({ error: 'Maestro modificato da un altro operatore; un file di upload non associato potrebbe richiedere pulizia', cleanup_pending: true }, 409);
    }
    let cleanupPending = false;
    if (teacher.poster_photo_path && teacher.poster_photo_path.startsWith(`teachers/${id}/`)) {
      try {
        const cleanup = await sb.storage.from(LESSON_TEACHER_PHOTO_BUCKET).remove([teacher.poster_photo_path]);
        cleanupPending = Boolean(cleanup.error);
      } catch { cleanupPending = true; }
    }
    return lessonJson({ data: { ...updated.data, cleanup_pending: cleanupPending } });
  } catch (error) {
    return lessonJson({ error: error instanceof Error ? error.message : 'Fotografia non valida' }, 400);
  }
}
