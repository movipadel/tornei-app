-- Candidate only: MOVI lessons storefront and two explicit Staff grants.
-- No existing grant is inserted or removed. Apply separately in a future release.

ALTER TABLE public.staff_permissions DROP CONSTRAINT staff_permissions_key_check;
ALTER TABLE public.staff_permissions ADD CONSTRAINT staff_permissions_key_check CHECK (permission_key = ANY (ARRAY[
  'scanner.manage','tournaments.manage','circuits.manage','players.manage','requests.manage',
  'padelleria.manage','communications.manage','moviback.manage','partners.manage','store.manage',
  'monday_league.manage','daily_slots.view','lessons.manage'
]));
ALTER TABLE public.operator_access_audit_events DROP CONSTRAINT operator_access_audit_added_keys_check;
ALTER TABLE public.operator_access_audit_events ADD CONSTRAINT operator_access_audit_added_keys_check CHECK (permissions_added <@ ARRAY[
  'scanner.manage','tournaments.manage','circuits.manage','players.manage','requests.manage',
  'padelleria.manage','communications.manage','moviback.manage','partners.manage','store.manage',
  'monday_league.manage','daily_slots.view','lessons.manage'
]);
ALTER TABLE public.operator_access_audit_events DROP CONSTRAINT operator_access_audit_removed_keys_check;
ALTER TABLE public.operator_access_audit_events ADD CONSTRAINT operator_access_audit_removed_keys_check CHECK (permissions_removed <@ ARRAY[
  'scanner.manage','tournaments.manage','circuits.manage','players.manage','requests.manage',
  'padelleria.manage','communications.manage','moviback.manage','partners.manage','store.manage',
  'monday_league.manage','daily_slots.view','lessons.manage'
]);

CREATE TABLE public.movi_lesson_teachers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  renderer_key text NOT NULL UNIQUE CHECK (renderer_key IN ('claudio','erika','lorenzo')),
  full_name text NOT NULL CHECK (length(btrim(full_name)) BETWEEN 3 AND 100),
  qualification text NOT NULL CHECK (length(btrim(qualification)) BETWEEN 3 AND 120),
  grammatical_gender text NOT NULL CHECK (grammatical_gender IN ('maschile','femminile')),
  whatsapp text CHECK (whatsapp IS NULL OR whatsapp ~ '^\+[1-9][0-9]{7,14}$'),
  whatsapp_public_consent_at timestamptz,
  is_active boolean NOT NULL DEFAULT true,
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT movi_lesson_teacher_contact_consent CHECK (whatsapp_public_consent_at IS NULL OR whatsapp IS NOT NULL)
);

CREATE TABLE public.movi_lesson_offers (
  id uuid PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('disponibile','gruppo','tema','guidata')),
  teacher_id uuid NOT NULL REFERENCES public.movi_lesson_teachers(id) ON DELETE RESTRICT,
  venue text NOT NULL CHECK (venue IN ('Saluzzo','Manta','Costigliole','Centallo','Revello')),
  starts_at timestamptz NOT NULL,
  duration_minutes integer NOT NULL CHECK (duration_minutes BETWEEN 15 AND 480),
  seats_available integer,
  level text CHECK (level IS NULL OR level IN ('principiante','intermedio','avanzato')),
  audience_group text CHECK (audience_group IS NULL OR audience_group IN ('maschile','femminile','misto')),
  theme text,
  description text NOT NULL CHECK (length(btrim(description)) BETWEEN 1 AND 180),
  is_published boolean NOT NULL DEFAULT false,
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT movi_lesson_offer_seats CHECK (
    (kind = 'disponibile' AND (seats_available IS NULL OR seats_available BETWEEN 1 AND 99)) OR
    (kind IN ('gruppo','tema') AND seats_available IS NOT NULL AND seats_available BETWEEN 1 AND 99) OR
    (kind = 'guidata' AND seats_available IS NOT NULL AND seats_available BETWEEN 1 AND 3)
  ),
  CONSTRAINT movi_lesson_offer_theme CHECK (kind <> 'tema' OR length(btrim(coalesce(theme,''))) BETWEEN 1 AND 180)
);

