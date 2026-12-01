import { listLessonOffers, lessonJson } from '@/lib/lessonsServer';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const offers = await listLessonOffers(true, 100);
    return lessonJson({ data: offers.map(offer => ({
      id: offer.id, kind: offer.kind, venue: offer.venue, starts_at: offer.starts_at,
      duration_minutes: offer.duration_minutes, seats_available: offer.seats_available,
      level: offer.level, audience_group: offer.audience_group, description: offer.description,
      teacher: {
        full_name: offer.teacher?.full_name, qualification: offer.teacher?.qualification,
        whatsapp: offer.teacher?.whatsapp,
        has_whatsapp_consent: offer.teacher?.has_whatsapp_consent === true,
      },
    })), count: offers.length });
  } catch {
    return lessonJson({ data: [], count: 0 }, 503);
  }
}
