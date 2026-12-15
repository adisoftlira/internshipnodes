BEGIN;

-- Preserve replacement history until an administrator explicitly deletes the prior asset.
ALTER TABLE public.media_upload_intents
  DROP CONSTRAINT IF EXISTS media_upload_intents_replace_asset_id_fkey;
ALTER TABLE public.media_upload_intents
  ADD CONSTRAINT media_upload_intents_replace_asset_id_fkey
  FOREIGN KEY (replace_asset_id) REFERENCES public.media_assets(id) ON DELETE SET NULL;

CREATE OR REPLACE FUNCTION public.enforce_active_media_assignment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_storage_state text;
  v_deleted_at timestamptz;
BEGIN
  SELECT storage_state, deleted_at
    INTO v_storage_state, v_deleted_at
    FROM public.media_assets
   WHERE id = NEW.media_asset_id
   FOR UPDATE;

  IF NOT FOUND OR v_storage_state <> 'active' OR v_deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Media asset is no longer available for assignment' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS website_image_assignments_require_active_asset ON public.website_image_assignments;
CREATE TRIGGER website_image_assignments_require_active_asset
  BEFORE INSERT OR UPDATE OF media_asset_id ON public.website_image_assignments
  FOR EACH ROW EXECUTE FUNCTION public.enforce_active_media_assignment();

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
  SELECT * INTO v_asset
    FROM public.media_assets
   WHERE id = p_asset_id
   FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;

  IF EXISTS (SELECT 1 FROM public.website_image_assignments WHERE media_asset_id = p_asset_id) THEN
    RAISE EXCEPTION 'MEDIA_ASSET_REFERENCED' USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.media_assets
     SET deleted_at = coalesce(deleted_at, v_now),
         status = 'archived',
         is_public = false,
         storage_state = 'delete_pending',
         updated_at = v_now
   WHERE id = p_asset_id;
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.purge_media_asset_after_storage_cleanup(p_asset_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_asset public.media_assets%ROWTYPE;
  v_rows integer;
BEGIN
  SELECT * INTO v_asset
    FROM public.media_assets
   WHERE id = p_asset_id
   FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  IF v_asset.storage_state <> 'delete_pending' THEN
    RAISE EXCEPTION 'Media asset is not awaiting storage cleanup' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM public.website_image_assignments WHERE media_asset_id = p_asset_id) THEN
    RAISE EXCEPTION 'MEDIA_ASSET_REFERENCED' USING ERRCODE = 'P0001';
  END IF;

  DELETE FROM public.media_upload_intents
   WHERE id = p_asset_id AND status = 'completed';
  DELETE FROM public.media_assets
   WHERE id = p_asset_id AND storage_state = 'delete_pending';
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  RETURN v_rows = 1;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_active_media_assignment() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mark_media_asset_delete_pending(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.purge_media_asset_after_storage_cleanup(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mark_media_asset_delete_pending(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.purge_media_asset_after_storage_cleanup(uuid) TO service_role;

COMMENT ON FUNCTION public.mark_media_asset_delete_pending(uuid) IS 'Starts deletion only after all homepage and public-content image assignments are explicitly replaced or removed.';
COMMENT ON FUNCTION public.purge_media_asset_after_storage_cleanup(uuid) IS 'Permanently removes a media row only after the server has successfully removed its R2 object.';
COMMENT ON FUNCTION public.enforce_active_media_assignment() IS 'Prevents assignment writes from racing with media-asset deletion.';

COMMIT;
