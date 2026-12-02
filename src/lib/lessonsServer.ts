import 'server-only';
import { supabaseAdmin } from './supabaseAdmin';
import { lessonEffectiveDescription, lessonGroups, lessonKinds, lessonPresentation, validWhatsapp, type LessonGroup, type LessonKind, type LessonLevel, type LessonOffer, type LessonTeacher, type LessonVenue } from './lessons';
import { playerProfileClubs, playerProfileLevels } from './playerProfile';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const isLessonId = (value: string) => uuid.test(value);
export const lessonJson = (value: unknown, status = 200) => Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } });

export function lessonTeacherInput(body: Record<string, unknown>, old?: { whatsapp: string | null; whatsapp_public_consent_at: string | null }) {
  const full_name = String(body.full_name ?? '').trim().replace(/\s+/gu, ' ');
  const qualification = String(body.qualification ?? '').trim().replace(/\s+/gu, ' ');
  const whatsapp = String(body.whatsapp ?? '').trim() || null;
  const grammatical_gender = body.grammatical_gender;
  if (full_name.length < 3 || full_name.length > 100 || full_name.split(' ').length < 2 ||
      qualification.length < 3 || qualification.length > 120 ||
      (grammatical_gender !== 'maschile' && grammatical_gender !== 'femminile') ||
      (whatsapp && !validWhatsapp(whatsapp)) ||
      typeof body.is_active !== 'boolean' || typeof body.contact_authorized !== 'boolean') {
    throw new Error('Dati maestro non validi');
  }
  const whatsapp_public_consent_at = body.contact_authorized && whatsapp
    ? (whatsapp === old?.whatsapp && old.whatsapp_public_consent_at ? old.whatsapp_public_consent_at : new Date().toISOString())
    : null;
  return { full_name, qualification, grammatical_gender, whatsapp, whatsapp_public_consent_at, is_active: body.is_active };
}

export async function futurePublishedLessonOffers(teacherId: string) {
  const { data, error } = await supabaseAdmin().from('movi_lesson_offers')
    .select('id,starts_at').eq('teacher_id', teacherId).eq('is_published', true)
    .gt('starts_at', new Date().toISOString()).order('starts_at').limit(100);
  if (error) throw new Error('Verifica proposte non riuscita');
  return data ?? [];
}

export async function readLessonBody(req: Request): Promise<Record<string, unknown>> {
  if (req.headers.get('content-type')?.split(';')[0] !== 'application/json') throw new Error('JSON richiesto');
  const reader = req.body?.getReader();
  if (!reader) throw new Error('Corpo richiesto');
  let length = 0;
  const chunks: Uint8Array[] = [];
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > 8192) throw new Error('Richiesta troppo grande');
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Dati non validi');
  return parsed as Record<string, unknown>;
}

export function lessonMutationAllowed(req: Request) {
  const origin = req.headers.get('origin');
  if (!origin || req.headers.get('sec-fetch-site') === 'cross-site') return false;
  const url = new URL(req.url);
  const host = req.headers.get('host');
  const forwardedProto = req.headers.get('x-forwarded-proto');
  const protocol = forwardedProto === 'http' || forwardedProto === 'https' ? forwardedProto : url.protocol.slice(0, -1);
  return origin === (host === null ? url.origin : `${protocol}://${host}`);
}

export async function listLessonTeachers(): Promise<LessonTeacher[]> {
  const { data, error } = await supabaseAdmin().from('movi_lesson_teachers')
    .select('id,renderer_key,full_name,qualification,grammatical_gender,whatsapp,whatsapp_public_consent_at,is_active,revision,poster_photo_path')
    .order('full_name');
  if (error) throw new Error('Maestri non disponibili');
  return (data ?? []).map(({ poster_photo_path, ...teacher }) => ({
    ...teacher, has_custom_photo: Boolean(poster_photo_path),
  })) as LessonTeacher[];
}

