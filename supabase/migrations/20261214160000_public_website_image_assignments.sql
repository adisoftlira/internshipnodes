BEGIN;

CREATE TABLE IF NOT EXISTS public.website_image_assignments (
  slot_key text PRIMARY KEY CHECK (
    slot_key IN (
      'home.hero',
      'home.student-opportunities',
      'home.institution-partnerships',
      'home.employer-partnerships'
    )
    OR slot_key ~ '^(placement|institution|organization|template):[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
  ),
  media_asset_id uuid NOT NULL REFERENCES public.media_assets(id) ON DELETE RESTRICT,
  alt_text text NOT NULL CHECK (char_length(alt_text) BETWEEN 1 AND 500),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  updated_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz,
  CHECK ((status = 'published' AND published_at IS NOT NULL) OR (status = 'draft' AND published_at IS NULL))
);

CREATE INDEX IF NOT EXISTS website_image_assignments_asset_idx
  ON public.website_image_assignments (media_asset_id);
CREATE INDEX IF NOT EXISTS website_image_assignments_status_idx
  ON public.website_image_assignments (status, slot_key);

ALTER TABLE public.website_image_assignments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS website_image_assignments_admin_select ON public.website_image_assignments;
CREATE POLICY website_image_assignments_admin_select ON public.website_image_assignments
  FOR SELECT TO authenticated USING (public.is_platform_admin());
DROP POLICY IF EXISTS website_image_assignments_admin_insert ON public.website_image_assignments;
CREATE POLICY website_image_assignments_admin_insert ON public.website_image_assignments
  FOR INSERT TO authenticated WITH CHECK (public.is_platform_admin() AND updated_by = auth.uid());
DROP POLICY IF EXISTS website_image_assignments_admin_update ON public.website_image_assignments;
CREATE POLICY website_image_assignments_admin_update ON public.website_image_assignments
  FOR UPDATE TO authenticated USING (public.is_platform_admin()) WITH CHECK (public.is_platform_admin() AND updated_by = auth.uid());
DROP POLICY IF EXISTS website_image_assignments_admin_delete ON public.website_image_assignments;
CREATE POLICY website_image_assignments_admin_delete ON public.website_image_assignments
  FOR DELETE TO authenticated USING (public.is_platform_admin());

COMMENT ON TABLE public.website_image_assignments IS 'Explicit public website image placements referencing approved assets in the private media library; delivery is resolved server-side.';
COMMENT ON COLUMN public.website_image_assignments.slot_key IS 'Allowlisted homepage slots or UUID-scoped public placement, institution, organization, and template slots.';

CREATE OR REPLACE VIEW public.public_internship_listings WITH (security_invoker = true) AS
  SELECT l.id, l.title, l.role, l.discipline, l.town, l.district, l.region,
         l.slots_available, l.support, l.stipend, l.duration_weeks,
         l.application_deadline, l.expected_start_date, l.expected_end_date,
         l.supervisor_name, l.description, l.requirements,
         l.application_instructions, l.featured, l.published_at,
         o.name AS organization_name, l.institution_id, i.name AS institution_name,
         o.id AS organization_id
  FROM public.internship_listings l
  JOIN public.organizations o ON o.id = l.organization_id
  LEFT JOIN public.institutions i ON i.id = l.institution_id AND i.status = 'verified'
  WHERE l.status = 'published' AND o.status = 'verified';

COMMIT;
