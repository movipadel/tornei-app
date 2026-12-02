import { getCurrentOperator, guardOperatorPermission } from '@/lib/operatorAuthorization';
import { getLessonOffer, lessonJson } from '@/lib/lessonsServer';
import { lessonTeacherPhotoSource } from '@/lib/lessonTeacherPhotoServer';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
type Context = { params: Promise<{ id: string }> };

const calls = new Map<string, { count: number; until: number }>();
let active = 0;
function admitted(key: string) {
  const now = Date.now();
  const entry = calls.get(key);
  if (entry && entry.until > now && entry.count >= 4) return false;
  calls.set(key, { count: entry && entry.until > now ? entry.count + 1 : 1, until: now + 60_000 });
  if (calls.size > 500) for (const [id, value] of calls) if (value.until <= now) calls.delete(id);
  return true;
}

export async function GET(req: Request, context: Context) {
  const denied = await guardOperatorPermission('lessons.manage');
  if (denied) return denied;
  const operator = await getCurrentOperator();
  if (!operator) return lessonJson({ error: 'Accesso richiesto' }, 401);
  const { id } = await context.params;
  const expected = Number(new URL(req.url).searchParams.get('revision'));
  const offer = await getLessonOffer(id);
  if (!offer || !Number.isInteger(expected) || expected !== offer.revision || !offer.teacher || !offer.teacher.is_active) return lessonJson({ error: 'Proposta non più disponibile' }, 409);
  if (active >= 2 || !admitted(`${operator.sid}:${id}`)) return lessonJson({ error: 'Attendi prima di rigenerare la locandina' }, 429);
  active += 1;
  try {
    const start = new Date(offer.starts_at);
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZoneName: 'shortOffset',
    }).formatToParts(start).map(part => [part.type, part.value]));
    const offsetHours = Number((parts.timeZoneName ?? '').match(/GMT\+([12])/)?.[1]);
    const offset = offsetHours === 2 ? '+02:00' : '+01:00';
    const { renderPoster } = await import('@/lib/lessonPosterV13/src/renderer.mjs');
    const photoBytes = await lessonTeacherPhotoSource(offer.teacher.id);
    const { jpeg } = await renderPoster({
      tipologia: offer.kind, maestro: offer.teacher.renderer_key,
      teacherFullName: offer.teacher.full_name, teacherQualification: offer.teacher.qualification,
      sede: offer.venue, data: `${parts.year}-${parts.month}-${parts.day}`,
      inizio: `${parts.hour}:${parts.minute}`, offset,
      durata: offer.duration_minutes, posti: offer.seats_available ?? undefined,
      livello: offer.level, gruppo: offer.audience_group, tema: offer.theme ?? undefined,
      descrizione: offer.description,
    }, { photoBytes });
    // A concurrent edit or deletion invalidates the just-rendered bytes.
    const current = await getLessonOffer(id);
    if (!current || current.revision !== expected || current.teacher?.revision !== offer.teacher.revision || !current.teacher?.is_active) return lessonJson({ error: 'Locandina non più valida' }, 409);
    return new Response(new Uint8Array(jpeg), { headers: {
      'Content-Type': 'image/jpeg', 'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff', 'Content-Disposition': 'inline; filename="MOVI-lezione.jpg"',
    } });
  } catch { return lessonJson({ error: 'Locandina non generabile con i dati attuali' }, 422); }
  finally { active -= 1; }
}
