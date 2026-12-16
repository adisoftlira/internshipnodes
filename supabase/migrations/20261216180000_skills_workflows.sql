BEGIN;

-- Extend the existing skills portfolio without replacing or rewriting student rows.
ALTER TABLE public.student_skills
  ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT 'Professional skills',
  ADD COLUMN IF NOT EXISTS description text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS evidence_url text,
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'selfReported',
  ADD COLUMN IF NOT EXISTS submitted_placement_id uuid REFERENCES public.placements(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS submitted_at timestamptz,
  ADD COLUMN IF NOT EXISTS review_feedback text,
  ADD COLUMN IF NOT EXISTS reviewed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reviewed_at timestamptz;

ALTER TABLE public.student_skills
  ADD CONSTRAINT student_skills_category_length_check CHECK (length(btrim(category)) BETWEEN 2 AND 80),
  ADD CONSTRAINT student_skills_description_length_check CHECK (length(description) <= 4000),
  ADD CONSTRAINT student_skills_status_check CHECK (status IN ('selfReported', 'submittedForAssessment', 'assessed', 'endorsed', 'changesRequested')),
  ADD CONSTRAINT student_skills_evidence_url_check CHECK (evidence_url IS NULL OR evidence_url ~ '^https://[^[:space:]]+$');

CREATE INDEX IF NOT EXISTS student_skills_submission_idx
  ON public.student_skills (status, submitted_placement_id, updated_at DESC);

-- Direct student writes may edit only self-reported content and submit it for a
-- real active placement. Review fields and reviewed statuses are server-owned.
CREATE OR REPLACE FUNCTION public.guard_student_skill_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF auth.role() = 'service_role' THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.student_id IS DISTINCT FROM auth.uid()
      OR NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'student' AND p.status = 'active')
      OR NEW.status <> 'selfReported'
      OR NEW.submitted_placement_id IS NOT NULL
      OR NEW.submitted_at IS NOT NULL
      OR NEW.review_feedback IS NOT NULL
      OR NEW.reviewed_by IS NOT NULL
      OR NEW.reviewed_at IS NOT NULL THEN
      RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Students may create only their own self-reported skills';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.student_id IS DISTINCT FROM OLD.student_id
    OR NEW.skill_key IS DISTINCT FROM OLD.skill_key
    OR NEW.review_feedback IS DISTINCT FROM OLD.review_feedback
    OR NEW.reviewed_by IS DISTINCT FROM OLD.reviewed_by
    OR NEW.reviewed_at IS DISTINCT FROM OLD.reviewed_at
    OR OLD.student_id IS DISTINCT FROM auth.uid()
    OR NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'student' AND p.status = 'active') THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Skill assessment fields are server-managed';
  END IF;

  IF (OLD.status = 'selfReported' AND NEW.status NOT IN ('selfReported', 'submittedForAssessment'))
    OR (OLD.status = 'changesRequested' AND NEW.status NOT IN ('changesRequested', 'submittedForAssessment'))
    OR OLD.status NOT IN ('selfReported', 'changesRequested') THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'This skill is not editable in its current assessment state';
  END IF;

  IF NEW.status = 'submittedForAssessment' AND NOT EXISTS (
    SELECT 1 FROM public.placements p
    WHERE p.id = NEW.submitted_placement_id
      AND p.student_id = NEW.student_id
      AND p.status = 'active'
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'A skill may be submitted only for the student’s active placement';
  END IF;

  IF OLD.status IN ('selfReported', 'changesRequested') AND NEW.status = 'submittedForAssessment' THEN
    NEW.submitted_at := now();
  ELSIF NEW.submitted_at IS DISTINCT FROM OLD.submitted_at THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Submission timestamps are server-managed';
  END IF;

  IF NEW.status <> 'submittedForAssessment' AND NEW.submitted_placement_id IS DISTINCT FROM OLD.submitted_placement_id THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'A placement may be selected only when submitting a skill';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS student_skills_field_guard ON public.student_skills;
CREATE TRIGGER student_skills_field_guard
  BEFORE INSERT OR UPDATE ON public.student_skills
  FOR EACH ROW EXECUTE FUNCTION public.guard_student_skill_mutation();

-- A host can see a student's skills only through a placement assigned to that
-- exact supervisor and organization. Coordinators remain institution-scoped.
DROP POLICY IF EXISTS skills_student_delete ON public.student_skills;
CREATE POLICY skills_student_delete ON public.student_skills FOR DELETE TO authenticated USING (
  student_id = auth.uid()
  AND public.is_active_user()
  AND status = 'selfReported'
  AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'student' AND p.status = 'active')
);

