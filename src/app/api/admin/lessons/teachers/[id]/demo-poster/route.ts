import { guardAdmin } from '@/lib/adminGuard';
import { isLessonId, lessonJson } from '@/lib/lessonsServer';
import { lessonKinds, type LessonKind } from '@/lib/lessons';
import { lessonTeacherPhotoSource } from '@/lib/lessonTeacherPhotoServer';
import { supabaseAdmin } from '@/lib/supabaseAdmin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
type Context = { params: Promise<{ id: string }> };
let active = 0;

export async function GET(req: Request, context: Context) {
  const denied = await guardAdmin(req);
  if (denied) return denied;
  const { id } = await context.params;
  const kind = new URL(req.url).searchParams.get('kind');
  if (!isLessonId(id) || !lessonKinds.includes(kind as LessonKind)) return lessonJson({ error: 'Maestro o tipologia non validi' }, 400);
  if (active >= 2) return lessonJson({ error: 'Attendi la conclusione delle anteprime' }, 429);
  active += 1;
  try {
    const sb = supabaseAdmin();
    const { data: teacher, error } = await sb.from('movi_lesson_teachers')
      .select('id,renderer_key,full_name,qualification,revision').eq('id', id).maybeSingle();
    if (error || !teacher) return lessonJson({ error: 'Maestro non disponibile' }, 404);
    const photoBytes = await lessonTeacherPhotoSource(id);
    const { renderPoster, romeParts } = await import('@/lib/lessonPosterV13/src/renderer.mjs');
    const { date } = romeParts(Date.now() + 7 * 86400000);
    const { jpeg } = await renderPoster({
      tipologia: kind, maestro: teacher.renderer_key,
      teacherFullName: teacher.full_name, teacherQualification: teacher.qualification,
      sede: 'Saluzzo', data: date, inizio: '19:00', durata: 90,
      posti: kind === 'disponibile' ? undefined : 3,
      tema: kind === 'tema' ? 'Bandeja' : undefined,
    }, { photoBytes });
    const { data: current } = await sb.from('movi_lesson_teachers').select('revision').eq('id', id).maybeSingle();
    if (!current || current.revision !== teacher.revision) return lessonJson({ error: 'Maestro modificato durante la generazione' }, 409);
    return new Response(new Uint8Array(jpeg), { headers: {
      'Content-Type': 'image/jpeg', 'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff', 'Content-Disposition': 'inline; filename="MOVI-lezione-demo.jpg"',
    } });
  } catch (error) {
    return lessonJson({ error: error instanceof Error && error.message.includes('Fotografia') ? error.message : 'Locandina dimostrativa non generabile: verifica foto e qualifica' }, 422);
  } finally { active -= 1; }
}
