import 'server-only';
import { createHash } from 'node:crypto';
import { supabaseAdmin } from './supabaseAdmin';
import { LESSON_TEACHER_PHOTO_BUCKET } from './lessonTeacherPhotoImage';

export async function lessonTeacherPhotoSource(teacherId: string): Promise<Buffer | null> {
  const sb = supabaseAdmin();
  const { data: teacher, error } = await sb.from('movi_lesson_teachers')
    .select('poster_photo_path,poster_photo_sha256,renderer_key').eq('id', teacherId).maybeSingle();
  if (error || !teacher) throw new Error('Maestro non disponibile');
  if (!teacher.poster_photo_path) {
    if (!teacher.renderer_key) throw new Error('Fotografia del maestro assente');
    return null;
  }
  if (!teacher.poster_photo_path.startsWith(`teachers/${teacherId}/`)) throw new Error('Percorso fotografico non valido');
  const downloaded = await sb.storage.from(LESSON_TEACHER_PHOTO_BUCKET).download(teacher.poster_photo_path);
  if (downloaded.error || !downloaded.data) throw new Error('Fotografia del maestro non disponibile');
  const bytes = Buffer.from(await downloaded.data.arrayBuffer());
  if (createHash('sha256').update(bytes).digest('hex') !== teacher.poster_photo_sha256) {
    throw new Error('Fotografia del maestro non integra');
  }
  return bytes;
}