DROP POLICY IF EXISTS skills_student_select ON public.student_skills;
CREATE POLICY skills_student_select ON public.student_skills FOR SELECT TO authenticated USING (
  (student_id = auth.uid() AND public.is_active_user())
  OR public.is_platform_admin()
  OR EXISTS (
    SELECT 1 FROM public.placements pl
    JOIN public.profiles h ON h.id = auth.uid()
    JOIN public.organizations o ON o.id = h.organization_id AND o.status = 'verified'
    WHERE pl.student_id = student_skills.student_id
      AND pl.supervisor_id = h.id
      AND pl.organization_id = h.organization_id
      AND pl.status IN ('active', 'completed')
      AND student_skills.status = 'submittedForAssessment'
      AND student_skills.submitted_placement_id = pl.id
      AND h.role = 'hostSupervisor'
      AND h.status = 'active'
  )
  OR EXISTS (
    SELECT 1 FROM public.placements pl
    JOIN public.profiles c ON c.id = auth.uid()
    JOIN public.institutions i ON i.id = c.institution_id AND i.status = 'verified'
    WHERE pl.student_id = student_skills.student_id
      AND pl.institution_id = c.institution_id
      AND pl.status IN ('active', 'completed')
      AND c.role = 'universityCoordinator'
      AND c.status = 'active'
  )
);

DROP POLICY IF EXISTS endorsements_supervisor_insert ON public.skill_endorsements;
CREATE POLICY endorsements_supervisor_insert ON public.skill_endorsements FOR INSERT TO authenticated WITH CHECK (
  supervisor_id = auth.uid()
  AND student_id <> auth.uid()
  AND EXISTS (
    SELECT 1 FROM public.placements pl
    JOIN public.profiles h ON h.id = auth.uid()
    JOIN public.organizations o ON o.id = h.organization_id AND o.status = 'verified'
    JOIN public.student_skills s ON s.id = skill_endorsements.skill_id AND s.student_id = skill_endorsements.student_id
    WHERE pl.id = skill_endorsements.placement_id
      AND pl.student_id = skill_endorsements.student_id
      AND pl.supervisor_id = h.id
      AND pl.organization_id = h.organization_id
      AND pl.status IN ('active', 'completed')
      AND h.role = 'hostSupervisor'
      AND h.status = 'active'
      AND s.status = 'submittedForAssessment'
      AND s.submitted_placement_id = pl.id
  )
);

-- All endorsement writes now pass through host_review_student_skill so the
-- assessment state, endorsement, audit entry, and notice commit together.
REVOKE INSERT ON TABLE public.skill_endorsements FROM authenticated;
GRANT INSERT ON TABLE public.skill_endorsements TO service_role;

DROP POLICY IF EXISTS endorsements_related_select ON public.skill_endorsements;
CREATE POLICY endorsements_related_select ON public.skill_endorsements FOR SELECT TO authenticated USING (
  (student_id = auth.uid() AND public.is_active_user())
  OR public.is_platform_admin()
  OR (supervisor_id = auth.uid() AND EXISTS (
    SELECT 1 FROM public.placements pl
    JOIN public.profiles h ON h.id = auth.uid()
    JOIN public.organizations o ON o.id = h.organization_id AND o.status = 'verified'
    WHERE pl.id = skill_endorsements.placement_id
      AND pl.student_id = skill_endorsements.student_id
      AND pl.supervisor_id = h.id
      AND pl.organization_id = h.organization_id
      AND pl.status IN ('active', 'completed')
      AND h.role = 'hostSupervisor'
      AND h.status = 'active'
  ))
  OR EXISTS (
    SELECT 1 FROM public.placements pl
    JOIN public.profiles c ON c.id = auth.uid()
    JOIN public.institutions i ON i.id = c.institution_id AND i.status = 'verified'
    WHERE pl.id = skill_endorsements.placement_id
      AND pl.student_id = skill_endorsements.student_id
      AND pl.institution_id = c.institution_id
      AND c.role = 'universityCoordinator'
      AND c.status = 'active'
  )
);

