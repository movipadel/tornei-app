-- Synthetic, rollback-only checks for the verified local MOVI database.
BEGIN;
SET LOCAL statement_timeout = '10s';

DO $test$
DECLARE
  teacher_id uuid := 'b0000000-0000-4000-8000-000000000091';
  offer_id uuid := 'b0000000-0000-4000-8000-000000000092';
  bundled_count integer;
BEGIN
  SELECT count(*) INTO bundled_count FROM public.movi_lesson_teachers
    WHERE renderer_key IN ('claudio','erika','lorenzo');
  IF bundled_count <> 3 THEN RAISE EXCEPTION 'Bundled teacher rows changed'; END IF;
  IF NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id='movi-lesson-teacher-photos'
    AND public=false AND allowed_mime_types=ARRAY['image/webp']) THEN
    RAISE EXCEPTION 'Private teacher photo bucket missing';
  END IF;
  IF has_table_privilege('anon','public.movi_lesson_teachers','SELECT') OR
     has_table_privilege('authenticated','public.movi_lesson_teachers','SELECT') THEN
    RAISE EXCEPTION 'Teacher table exposed';
  END IF;

  INSERT INTO public.movi_lesson_teachers
    (id, renderer_key, full_name, qualification, grammatical_gender, whatsapp, whatsapp_public_consent_at, is_active)
  VALUES (teacher_id, NULL, 'Mario Prova', 'Preparatore atletico', 'maschile',
    '+393331234567', now(), false);

  BEGIN
    UPDATE public.movi_lesson_teachers SET is_active=true WHERE id=teacher_id;
    RAISE EXCEPTION 'Activation without photo was allowed';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  UPDATE public.movi_lesson_teachers SET
    poster_photo_path='teachers/b0000000-0000-4000-8000-000000000091/b0000000-0000-4000-8000-000000000093.webp',
    poster_photo_sha256=repeat('a',64), poster_photo_bytes=1024,
    poster_photo_width=740, poster_photo_height=1425, is_active=true
  WHERE id=teacher_id;

  INSERT INTO public.movi_lesson_offers
    (id, kind, teacher_id, venue, starts_at, duration_minutes, seats_available, theme, description, is_published)
  VALUES (offer_id, 'tema', teacher_id, 'Saluzzo', now()+interval '7 days', 90, 2,
    'Bandeja', 'Proposta sintetica', true);

  BEGIN
    UPDATE public.movi_lesson_teachers SET is_active=false WHERE id=teacher_id;
    RAISE EXCEPTION 'Deactivation with published offer was allowed';
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    IF SQLERRM <> 'LESSON_TEACHER_HAS_PUBLISHED_OFFERS' THEN RAISE; END IF;
  END;
  BEGIN
    UPDATE public.movi_lesson_teachers SET whatsapp_public_consent_at=NULL WHERE id=teacher_id;
    RAISE EXCEPTION 'Consent withdrawal with published offer was allowed';
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    IF SQLERRM <> 'LESSON_TEACHER_HAS_PUBLISHED_OFFERS' THEN RAISE; END IF;
  END;

  UPDATE public.movi_lesson_offers SET is_published=false, revision=2 WHERE id=offer_id;
  UPDATE public.movi_lesson_teachers SET is_active=false, whatsapp_public_consent_at=NULL WHERE id=teacher_id;
  IF (SELECT is_active FROM public.movi_lesson_teachers WHERE id=teacher_id) THEN
    RAISE EXCEPTION 'Deactivation after unpublish failed';
  END IF;
END;
$test$;

ROLLBACK;
