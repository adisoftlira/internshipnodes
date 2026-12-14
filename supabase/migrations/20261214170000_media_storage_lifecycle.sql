BEGIN;

ALTER TABLE public.media_assets
  ADD COLUMN IF NOT EXISTS width_px integer,
  ADD COLUMN IF NOT EXISTS height_px integer,
  ADD COLUMN IF NOT EXISTS storage_state text NOT NULL DEFAULT 'active';

ALTER TABLE public.media_assets
  ADD CONSTRAINT media_assets_dimensions_pair_check CHECK (
    (width_px IS NULL AND height_px IS NULL)
    OR (width_px BETWEEN 1 AND 30000 AND height_px BETWEEN 1 AND 30000 AND width_px::bigint * height_px::bigint <= 40000000)
  ),
  ADD CONSTRAINT media_assets_storage_state_check CHECK (storage_state IN ('active', 'delete_pending', 'deleted'));

CREATE TABLE public.media_upload_intents (
  id uuid PRIMARY KEY,
  object_key text NOT NULL UNIQUE,
  uploaded_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  original_name text NOT NULL CHECK (char_length(original_name) BETWEEN 1 AND 255),
  content_type text NOT NULL CHECK (content_type IN ('image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif')),
  size_bytes bigint NOT NULL CHECK (size_bytes BETWEEN 1 AND 20971520),
  replace_asset_id uuid REFERENCES public.media_assets(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'cleanup_pending', 'failed', 'completed', 'expired')),
  signed_expires_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  CHECK ((status = 'completed') = (completed_at IS NOT NULL))
);

CREATE INDEX media_upload_intents_expiry_idx ON public.media_upload_intents (expires_at) WHERE status IN ('pending', 'cleanup_pending');
ALTER TABLE public.media_upload_intents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.media_upload_intents FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.media_upload_intents TO service_role;

