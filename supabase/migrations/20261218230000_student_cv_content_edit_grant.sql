begin;

-- Allow an authenticated student to save the content of their own CV draft.
-- The existing owner-only, active-student RLS UPDATE policy remains authoritative.
grant update (content) on public.student_cv_documents to authenticated;

commit;
