import { guardAdmin } from '@/lib/adminGuard';
import { lessonJson, listLessonTeachers } from '@/lib/lessonsServer';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export async function GET(req: Request) {
  const denied = await guardAdmin(req);
  if (denied) return denied;
  try { return lessonJson({ data: await listLessonTeachers() }); }
  catch { return lessonJson({ error: 'Maestri non disponibili' }, 503); }
}
