import { randomUUID } from 'node:crypto';
import { lessonOperatorRequest } from '@/lib/lessonsApi';
import { lessonJson, listLessonOffers, listLessonTeachers, parseLessonOffer, readLessonBody, isLessonId } from '@/lib/lessonsServer';
import { supabaseAdmin } from '@/lib/supabaseAdmin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  return lessonOperatorRequest(req, async () => lessonJson({ data: await listLessonOffers(), teachers: await listLessonTeachers() }));
}

export async function POST(req: Request) {
  return lessonOperatorRequest(req, async () => {
    const body = await readLessonBody(req);
    const id = body.id === undefined ? randomUUID() : body.id;
    if (typeof id !== 'string' || !isLessonId(id)) return lessonJson({ error: 'ID non valido' }, 400);
    const payload = await parseLessonOffer(body);
    if (payload.seats_available === 0) return lessonJson({ error: 'La proposta non ha posti disponibili' }, 400);
    const { data, error } = await supabaseAdmin().from('movi_lesson_offers')
      .insert({ id, ...payload }).select('id,revision').single();
    if (error) return lessonJson({ error: error.code === '23505' ? 'Proposta già inserita' : 'Inserimento non riuscito' }, error.code === '23505' ? 409 : 400);
    return lessonJson({ data }, 201);
  });
}
