import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { imageExtension } from './padelleria';
import { MAX_IMAGE_BYTES, MAX_IMAGE_PIXELS } from './padelleriaImageVariants';

export const LESSON_TEACHER_PHOTO_BUCKET = 'movi-lesson-teacher-photos';
export type LessonTeacherPhoto = {
  bytes: Buffer; sha256: string; width: number; height: number;
};

export async function processLessonTeacherPhoto(input: Uint8Array, mime: string): Promise<LessonTeacherPhoto> {
  const extension = imageExtension(input, mime);
  if (extension !== 'png' && extension !== 'webp') throw new Error('Usa una fotografia PNG o WebP trasparente');
  if (input.length > MAX_IMAGE_BYTES) throw new Error('Fotografia: massimo 5 MiB');
  let metadata: sharp.Metadata;
  try { metadata = await sharp(input, { limitInputPixels: MAX_IMAGE_PIXELS, failOn: 'error' }).metadata(); }
  catch { throw new Error('Fotografia danneggiata o troppo grande'); }
  if (metadata.format !== extension || !metadata.width || !metadata.height ||
      metadata.width * metadata.height > MAX_IMAGE_PIXELS ||
      Math.max(metadata.width, metadata.height) > 10_000 || (metadata.pages ?? 1) !== 1 || !metadata.hasAlpha) {
    throw new Error('Formato o dimensioni della fotografia non validi');
  }
  const rotated = [5, 6, 7, 8].includes(metadata.orientation ?? 1);
  const width = rotated ? metadata.height : metadata.width;
  const height = rotated ? metadata.width : metadata.height;
  if (height < 1425 || width / height < 0.40 || width / height > 0.65) {
    throw new Error('Serve un ritratto trasparente verticale, alto almeno 1425 px e proporzionato alla locandina');
  }
  try {
    const source = sharp(input, { limitInputPixels: MAX_IMAGE_PIXELS, failOn: 'error' }).rotate();
    const alpha = await source.clone().extractChannel('alpha').stats();
    if (alpha.channels[0].min >= 255) throw new Error('Lo sfondo deve essere realmente trasparente');
    const { data, info } = await source.resize({ height: 1425, withoutEnlargement: true })
      .webp({ lossless: true, effort: 6 }).toBuffer({ resolveWithObject: true });
    if (data.length > MAX_IMAGE_BYTES || info.height !== 1425 || !info.width) throw new Error('Fotografia ottimizzata troppo grande');
    return { bytes: data, sha256: createHash('sha256').update(data).digest('hex'), width: info.width, height: info.height };
  } catch (error) {
    if (error instanceof Error && (error.message.includes('trasparente') || error.message.includes('troppo grande'))) throw error;
    throw new Error('Elaborazione della fotografia non riuscita');
  }
}
