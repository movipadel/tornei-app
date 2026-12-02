-- Run only against the verified MOVI local database. All synthetic rows roll back.
BEGIN;
SET LOCAL statement_timeout = '10s';

DO $test$
DECLARE
  teacher_id uuid;
  offer_id uuid := 'b0000000-0000-4000-8000-000000000002';
  expired_id uuid := 'b0000000-0000-4000-8000-000000000003';
  affected integer;
BEGIN
  IF (SELECT count(*) FROM public.movi_lesson_teachers WHERE renderer_key IN ('claudio','erika','lorenzo')) <> 3 THEN
    RAISE EXCEPTION 'Three approved teachers are required';
  END IF;
  IF (SELECT count(*) FROM public.movi_lesson_teachers WHERE grammatical_gender='femminile') <> 1 THEN
    RAISE EXCEPTION 'Teacher grammar fixture mismatch';
  END IF;
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public.movi_lesson_offers'::regclass) OR
     NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public.movi_lesson_teachers'::regclass) OR
     has_table_privilege('anon','public.movi_lesson_offers','SELECT') OR
     has_table_privilege('authenticated','public.movi_lesson_teachers','SELECT') THEN
    RAISE EXCEPTION 'Lesson tables must remain private';
  END IF;
  SELECT id INTO teacher_id FROM public.movi_lesson_teachers WHERE renderer_key='claudio';
  -- The local preview may already have a publishable Claudio contact.
  -- Isolate the readiness check inside this transaction; ROLLBACK restores the fixture.
  UPDATE public.movi_lesson_offers o SET is_published=false, revision=o.revision+1
    WHERE o.teacher_id=(SELECT id FROM public.movi_lesson_teachers WHERE renderer_key='claudio')
      AND is_published AND starts_at>now();
  UPDATE public.movi_lesson_teachers SET whatsapp_public_consent_at=NULL,whatsapp=NULL WHERE id=teacher_id;
  BEGIN
    INSERT INTO public.movi_lesson_offers
      (id,kind,teacher_id,venue,starts_at,duration_minutes,seats_available,description,is_published)
    VALUES (offer_id,'guidata',teacher_id,'Saluzzo',now()+interval '3 days',90,3,'Synthetic offer',true);
    RAISE EXCEPTION 'Teacher readiness guard did not reject publication';
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    IF SQLERRM <> 'LESSON_TEACHER_NOT_PUBLIC' THEN RAISE; END IF;
  END;
  UPDATE public.movi_lesson_teachers SET
    whatsapp='+393331234567', whatsapp_public_consent_at=now()
  WHERE id=teacher_id;
  INSERT INTO public.movi_lesson_offers
    (id,kind,teacher_id,venue,starts_at,duration_minutes,seats_available,description,is_published)
  VALUES (offer_id,'guidata',teacher_id,'Saluzzo',now()+interval '3 days',90,3,'Synthetic offer',true);
  IF NOT EXISTS (SELECT 1 FROM public.movi_lesson_offers WHERE id=offer_id AND is_published AND revision=1) THEN
    RAISE EXCEPTION 'Published offer missing';
  END IF;
  BEGIN
    UPDATE public.movi_lesson_offers SET revision=3 WHERE id=offer_id;
    RAISE EXCEPTION 'Revision guard did not reject stale mutation';
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    IF SQLERRM <> 'LESSON_REVISION' THEN RAISE; END IF;
  END;
  UPDATE public.movi_lesson_offers SET is_published=false,revision=2 WHERE id=offer_id;
  IF EXISTS (SELECT 1 FROM public.movi_lesson_offers WHERE id=offer_id AND is_published) THEN
    RAISE EXCEPTION 'Unpublish failed';
  END IF;
  UPDATE public.movi_lesson_offers SET level='intermedio',audience_group='misto',revision=3 WHERE id=offer_id;
  IF NOT EXISTS (SELECT 1 FROM public.movi_lesson_offers WHERE id=offer_id AND level='intermedio' AND audience_group='misto') THEN
    RAISE EXCEPTION 'Independent level and group not persisted';
  END IF;
  BEGIN
    UPDATE public.movi_lesson_offers SET audience_group='tutti',revision=4 WHERE id=offer_id;
    RAISE EXCEPTION 'Invalid group was accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  -- Local transaction only: insert a historical fixture without invoking the future-only trigger.
  EXECUTE 'ALTER TABLE public.movi_lesson_offers DISABLE TRIGGER movi_lesson_offer_validate';
  INSERT INTO public.movi_lesson_offers
    (id,kind,teacher_id,venue,starts_at,duration_minutes,seats_available,description,is_published)
  VALUES (expired_id,'gruppo',teacher_id,'Manta',now()-interval '1 hour',90,1,'Expired synthetic offer',false);
  EXECUTE 'ALTER TABLE public.movi_lesson_offers ENABLE TRIGGER movi_lesson_offer_validate';
  SELECT public.movi_lesson_cleanup_expired(500) INTO affected;
  IF affected <> 1 OR EXISTS (SELECT 1 FROM public.movi_lesson_offers WHERE id=expired_id) OR
     NOT EXISTS (SELECT 1 FROM public.movi_lesson_offers WHERE id=offer_id) THEN
    RAISE EXCEPTION 'Cleanup touched the wrong rows';
  END IF;
  IF public.movi_lesson_cleanup_expired(500) <> 0 THEN
    RAISE EXCEPTION 'Cleanup is not idempotent';
  END IF;
END;
$test$;

ROLLBACK;
