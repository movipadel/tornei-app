-- Forward-only extension of the existing lessons module. The three bundled
-- renderer keys and their rows remain unchanged.
ALTER TABLE public.movi_lesson_teachers
  ALTER COLUMN renderer_key DROP NOT NULL,
  ADD COLUMN poster_photo_path text,
  ADD COLUMN poster_photo_sha256 text,
  ADD COLUMN poster_photo_bytes integer,
  ADD COLUMN poster_photo_width integer,
  ADD COLUMN poster_photo_height integer;

ALTER TABLE public.movi_lesson_teachers
  ADD CONSTRAINT movi_lesson_teacher_photo_complete CHECK (
    (poster_photo_path IS NULL AND poster_photo_sha256 IS NULL AND poster_photo_bytes IS NULL
      AND poster_photo_width IS NULL AND poster_photo_height IS NULL)
    OR
    (poster_photo_path IS NOT NULL
      AND poster_photo_path ~ '^teachers/[0-9a-f-]{36}/[0-9a-f-]{36}\.webp$'
      AND poster_photo_sha256 IS NOT NULL AND poster_photo_sha256 ~ '^[0-9a-f]{64}$'
      AND poster_photo_bytes IS NOT NULL AND poster_photo_bytes BETWEEN 1 AND 5242880
      AND poster_photo_width IS NOT NULL AND poster_photo_width > 0
      AND poster_photo_height IS NOT NULL AND poster_photo_height >= 1425)
  ),
  ADD CONSTRAINT movi_lesson_teacher_active_photo CHECK (
    NOT is_active OR renderer_key IS NOT NULL OR poster_photo_path IS NOT NULL
  );

CREATE UNIQUE INDEX movi_lesson_teacher_photo_path_unique
  ON public.movi_lesson_teachers(poster_photo_path) WHERE poster_photo_path IS NOT NULL;

-- Publishing already locks the teacher row FOR SHARE. This update guard keeps
-- deactivation and contact withdrawal coherent with concurrent publication.
CREATE FUNCTION public.movi_lesson_guard_teacher_visibility() RETURNS trigger
LANGUAGE plpgsql SET search_path TO public AS $function$
BEGIN
  IF (OLD.is_active AND NOT NEW.is_active)
    OR (OLD.whatsapp_public_consent_at IS NOT NULL AND NEW.whatsapp_public_consent_at IS NULL)
    OR (OLD.whatsapp IS NOT NULL AND NEW.whatsapp IS NULL) THEN
    IF EXISTS (
      SELECT 1 FROM public.movi_lesson_offers
      WHERE teacher_id = OLD.id AND is_published AND starts_at > now()
    ) THEN
      RAISE EXCEPTION 'LESSON_TEACHER_HAS_PUBLISHED_OFFERS' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE TRIGGER movi_lesson_teacher_visibility_guard
BEFORE UPDATE ON public.movi_lesson_teachers
FOR EACH ROW EXECUTE FUNCTION public.movi_lesson_guard_teacher_visibility();

REVOKE ALL ON FUNCTION public.movi_lesson_guard_teacher_visibility() FROM PUBLIC, anon, authenticated;

INSERT INTO storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
VALUES ('movi-lesson-teacher-photos', 'movi-lesson-teacher-photos', false, 5242880,
        ARRAY['image/webp']);
-- No storage.objects policy is granted to anon or authenticated. The existing
-- Admin-only Node routes use service_role for private object operations.
