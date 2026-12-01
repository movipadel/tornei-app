import { lessonOperatorRequest } from '@/lib/lessonsApi';
import { getLessonOffer, isLessonId, lessonJson, parseLessonOffer, readLessonBody } from '@/lib/lessonsServer';
import { supabaseAdmin } from '@/lib/supabaseAdmin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
type Context = { params: Promise<{ id: string }> };

export async function GET(req: Request, context: Context) {
  return lessonOperatorRequest(req, async () => {
    const { id } = await context.params;
    const offer = await getLessonOffer(id);
    return offer ? lessonJson({ data: offer }) : lessonJson({ error: 'Proposta non disponibile' }, 404);
  });
}

export async function PUT(req: Request, context: Context) {
  return lessonOperatorRequest(req, async () => {
    const { id } = await context.params;
    if (!isLessonId(id)) return lessonJson({ error: 'ID non valido' }, 400);
    const body = await readLessonBody(req);
    const revision = body.revision;
    if (!Number.isInteger(revision) || (revision as number) < 1) return lessonJson({ error: 'Revisione non valida' }, 400);
    const payload = await parseLessonOffer(body);
    const sb = supabaseAdmin();
    if (payload.seats_available === 0) {
      const { data, error } = await sb.from('movi_lesson_offers').delete().eq('id', id).eq('revision', revision as number).select('id').maybeSingle();
      if (error) return lessonJson({ error: 'Eliminazione non riuscita' }, 500);
      return data ? lessonJson({ deleted: true }) : lessonJson({ error: 'Proposta modificata o eliminata' }, 409);
    }
    const { data, error } = await sb.from('movi_lesson_offers').update({ ...payload, revision: (revision as number) + 1 })
      .eq('id', id).eq('revision', revision as number).gt('starts_at', new Date().toISOString())
      .select('id,revision').maybeSingle();
    if (error) return lessonJson({ error: error.message.includes('LESSON_TEACHER_NOT_PUBLIC') ? 'Completa il contatto autorizzato del maestro prima di pubblicare' : 'Salvataggio non riuscito' }, 400);
    return data ? lessonJson({ data }) : lessonJson({ error: 'Proposta modificata, eliminata o scaduta' }, 409);
  });
}

export async function DELETE(req: Request, context: Context) {
  return lessonOperatorRequest(req, async () => {
    const { id } = await context.params;
    if (!isLessonId(id)) return lessonJson({ error: 'ID non valido' }, 400);
    const revision = Number(new URL(req.url).searchParams.get('revision'));
    if (!Number.isInteger(revision) || revision < 1) return lessonJson({ error: 'Revisione non valida' }, 400);
    const { data, error } = await supabaseAdmin().from('movi_lesson_offers').delete()
      .eq('id', id).eq('revision', revision).select('id').maybeSingle();
    if (error) return lessonJson({ error: 'Eliminazione non riuscita' }, 500);
    return data ? lessonJson({ deleted: true }) : lessonJson({ error: 'Proposta modificata o già eliminata' }, 409);
  });
}
