BEGIN;

CREATE TABLE IF NOT EXISTS public.media_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  object_key text NOT NULL UNIQUE,
  original_name text NOT NULL,
  content_type text NOT NULL CHECK (content_type IN ('image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif')),
  size_bytes bigint NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 20971520),
  category text NOT NULL CHECK (category IN ('hero', 'banner', 'logo', 'cover', 'gallery', 'thumbnail', 'profile', 'evidence', 'content', 'other')),
  folder text NOT NULL DEFAULT 'general' CHECK (char_length(folder) BETWEEN 1 AND 80),
  caption text,
  alt_text text NOT NULL CHECK (char_length(alt_text) BETWEEN 1 AND 500),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  is_public boolean NOT NULL DEFAULT false,
  owner_uid uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  institution_id uuid REFERENCES public.institutions(id) ON DELETE SET NULL,
  uploaded_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz,
  deleted_at timestamptz
);

CREATE INDEX IF NOT EXISTS media_assets_status_category_idx ON public.media_assets (status, category, created_at DESC);
CREATE INDEX IF NOT EXISTS media_assets_folder_idx ON public.media_assets (folder, created_at DESC);
CREATE INDEX IF NOT EXISTS media_assets_owner_idx ON public.media_assets (owner_uid) WHERE owner_uid IS NOT NULL;
CREATE INDEX IF NOT EXISTS media_assets_institution_idx ON public.media_assets (institution_id) WHERE institution_id IS NOT NULL;

ALTER TABLE public.media_assets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS media_assets_admin_select ON public.media_assets;
CREATE POLICY media_assets_admin_select ON public.media_assets FOR SELECT TO authenticated
  USING (public.is_platform_admin());
DROP POLICY IF EXISTS media_assets_admin_insert ON public.media_assets;
CREATE POLICY media_assets_admin_insert ON public.media_assets FOR INSERT TO authenticated
  WITH CHECK (public.is_platform_admin() AND uploaded_by = auth.uid());
DROP POLICY IF EXISTS media_assets_admin_update ON public.media_assets;
CREATE POLICY media_assets_admin_update ON public.media_assets FOR UPDATE TO authenticated
  USING (public.is_platform_admin()) WITH CHECK (public.is_platform_admin());

COMMENT ON TABLE public.media_assets IS 'Metadata for image assets stored in private Cloudflare R2; all delivery is signed server-side.';
COMMENT ON COLUMN public.media_assets.is_public IS 'Publication intent; public delivery additionally requires status=published.';

COMMIT;
