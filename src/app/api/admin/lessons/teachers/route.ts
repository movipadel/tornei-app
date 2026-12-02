import { guardAdmin } from '@/lib/adminGuard';
import { isLessonId, lessonJson, lessonMutationAllowed, lessonTeacherInput, listLessonTeachers, readLessonBody } from '@/lib/lessonsServer';
import { supabaseAdmin } from '@/lib/supabaseAdmin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export async function GET(req: Request) {
  const denied = await guardAdmin(req);
  if (denied) return denied;
  try { return lessonJson({ data: await listLessonTeachers() }); }
  catch { return lessonJson({ error: 'Maestri non disponibili' }, 503); }
}

export async function POST(req: Request) {
  const denied = await guardAdmin(req);
  if (denied) return denied;
  if (!lessonMutationAllowed(req)) return lessonJson({ error: 'Origine non consentita' }, 403);
  try {
    const body = await readLessonBody(req);
    if (typeof body.id !== 'string' || !isLessonId(body.id) || body.is_active !== false) {
      return lessonJson({ error: 'Il nuovo maestro deve iniziare inattivo' }, 400);
    }
    const payload = lessonTeacherInput(body);
    const { data, error } = await supabaseAdmin().from('movi_lesson_teachers')
      .insert({ id: body.id, renderer_key: null, ...payload }).select('id,revision').single();
    if (error) return lessonJson({ error: error.code === '23505' ? 'Maestro già creato: aggiorna la pagina' : 'Creazione maestro non riuscita' }, error.code === '23505' ? 409 : 400);
    return lessonJson({ data }, 201);
  } catch { return lessonJson({ error: 'Dati maestro non validi' }, 400); }
}