CREATE INDEX movi_lesson_offers_future_idx ON public.movi_lesson_offers(starts_at, id);
CREATE INDEX movi_lesson_offers_public_idx ON public.movi_lesson_offers(starts_at, id) WHERE is_published;

-- DB clock and teacher row lock close races with expiry and teacher deactivation.
CREATE FUNCTION public.movi_lesson_validate_offer() RETURNS trigger LANGUAGE plpgsql
SET search_path TO public AS $function$
DECLARE teacher public.movi_lesson_teachers%ROWTYPE;
BEGIN
  IF NEW.starts_at <= now() THEN RAISE EXCEPTION 'LESSON_EXPIRED' USING ERRCODE='P0001'; END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD.starts_at <= now() THEN RAISE EXCEPTION 'LESSON_EXPIRED' USING ERRCODE='P0001'; END IF;
    IF NEW.revision <> OLD.revision + 1 THEN RAISE EXCEPTION 'LESSON_REVISION' USING ERRCODE='P0001'; END IF;
  ELSIF NEW.revision <> 1 THEN RAISE EXCEPTION 'LESSON_REVISION' USING ERRCODE='P0001'; END IF;
  IF NEW.is_published THEN
    SELECT * INTO teacher FROM public.movi_lesson_teachers WHERE id=NEW.teacher_id FOR SHARE;
    IF NOT FOUND OR NOT teacher.is_active OR
       teacher.whatsapp IS NULL OR teacher.whatsapp_public_consent_at IS NULL THEN
      RAISE EXCEPTION 'LESSON_TEACHER_NOT_PUBLIC' USING ERRCODE='P0001';
    END IF;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$function$;
CREATE TRIGGER movi_lesson_offer_validate BEFORE INSERT OR UPDATE ON public.movi_lesson_offers
FOR EACH ROW EXECUTE FUNCTION public.movi_lesson_validate_offer();

-- Small, bounded, idempotent deletion. The scheduler calls this once daily.
CREATE FUNCTION public.movi_lesson_cleanup_expired(p_limit integer DEFAULT 500) RETURNS integer
LANGUAGE plpgsql SET search_path TO public AS $function$
DECLARE deleted_count integer;
BEGIN
  IF p_limit < 1 OR p_limit > 500 THEN RAISE EXCEPTION 'INVALID_LIMIT'; END IF;
  WITH expired AS (
    SELECT id FROM public.movi_lesson_offers WHERE starts_at <= now()
    ORDER BY starts_at, id LIMIT p_limit FOR UPDATE SKIP LOCKED
  )
  DELETE FROM public.movi_lesson_offers o USING expired e WHERE o.id=e.id;
  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  RETURN deleted_count;
END;
$function$;

