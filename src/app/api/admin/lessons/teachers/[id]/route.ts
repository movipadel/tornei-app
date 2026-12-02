import { guardAdmin } from '@/lib/adminGuard';
import { futurePublishedLessonOffers, isLessonId, lessonJson, lessonMutationAllowed, lessonTeacherInput, readLessonBody } from '@/lib/lessonsServer';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { lessonTeacherPhotoSource } from '@/lib/lessonTeacherPhotoServer';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
type Context = { params: Promise<{ id: string }> };

export async function PUT(req: Request, context: Context) {
  const denied = await guardAdmin(req);
  if (denied) return denied;
  if (!lessonMutationAllowed(req)) return lessonJson({ error: 'Origine non consentita' }, 403);
  try {
    const { id } = await context.params;
    if (!isLessonId(id)) return lessonJson({ error: 'ID non valido' }, 400);
    const body = await readLessonBody(req);
    const { data: old, error: readError } = await supabaseAdmin().from('movi_lesson_teachers')
      .select('id,renderer_key,poster_photo_path,whatsapp,whatsapp_public_consent_at,is_active,revision').eq('id', id).maybeSingle();
    if (readError || !old) return lessonJson({ error: 'Maestro non disponibile' }, 404);
    const revision = body.revision;
    if (!Number.isInteger(revision) || (revision as number) < 1) return lessonJson({ error: 'Revisione non valida' }, 400);
    const payload = lessonTeacherInput(body, old);
    if (payload.is_active && !old.renderer_key && !old.poster_photo_path) return lessonJson({ error: 'Carica una fotografia valida prima di attivare il maestro' }, 400);
    if (payload.is_active && !old.is_active && old.poster_photo_path) {
      try { await lessonTeacherPhotoSource(id); }
      catch { return lessonJson({ error: 'La fotografia privata non è valida: sostituiscila prima di attivare il maestro' }, 409); }
    }
    if ((old.is_active && !payload.is_active) || (old.whatsapp_public_consent_at && !payload.whatsapp_public_consent_at) || (old.whatsapp && !payload.whatsapp)) {
      const blocking = await futurePublishedLessonOffers(id);
      if (blocking.length) return lessonJson({ error: 'Rimuovi dalla pubblicazione o riassegna prima queste proposte future', blocking_offers: blocking }, 409);
    }
    const { data, error } = await supabaseAdmin().from('movi_lesson_teachers').update({
      ...payload, revision: (revision as number) + 1, updated_at: new Date().toISOString(),
    }).eq('id', id).eq('revision', revision as number).select('id,revision').maybeSingle();
    if (error) return lessonJson({ error: error.message?.includes('LESSON_TEACHER_HAS_PUBLISHED_OFFERS') ? 'Proposte future pubblicate: rimuovile o riassegnale prima' : 'Salvataggio maestro non riuscito' }, error.message?.includes('LESSON_TEACHER_HAS_PUBLISHED_OFFERS') ? 409 : 400);
    return data ? lessonJson({ data }) : lessonJson({ error: 'Maestro modificato da un altro operatore' }, 409);
  } catch { return lessonJson({ error: 'Dati maestro non validi' }, 400); }
}
