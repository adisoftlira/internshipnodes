-- Optimistic concurrency for self-profile edits. Every profile row update gets a
-- monotonically increasing revision; the Edge Function includes the observed
-- revision in its UPDATE predicate, so stale saves cannot silently overwrite.
ALTER TABLE public.profiles
  ADD COLUMN profile_revision bigint NOT NULL DEFAULT 1,
  ADD CONSTRAINT profiles_profile_revision_positive CHECK (profile_revision > 0);

CREATE OR REPLACE FUNCTION public.bump_profile_revision()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  NEW.profile_revision := OLD.profile_revision + 1;
  RETURN NEW;
END;
$$;

CREATE TRIGGER profiles_profile_revision_before_update
BEFORE UPDATE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.bump_profile_revision();

-- The live aggregate check returned no duplicate active profile pictures.
-- This partial unique index makes the invariant concurrency-safe going forward.
CREATE UNIQUE INDEX profile_files_one_active_picture_per_profile_idx
  ON public.profile_files (profile_id)
  WHERE kind = 'profilePicture' AND active = true;

-- R2 remains the object store. These service-only functions make the metadata
-- transition atomic and serialize picture changes by locking the owner profile.
CREATE OR REPLACE FUNCTION public.replace_profile_picture_metadata(
  p_profile_id uuid,
  p_object_key text,
  p_original_name text,
  p_content_type text,
  p_size_bytes bigint
)
RETURNS TABLE(file_id uuid, replaced_object_keys text[])
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_file_id uuid;
  v_replaced_keys text[];
BEGIN
  PERFORM 1 FROM public.profiles WHERE id = p_profile_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Profile not found' USING ERRCODE = 'P0002';
  END IF;

  SELECT COALESCE(array_agg(pf.object_key), ARRAY[]::text[])
    INTO v_replaced_keys
    FROM public.profile_files AS pf
    WHERE pf.profile_id = p_profile_id
      AND pf.kind = 'profilePicture'
      AND pf.active = true;

  UPDATE public.profile_files
    SET active = false
    WHERE profile_id = p_profile_id
      AND kind = 'profilePicture'
      AND active = true;

  INSERT INTO public.profile_files (
    profile_id, kind, object_key, original_name, content_type, size_bytes, active
  ) VALUES (
    p_profile_id, 'profilePicture', p_object_key, p_original_name,
    p_content_type, p_size_bytes, true
  ) RETURNING id INTO v_file_id;

  RETURN QUERY SELECT v_file_id, v_replaced_keys;
END;
$$;

CREATE OR REPLACE FUNCTION public.remove_profile_picture_metadata(p_profile_id uuid)
RETURNS TABLE(object_keys text[])
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_object_keys text[];
BEGIN
  PERFORM 1 FROM public.profiles WHERE id = p_profile_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Profile not found' USING ERRCODE = 'P0002';
  END IF;

  SELECT COALESCE(array_agg(pf.object_key), ARRAY[]::text[])
    INTO v_object_keys
    FROM public.profile_files AS pf
    WHERE pf.profile_id = p_profile_id
      AND pf.kind = 'profilePicture'
      AND pf.active = true;

  UPDATE public.profile_files
    SET active = false
    WHERE profile_id = p_profile_id
      AND kind = 'profilePicture'
      AND active = true;

  RETURN QUERY SELECT v_object_keys;
END;
$$;

REVOKE ALL ON FUNCTION public.bump_profile_revision() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.replace_profile_picture_metadata(uuid, text, text, text, bigint) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.remove_profile_picture_metadata(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.replace_profile_picture_metadata(uuid, text, text, text, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.remove_profile_picture_metadata(uuid) TO service_role;
