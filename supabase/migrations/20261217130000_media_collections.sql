BEGIN;

CREATE TABLE IF NOT EXISTS public.media_collections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key text NOT NULL UNIQUE CHECK (key ~ '^[a-z0-9][a-z0-9._-]{0,119}$'),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 200),
  description text,
  active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0 CHECK (sort_order >= 0),
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  updated_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.media_collection_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  collection_id uuid NOT NULL REFERENCES public.media_collections(id) ON DELETE CASCADE,
  media_asset_id uuid NOT NULL REFERENCES public.media_assets(id) ON DELETE RESTRICT,
  active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0 CHECK (sort_order >= 0),
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  updated_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (collection_id, media_asset_id)
);

CREATE TABLE IF NOT EXISTS public.website_image_collection_mappings (
  slot_key text PRIMARY KEY CHECK (
    slot_key IN (
      'home.hero', 'home.student-opportunities', 'home.institution-partnerships',
      'home.employer-partnerships', 'home.internship-experience', 'home.partner-network'
    ) OR slot_key ~ '^(placement|institution|organization|template):[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
  ),
  collection_id uuid NOT NULL REFERENCES public.media_collections(id) ON DELETE CASCADE,
  active boolean NOT NULL DEFAULT true,
  auto_rotate boolean NOT NULL DEFAULT true,
  rotation_interval_ms integer NOT NULL DEFAULT 8000 CHECK (rotation_interval_ms BETWEEN 1000 AND 86400000),
  updated_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS media_collections_active_sort_idx ON public.media_collections (active, sort_order, name);
CREATE INDEX IF NOT EXISTS media_collection_assets_collection_sort_idx ON public.media_collection_assets (collection_id, active, sort_order);
CREATE INDEX IF NOT EXISTS media_collection_assets_asset_idx ON public.media_collection_assets (media_asset_id);
CREATE INDEX IF NOT EXISTS website_image_collection_mappings_collection_idx ON public.website_image_collection_mappings (collection_id, active);

ALTER TABLE public.media_collections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.media_collection_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.website_image_collection_mappings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS media_collections_admin_select ON public.media_collections;
CREATE POLICY media_collections_admin_select ON public.media_collections FOR SELECT TO authenticated USING (public.is_platform_admin());
DROP POLICY IF EXISTS media_collections_admin_insert ON public.media_collections;
CREATE POLICY media_collections_admin_insert ON public.media_collections FOR INSERT TO authenticated WITH CHECK (public.is_platform_admin() AND created_by = auth.uid() AND updated_by = auth.uid());
DROP POLICY IF EXISTS media_collections_admin_update ON public.media_collections;
CREATE POLICY media_collections_admin_update ON public.media_collections FOR UPDATE TO authenticated USING (public.is_platform_admin()) WITH CHECK (public.is_platform_admin() AND updated_by = auth.uid());
DROP POLICY IF EXISTS media_collections_admin_delete ON public.media_collections;
CREATE POLICY media_collections_admin_delete ON public.media_collections FOR DELETE TO authenticated USING (public.is_platform_admin());

DROP POLICY IF EXISTS media_collection_assets_admin_select ON public.media_collection_assets;
CREATE POLICY media_collection_assets_admin_select ON public.media_collection_assets FOR SELECT TO authenticated USING (public.is_platform_admin());
DROP POLICY IF EXISTS media_collection_assets_admin_insert ON public.media_collection_assets;
CREATE POLICY media_collection_assets_admin_insert ON public.media_collection_assets FOR INSERT TO authenticated WITH CHECK (public.is_platform_admin() AND created_by = auth.uid() AND updated_by = auth.uid());
DROP POLICY IF EXISTS media_collection_assets_admin_update ON public.media_collection_assets;
CREATE POLICY media_collection_assets_admin_update ON public.media_collection_assets FOR UPDATE TO authenticated USING (public.is_platform_admin()) WITH CHECK (public.is_platform_admin() AND updated_by = auth.uid());
DROP POLICY IF EXISTS media_collection_assets_admin_delete ON public.media_collection_assets;
CREATE POLICY media_collection_assets_admin_delete ON public.media_collection_assets FOR DELETE TO authenticated USING (public.is_platform_admin());

DROP POLICY IF EXISTS website_image_collection_mappings_admin_select ON public.website_image_collection_mappings;
CREATE POLICY website_image_collection_mappings_admin_select ON public.website_image_collection_mappings FOR SELECT TO authenticated USING (public.is_platform_admin());
DROP POLICY IF EXISTS website_image_collection_mappings_admin_insert ON public.website_image_collection_mappings;
CREATE POLICY website_image_collection_mappings_admin_insert ON public.website_image_collection_mappings FOR INSERT TO authenticated WITH CHECK (public.is_platform_admin() AND updated_by = auth.uid());
DROP POLICY IF EXISTS website_image_collection_mappings_admin_update ON public.website_image_collection_mappings;
CREATE POLICY website_image_collection_mappings_admin_update ON public.website_image_collection_mappings FOR UPDATE TO authenticated USING (public.is_platform_admin()) WITH CHECK (public.is_platform_admin() AND updated_by = auth.uid());
DROP POLICY IF EXISTS website_image_collection_mappings_admin_delete ON public.website_image_collection_mappings;
CREATE POLICY website_image_collection_mappings_admin_delete ON public.website_image_collection_mappings FOR DELETE TO authenticated USING (public.is_platform_admin());

REVOKE ALL ON TABLE public.media_collections, public.media_collection_assets, public.website_image_collection_mappings FROM anon, authenticated;
GRANT SELECT ON TABLE public.media_collections, public.media_collection_assets, public.website_image_collection_mappings TO authenticated;
GRANT ALL ON TABLE public.media_collections, public.media_collection_assets, public.website_image_collection_mappings TO service_role;

COMMENT ON TABLE public.media_collections IS 'Ordered, reusable public website image collections; delivery is resolved and signed by app-api.';
COMMENT ON TABLE public.media_collection_assets IS 'Ordered members of media collections; only active published public media is delivered.';
COMMENT ON TABLE public.website_image_collection_mappings IS 'Optional collection rotation per public website image slot; legacy assignments remain independent.';

COMMIT;
