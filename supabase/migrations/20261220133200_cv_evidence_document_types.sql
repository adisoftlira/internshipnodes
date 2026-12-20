begin;

alter table public.student_cv_evidence
  add column if not exists document_type text;

alter table public.student_cv_evidence
  drop constraint if exists student_cv_evidence_document_type_check;

alter table public.student_cv_evidence
  add constraint student_cv_evidence_document_type_check check (
    document_type is null or document_type in (
      'academic_certificate', 'academic_transcript', 'diploma',
      'degree_certificate', 'professional_certification',
      'award_recognition', 'other_supporting'
    )
  );

create index if not exists student_cv_evidence_document_type_idx
  on public.student_cv_evidence(student_id, document_type, updated_at desc);

commit;