ALTER TABLE public.movi_lesson_teachers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.movi_lesson_offers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.movi_lesson_teachers, public.movi_lesson_offers FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.movi_lesson_teachers, public.movi_lesson_offers TO service_role;
REVOKE ALL ON FUNCTION public.movi_lesson_validate_offer() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.movi_lesson_cleanup_expired(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.movi_lesson_cleanup_expired(integer) TO service_role;

INSERT INTO public.movi_lesson_teachers (renderer_key,full_name,qualification,grammatical_gender) VALUES
  ('claudio','Claudio Fabbri','Istruttore I° grado FITP','maschile'),
  ('erika','Erika Castello','Istruttrice certificata PTR','femminile'),
  ('lorenzo','Lorenzo Fraire','Istruttore certificato PTR','maschile');

-- Existing atomic operator editor, with only the two new allowed keys.
CREATE OR REPLACE FUNCTION public.admin_create_operator(
  p_actor_staff_user_id uuid,
  p_full_name text,
  p_email text,
  p_password text,
  p_role text,
  p_is_active boolean,
  p_permissions text[],
  p_request_id text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public, extensions
AS $function$
DECLARE
  created public.staff_users%ROWTYPE;
  desired text[];
BEGIN
  PERFORM pg_advisory_xact_lock(42017, 4);
  IF NOT EXISTS (
    SELECT 1 FROM public.staff_users
    WHERE id = p_actor_staff_user_id AND role = 'admin' AND is_active
  ) THEN RAISE EXCEPTION 'ADMIN_REQUIRED' USING ERRCODE = 'P0001'; END IF;

  IF p_role NOT IN ('admin', 'staff') THEN RAISE EXCEPTION 'INVALID_ROLE'; END IF;
  IF btrim(coalesce(p_full_name, '')) = '' THEN RAISE EXCEPTION 'INVALID_NAME'; END IF;
  IF btrim(coalesce(p_email, '')) = '' OR position('@' in p_email) = 0 THEN RAISE EXCEPTION 'INVALID_EMAIL'; END IF;
  IF length(coalesce(p_password, '')) < 8 THEN RAISE EXCEPTION 'INVALID_PASSWORD'; END IF;

  SELECT coalesce(array_agg(DISTINCT value ORDER BY value), '{}'::text[]) INTO desired
  FROM unnest(coalesce(p_permissions, '{}'::text[])) value;
  IF EXISTS (SELECT 1 FROM unnest(desired) value WHERE value <> ALL (ARRAY[
    'scanner.manage','tournaments.manage','circuits.manage','players.manage','requests.manage',
    'padelleria.manage','communications.manage','moviback.manage','partners.manage','store.manage',
    'monday_league.manage','daily_slots.view','lessons.manage'
  ])) THEN RAISE EXCEPTION 'INVALID_PERMISSION'; END IF;
  IF p_role = 'admin' THEN desired := '{}'::text[]; END IF;

  INSERT INTO public.staff_users(full_name,email,password_hash,role,is_active)
  VALUES (btrim(p_full_name), lower(btrim(p_email)), NULL, p_role, p_is_active)
  RETURNING * INTO created;
  PERFORM public.set_staff_password(created.id, p_password);

  INSERT INTO public.staff_permissions(staff_user_id,permission_key,granted_by_staff_id)
  SELECT created.id, value, p_actor_staff_user_id FROM unnest(desired) value;

  INSERT INTO public.operator_access_audit_events(
    target_staff_user_id,actor_staff_user_id,action,old_role,new_role,
    permissions_added,permissions_removed,old_is_active,new_is_active,request_id,changes
  ) VALUES (
    created.id,p_actor_staff_user_id,'operator.created',NULL,p_role,
    desired,'{}',NULL,p_is_active,p_request_id,
    jsonb_build_object('before',NULL,'after',jsonb_build_object(
      'full_name',created.full_name,'email',created.email,'role',p_role,
      'is_active',p_is_active,'permissions',desired))
  );

  SELECT * INTO created FROM public.staff_users WHERE id = created.id;
  RETURN jsonb_build_object('id',created.id,'updated_at',created.updated_at);
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_update_operator(
  p_actor_staff_user_id uuid,
  p_target_staff_user_id uuid,
  p_expected_updated_at timestamptz,
  p_full_name text,
  p_email text,
  p_role text,
  p_is_active boolean,
  p_permissions text[],
  p_request_id text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public
AS $function$
DECLARE
  previous public.staff_users%ROWTYPE;
  current_row public.staff_users%ROWTYPE;
  old_permissions text[];
  desired text[];
  added text[];
  removed text[];
BEGIN
  PERFORM pg_advisory_xact_lock(42017, 4);
  IF NOT EXISTS (
    SELECT 1 FROM public.staff_users
    WHERE id = p_actor_staff_user_id AND role = 'admin' AND is_active
  ) THEN RAISE EXCEPTION 'ADMIN_REQUIRED' USING ERRCODE = 'P0001'; END IF;

  SELECT * INTO previous FROM public.staff_users WHERE id = p_target_staff_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'OPERATOR_NOT_FOUND' USING ERRCODE = 'P0001'; END IF;
  IF previous.updated_at IS DISTINCT FROM p_expected_updated_at THEN
    RAISE EXCEPTION 'OPERATOR_EDIT_CONFLICT' USING ERRCODE = 'P0001';
  END IF;
  IF p_actor_staff_user_id = p_target_staff_user_id AND NOT p_is_active THEN
    RAISE EXCEPTION 'SELF_DEACTIVATION_DISABLED' USING ERRCODE = 'P0001';
  END IF;
  IF p_role NOT IN ('admin', 'staff') THEN RAISE EXCEPTION 'INVALID_ROLE'; END IF;
  IF btrim(coalesce(p_full_name, '')) = '' THEN RAISE EXCEPTION 'INVALID_NAME'; END IF;
  IF btrim(coalesce(p_email, '')) = '' OR position('@' in p_email) = 0 THEN RAISE EXCEPTION 'INVALID_EMAIL'; END IF;

  SELECT coalesce(array_agg(permission_key ORDER BY permission_key), '{}'::text[])
    INTO old_permissions FROM public.staff_permissions WHERE staff_user_id = previous.id;
  SELECT coalesce(array_agg(DISTINCT value ORDER BY value), '{}'::text[]) INTO desired
    FROM unnest(coalesce(p_permissions, '{}'::text[])) value;
  IF EXISTS (SELECT 1 FROM unnest(desired) value WHERE value <> ALL (ARRAY[
    'scanner.manage','tournaments.manage','circuits.manage','players.manage','requests.manage',
    'padelleria.manage','communications.manage','moviback.manage','partners.manage','store.manage',
    'monday_league.manage','daily_slots.view','lessons.manage'
  ])) THEN RAISE EXCEPTION 'INVALID_PERMISSION'; END IF;
  IF p_role = 'admin' THEN desired := '{}'::text[]; END IF;

  SELECT coalesce(array_agg(value ORDER BY value), '{}'::text[]) INTO added
    FROM unnest(desired) value WHERE NOT (value = ANY(old_permissions));
  SELECT coalesce(array_agg(value ORDER BY value), '{}'::text[]) INTO removed
    FROM unnest(old_permissions) value WHERE NOT (value = ANY(desired));

  UPDATE public.staff_users SET
    full_name = btrim(p_full_name), email = lower(btrim(p_email)), role = p_role,
    is_active = p_is_active, updated_at = now()
  WHERE id = previous.id RETURNING * INTO current_row;

  DELETE FROM public.staff_permissions WHERE staff_user_id = previous.id;
  INSERT INTO public.staff_permissions(staff_user_id,permission_key,granted_by_staff_id)
    SELECT previous.id, value, p_actor_staff_user_id FROM unnest(desired) value;

  INSERT INTO public.operator_access_audit_events(
    target_staff_user_id,actor_staff_user_id,action,old_role,new_role,
    permissions_added,permissions_removed,old_is_active,new_is_active,request_id,changes
  ) VALUES (
    previous.id,p_actor_staff_user_id,'operator.updated',previous.role,p_role,
    added,removed,previous.is_active,p_is_active,p_request_id,
    jsonb_build_object(
      'before',jsonb_build_object('full_name',previous.full_name,'email',previous.email,
        'role',previous.role,'is_active',previous.is_active,'permissions',old_permissions,'updated_at',previous.updated_at),
      'after',jsonb_build_object('full_name',current_row.full_name,'email',current_row.email,
        'role',current_row.role,'is_active',current_row.is_active,'permissions',desired,'updated_at',current_row.updated_at)
    )
  );

  RETURN jsonb_build_object('id',current_row.id,'updated_at',current_row.updated_at,
    'self_demoted',p_actor_staff_user_id = previous.id AND previous.role = 'admin' AND p_role = 'staff');
END;
$function$;