CREATE OR REPLACE FUNCTION public.finalize_media_asset_upload(
  p_upload_id uuid,
  p_category text,
  p_folder text,
  p_caption text,
  p_alt_text text,
  p_status text,
  p_width_px integer,
  p_height_px integer
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_intent public.media_upload_intents%ROWTYPE;
  v_asset public.media_assets%ROWTYPE;
  v_prior public.media_assets%ROWTYPE;
  v_now timestamptz := clock_timestamp();
BEGIN
  SELECT * INTO v_intent FROM public.media_upload_intents WHERE id = p_upload_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Upload intent is not available' USING ERRCODE = 'P0002'; END IF;

  IF v_intent.status = 'completed' THEN
    SELECT * INTO v_asset FROM public.media_assets WHERE id = p_upload_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Completed upload metadata is missing' USING ERRCODE = 'P0002'; END IF;
    RETURN to_jsonb(v_asset);
  END IF;
  IF v_intent.status <> 'pending' OR v_intent.expires_at <= v_now THEN
    IF v_intent.status = 'pending' THEN
      UPDATE public.media_upload_intents SET status = 'expired' WHERE id = p_upload_id;
    END IF;
    RAISE EXCEPTION 'Upload intent has expired or is not finalizable' USING ERRCODE = 'P0002';
  END IF;
  IF p_category NOT IN ('hero', 'banner', 'logo', 'cover', 'gallery', 'thumbnail', 'profile', 'evidence', 'content', 'other')
    OR p_status NOT IN ('draft', 'published', 'archived')
    OR p_folder IS NULL OR char_length(btrim(p_folder)) NOT BETWEEN 1 AND 80
    OR p_alt_text IS NULL OR char_length(btrim(p_alt_text)) NOT BETWEEN 1 AND 500
    OR (p_caption IS NOT NULL AND char_length(p_caption) > 500)
    OR ((p_width_px IS NULL) <> (p_height_px IS NULL))
    OR (p_width_px IS NOT NULL AND (p_width_px NOT BETWEEN 1 AND 30000 OR p_height_px NOT BETWEEN 1 AND 30000 OR p_width_px::bigint * p_height_px::bigint > 40000000)) THEN
    RAISE EXCEPTION 'Media metadata is invalid' USING ERRCODE = '22023';
  END IF;
  IF p_status = 'published' AND p_category IN ('profile', 'evidence') THEN
    RAISE EXCEPTION 'Private profile and evidence images cannot be published' USING ERRCODE = '22023';
  END IF;

  IF v_intent.replace_asset_id IS NOT NULL THEN
    SELECT * INTO v_prior FROM public.media_assets WHERE id = v_intent.replace_asset_id AND deleted_at IS NULL AND storage_state = 'active' FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Replacement asset is no longer available' USING ERRCODE = 'P0002'; END IF;
    IF p_category IN ('profile', 'evidence') AND EXISTS (
      SELECT 1 FROM public.website_image_assignments WHERE media_asset_id = v_prior.id
    ) THEN
      RAISE EXCEPTION 'A public website asset cannot be replaced by a private image' USING ERRCODE = '22023';
    END IF;
  END IF;

  INSERT INTO public.media_assets (
    id, object_key, original_name, content_type, size_bytes, width_px, height_px,
    category, folder, caption, alt_text, status, is_public, uploaded_by, published_at, storage_state
  ) VALUES (
    v_intent.id, v_intent.object_key, v_intent.original_name, v_intent.content_type, v_intent.size_bytes,
    p_width_px, p_height_px, p_category, btrim(p_folder), nullif(btrim(p_caption), ''), btrim(p_alt_text),
    p_status, p_status = 'published', v_intent.uploaded_by,
    CASE WHEN p_status = 'published' THEN v_now ELSE NULL END, 'active'
  ) RETURNING * INTO v_asset;

  IF v_intent.replace_asset_id IS NOT NULL THEN
    UPDATE public.website_image_assignments
    SET media_asset_id = v_asset.id,
        status = CASE WHEN status = 'published' AND v_asset.status = 'published' AND v_asset.is_public THEN 'published' ELSE 'draft' END,
        published_at = CASE WHEN status = 'published' AND v_asset.status = 'published' AND v_asset.is_public THEN published_at ELSE NULL END,
        updated_by = v_intent.uploaded_by,
        updated_at = v_now
    WHERE media_asset_id = v_intent.replace_asset_id;

    UPDATE public.media_assets
    SET status = 'archived', is_public = false, updated_at = v_now
    WHERE id = v_intent.replace_asset_id;
  END IF;

  UPDATE public.media_upload_intents SET status = 'completed', completed_at = v_now WHERE id = p_upload_id;
  RETURN to_jsonb(v_asset);
END;
$$;

CREATE OR REPLACE FUNCTION public.mark_media_asset_delete_pending(p_asset_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_asset public.media_assets%ROWTYPE;
  v_now timestamptz := clock_timestamp();
BEGIN
  SELECT * INTO v_asset FROM public.media_assets WHERE id = p_asset_id FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  IF v_asset.storage_state = 'deleted' THEN RETURN true; END IF;
  DELETE FROM public.website_image_assignments WHERE media_asset_id = p_asset_id;
  UPDATE public.media_assets
  SET deleted_at = coalesce(deleted_at, v_now), status = 'archived', is_public = false,
      storage_state = 'delete_pending', updated_at = v_now
  WHERE id = p_asset_id;
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.finalize_media_asset_upload(uuid, text, text, text, text, text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finalize_media_asset_upload(uuid, text, text, text, text, text, integer, integer) TO service_role;
REVOKE ALL ON FUNCTION public.mark_media_asset_delete_pending(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mark_media_asset_delete_pending(uuid) TO service_role;

COMMENT ON COLUMN public.media_assets.width_px IS 'Validated pixel width parsed from the uploaded image bytes.';
COMMENT ON COLUMN public.media_assets.height_px IS 'Validated pixel height parsed from the uploaded image bytes.';
COMMENT ON COLUMN public.media_assets.storage_state IS 'R2 lifecycle; delete_pending hides the asset while deletion can be safely retried.';
COMMENT ON TABLE public.media_upload_intents IS 'Server-only, short-lived upload authorizations; no direct client access.';

COMMIT;