export async function listLessonOffers(publicOnly = false, limit = 100): Promise<LessonOffer[]> {
  const sb = supabaseAdmin();
  let query = sb.from('movi_lesson_offers')
    .select('id,kind,teacher_id,venue,starts_at,duration_minutes,seats_available,level,audience_group,theme,description,is_published,revision')
    .gt('starts_at', new Date().toISOString());
  if (publicOnly) query = query.eq('is_published', true);
  const { data, error } = await query.order('starts_at').order('id').limit(limit);
  if (error) throw new Error('Disponibilità non disponibili');
  const offers = (data ?? []) as LessonOffer[];
  if (!offers.length) return [];
  const teachers = new Map((await listLessonTeachers()).map(t => [t.id, t]));
  return offers.flatMap(offer => {
    const teacher = teachers.get(offer.teacher_id);
    if (!teacher) return [];
    if (publicOnly && (!teacher.is_active || !teacher.whatsapp_public_consent_at || !validWhatsapp(teacher.whatsapp))) return [];
    const description = lessonEffectiveDescription({ ...offer, teacher });
    return [{ ...offer, description, teacher: publicOnly ? {
      id: teacher.id, renderer_key: teacher.renderer_key, full_name: teacher.full_name,
      qualification: teacher.qualification, grammatical_gender: teacher.grammatical_gender,
      whatsapp: teacher.whatsapp, whatsapp_public_consent_at: null,
      has_whatsapp_consent: true, has_custom_photo: false, is_active: true, revision: 0,
    } : teacher }];
  });
}

export async function getLessonOffer(id: string): Promise<LessonOffer | null> {
  if (!isLessonId(id)) return null;
  const { data, error } = await supabaseAdmin().from('movi_lesson_offers')
    .select('id,kind,teacher_id,venue,starts_at,duration_minutes,seats_available,level,audience_group,theme,description,is_published,revision')
    .eq('id', id).gt('starts_at', new Date().toISOString()).maybeSingle();
  if (error) throw new Error('Disponibilità non disponibile');
  if (!data) return null;
  const teacher = (await listLessonTeachers()).find(t => t.id === data.teacher_id);
  return teacher ? { ...(data as LessonOffer), teacher, description: lessonEffectiveDescription({ ...(data as LessonOffer), teacher }) } : null;
}

export async function parseLessonOffer(raw: Record<string, unknown>): Promise<Omit<LessonOffer, 'id' | 'revision' | 'teacher'>> {
  const kind = raw.kind;
  const teacherId = raw.teacher_id;
  const venue = raw.venue;
  const duration = raw.duration_minutes;
  const seats = raw.seats_available === '' || raw.seats_available === undefined || raw.seats_available === null ? null : raw.seats_available;
  const level = raw.level === '' || raw.level === undefined ? null : raw.level;
  const audienceGroup = raw.audience_group === '' || raw.audience_group === undefined ? null : raw.audience_group;
  const theme = String(raw.theme ?? '').trim();
  if (!lessonKinds.includes(kind as LessonKind) || typeof teacherId !== 'string' || !isLessonId(teacherId) || !playerProfileClubs.includes(venue as LessonVenue)) throw new Error('Tipologia, maestro o sede non validi');
  if (!Number.isInteger(duration) || (duration as number) < 15 || (duration as number) > 480) throw new Error('Durata non valida');
  if ((kind !== 'disponibile' && seats === null) || (seats !== null && (!Number.isInteger(seats) || (seats as number) < 0 || (seats as number) > (kind === 'guidata' ? 3 : 99)))) throw new Error('Posti non validi');
  if (level !== null && !playerProfileLevels.includes(level as LessonLevel)) throw new Error('Livello non valido');
  if (audienceGroup !== null && !lessonGroups.includes(audienceGroup as LessonGroup)) throw new Error('Gruppo non valido');
  if (kind === 'tema' && (!theme || theme.length > 180)) throw new Error('Tema richiesto');
  const description = String(raw.description ?? '').trim() || (kind === 'tema' ? theme : lessonPresentation[kind as LessonKind].description);
  if (!description || description.length > 180 || /[\u0000-\u001f\u007f]/u.test(description)) throw new Error('Descrizione non valida');
  if (typeof raw.date !== 'string' || typeof raw.time !== 'string') throw new Error('Data e ora richieste');
  const { resolveStart } = await import('./lessonPosterV13/src/renderer.mjs');
  const startsAt = new Date(resolveStart(raw.date, raw.time, raw.offset === '' ? undefined : raw.offset)).toISOString();
  if (Date.parse(startsAt) <= Date.now()) throw new Error('La lezione è già iniziata');
  return {
    kind: kind as LessonKind, teacher_id: teacherId, venue: venue as LessonVenue,
    starts_at: startsAt, duration_minutes: duration as number,
    seats_available: seats as number | null, level: level as LessonLevel | null, audience_group: audienceGroup as LessonGroup | null,
    theme: kind === 'tema' ? theme : null, description,
    is_published: raw.is_published === true,
  };
}
