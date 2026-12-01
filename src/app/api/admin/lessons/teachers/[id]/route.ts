import { guardAdmin } from '@/lib/adminGuard';
import { isLessonId, lessonJson, lessonMutationAllowed, readLessonBody } from '@/lib/lessonsServer';
import { validWhatsapp } from '@/lib/lessons';
import { supabaseAdmin } from '@/lib/supabaseAdmin';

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
      .select('id,whatsapp,whatsapp_public_consent_at,revision').eq('id', id).maybeSingle();
    if (readError || !old) return lessonJson({ error: 'Maestro non disponibile' }, 404);
    const fullName = String(body.full_name ?? '').trim().replace(/\s+/gu, ' ');
    const qualification = String(body.qualification ?? '').trim().replace(/\s+/gu, ' ');
    const phone = String(body.whatsapp ?? '').trim() || null;
    const gender = body.grammatical_gender;
    const revision = body.revision;
    if (!Number.isInteger(revision) || (revision as number) < 1 || fullName.length < 3 || fullName.length > 100 || fullName.split(' ').length < 2 || qualification.length < 3 || qualification.length > 120 || (gender !== 'maschile' && gender !== 'femminile') || (phone && !validWhatsapp(phone)) || typeof body.is_active !== 'boolean' || typeof body.contact_authorized !== 'boolean') return lessonJson({ error: 'Dati maestro non validi' }, 400);
    const consent = body.contact_authorized && phone ? (phone === old.whatsapp && old.whatsapp_public_consent_at ? old.whatsapp_public_consent_at : new Date().toISOString()) : null;
    const { data, error } = await supabaseAdmin().from('movi_lesson_teachers').update({
      full_name: fullName, qualification, grammatical_gender: gender, whatsapp: phone, whatsapp_public_consent_at: consent,
      is_active: body.is_active, revision: (revision as number) + 1, updated_at: new Date().toISOString(),
    }).eq('id', id).eq('revision', revision as number).select('id,revision').maybeSingle();
    if (error) return lessonJson({ error: 'Salvataggio maestro non riuscito' }, 400);
    return data ? lessonJson({ data }) : lessonJson({ error: 'Maestro modificato da un altro operatore' }, 409);
  } catch { return lessonJson({ error: 'Dati maestro non validi' }, 400); }
}