CREATE OR REPLACE FUNCTION public.host_review_student_skill(
  p_actor uuid,
  p_skill_id uuid,
  p_placement_id uuid,
  p_status text,
  p_note text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_skill public.student_skills%ROWTYPE;
  v_placement public.placements%ROWTYPE;
  v_actor public.profiles%ROWTYPE;
  v_endorsement_id uuid;
  v_notification_id uuid;
  v_preferences public.notification_preferences%ROWTYPE;
  v_event text;
  v_note text := nullif(left(btrim(coalesce(p_note, '')), 2000), '');
BEGIN
  SELECT * INTO v_actor FROM public.profiles WHERE id = p_actor AND role = 'hostSupervisor' AND status = 'active';
  IF NOT FOUND OR v_actor.organization_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Active host supervisor required';
  END IF;
  IF p_status NOT IN ('assessed', 'endorsed', 'changesRequested') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid skill assessment decision';
  END IF;
  IF p_status IN ('changesRequested', 'endorsed') AND v_note IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'An observation or feedback note is required for this decision';
  END IF;
  SELECT * INTO v_placement FROM public.placements WHERE id = p_placement_id FOR UPDATE;
  IF NOT FOUND OR v_placement.supervisor_id <> p_actor OR v_placement.organization_id <> v_actor.organization_id
    OR v_placement.status NOT IN ('active', 'completed') THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'This is not a current or completed placement assigned to this supervisor and organisation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.organizations WHERE id = v_actor.organization_id AND status = 'verified') THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'A verified host organisation is required';
  END IF;
  SELECT * INTO v_skill FROM public.student_skills WHERE id = p_skill_id FOR UPDATE;
  IF NOT FOUND OR v_skill.student_id = p_actor OR v_skill.student_id <> v_placement.student_id OR v_skill.status <> 'submittedForAssessment'
    OR v_skill.submitted_placement_id <> p_placement_id THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'This skill was not submitted for your assigned placement';
  END IF;

  IF p_status = 'endorsed' THEN
    INSERT INTO public.skill_endorsements (skill_id, placement_id, student_id, supervisor_id, note)
    VALUES (p_skill_id, p_placement_id, v_skill.student_id, p_actor, v_note)
    RETURNING id INTO v_endorsement_id;
  END IF;
  UPDATE public.student_skills SET status = p_status, review_feedback = v_note, reviewed_by = p_actor, reviewed_at = now()
    WHERE id = p_skill_id AND status = 'submittedForAssessment';
  INSERT INTO public.audit_logs (actor_id, action, target_type, target_id, before_data, after_data, metadata, institution_id)
  VALUES (p_actor, 'student_skill_reviewed', 'student_skill', p_skill_id,
    jsonb_build_object('status', 'submittedForAssessment'), jsonb_build_object('status', p_status, 'feedback', v_note),
    jsonb_build_object('placement_id', p_placement_id, 'student_id', v_skill.student_id), v_placement.institution_id);

  v_event := 'skill_' || p_status;
  SELECT * INTO v_preferences FROM public.notification_preferences WHERE profile_id = v_skill.student_id;
  IF NOT FOUND OR (coalesce(v_preferences.in_app_enabled, true) AND coalesce(v_preferences.event_preferences ->> v_event, 'true') <> 'false') THEN
    INSERT INTO public.notifications (recipient_id, type, title, message, href, dedupe_key)
    VALUES (v_skill.student_id, v_event,
      CASE WHEN p_status = 'endorsed' THEN 'Skill endorsed by your supervisor' WHEN p_status = 'changesRequested' THEN 'Your supervisor requested a skill update' ELSE 'Skill assessed by your supervisor' END,
      CASE WHEN p_status = 'endorsed' THEN v_skill.name || ' was endorsed based on observation during your placement. This is not a professional certification.'
        WHEN p_status = 'changesRequested' THEN coalesce(v_note, 'Your supervisor requested an update to this skill.')
        ELSE v_skill.name || ' was assessed based on your internship placement.' END,
      '/skills', 'skill-review:' || p_skill_id::text || ':' || p_status)
    ON CONFLICT (recipient_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING
    RETURNING id INTO v_notification_id;
    IF v_notification_id IS NOT NULL THEN
      INSERT INTO public.notification_deliveries (notification_id, recipient_id, channel, status, attempt_count, delivered_at)
      VALUES (v_notification_id, v_skill.student_id, 'in_app', 'delivered', 1, now())
      ON CONFLICT (notification_id, channel) DO NOTHING;
    END IF;
  END IF;
  RETURN jsonb_build_object('id', p_skill_id, 'status', p_status, 'endorsementId', v_endorsement_id, 'studentId', v_skill.student_id);
END;
$$;

REVOKE ALL ON FUNCTION public.host_review_student_skill(uuid, uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.host_review_student_skill(uuid, uuid, uuid, text, text) TO service_role;

COMMIT;
