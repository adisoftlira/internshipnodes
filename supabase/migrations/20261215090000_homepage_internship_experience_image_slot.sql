BEGIN;

ALTER TABLE public.website_image_assignments
  DROP CONSTRAINT IF EXISTS website_image_assignments_slot_key_check;

ALTER TABLE public.website_image_assignments
  ADD CONSTRAINT website_image_assignments_slot_key_check CHECK (
    slot_key IN (
      'home.hero',
      'home.student-opportunities',
      'home.institution-partnerships',
      'home.employer-partnerships',
      'home.internship-experience'
    )
    OR slot_key ~ '^(placement|institution|organization|template):[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
  );

COMMIT;
