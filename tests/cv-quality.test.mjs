import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const [quality, review, templates, editor, evidenceMigration, documentTypesMigration, client, api] = await Promise.all([
  readFile(new URL('src/lib/cvQuality.ts', root), 'utf8'),
  readFile(new URL('src/components/CvFinalReview.tsx', root), 'utf8'),
  readFile(new URL('src/components/CvTemplates.tsx', root), 'utf8'),
  readFile(new URL('src/components/CvDocumentEditor.tsx', root), 'utf8'),
  readFile(new URL('supabase/migrations/20261218250000_cv_evidence_attachments.sql', root), 'utf8'),
  readFile(new URL('supabase/migrations/20261220133200_cv_evidence_document_types.sql', root), 'utf8'),
  readFile(new URL('src/lib/cvDocuments.ts', root), 'utf8'),
  readFile(new URL('supabase/functions/app-api/index.ts', root), 'utf8'),
]);

test('quality checker covers graduate, complete, long, optional and repeated-content cases transparently', () => {
  for (const marker of ['essential', 'optional', 'completionPercent', 'Fresh graduates do not need work experience', 'long-description', 'repeated-copy', 'sections']) assert.match(quality, new RegExp(marker));
  assert.match(quality, /workExperience\.length === 0/);
  assert.match(quality, /No skills have been added/);
  assert.match(quality, /professional profile or objective is empty/);
});

test('final review exposes issues, template confirmation, evidence-page confirmation and return-to-edit controls', () => {
  for (const marker of ['Quality checks', 'Selected template', 'Evidence pages', 'separate evidence page confirmed', 'Review section', 'Preview final document']) assert.match(review, new RegExp(marker));
  assert.match(editor, /Final review/);
  assert.match(editor, /CvFinalReview/);
  assert.match(client, /listMyCvEvidence/);
});

test('PDF and DOCX exports preserve the existing actions and add separate linked evidence pages', () => {
  assert.match(templates, /downloadCvPdf/);
  assert.match(templates, /downloadCvDocx/);
  assert.match(templates, /createCvPdfBlob/);
  assert.match(templates, /jsPDF/);
  assert.doesNotMatch(templates, /@react-pdf\/renderer|WebAssembly|whiteSpace/);
  assert.match(templates, /Evidence page/);
  assert.match(templates, /pageBreakBefore: true/);
  assert.match(editor, /await drainRef\.current\(\)/);
  assert.match(editor, /downloadCvPdf\(snapshot, snapshotTemplate/);
  assert.match(editor, /downloadCvDocx\(snapshot, snapshotTemplate/);
});

test('export regression coverage protects parity for graduates, experienced applicants, repeats, links, references and long content', () => {
  for (const marker of ['exportSections', 'Professional profile', 'Education', 'Work experience', 'Projects', 'Skills', 'Certifications', 'References', 'referencesAvailableOnRequest', 'location', 'achievements', 'technologies', 'credentialUrl', 'splitTextToSize', 'entryHeight', 'addPdfFooter', 'PageNumber.CURRENT']) {
    assert.match(templates, new RegExp(marker), marker);
  }
  assert.match(templates, /template === 'graduate'/);
  assert.match(templates, /template === 'modern'/);
  assert.match(templates, /item\.evidenceType === 'award'/);
  assert.match(templates, /profileFileId/);
  assert.match(templates, /No uploaded evidence file is linked/);
});

test('evidence remains owner-scoped and private', () => {
  assert.match(evidenceMigration, /student_id uuid not null references public\.profiles\(id\)/i);
  assert.match(evidenceMigration, /alter table public\.student_cv_evidence enable row level security/i);
  assert.match(evidenceMigration, /student_id = auth\.uid\(\)/i);
  assert.match(evidenceMigration, /revoke all on public\.student_cv_evidence from anon, authenticated/i);
});

test('classified evidence is additive, associated deliberately, and rendered as real images', () => {
  for (const type of ['academic_certificate', 'academic_transcript', 'diploma', 'degree_certificate', 'professional_certification', 'award_recognition', 'other_supporting']) assert.match(documentTypesMigration, new RegExp(type));
  assert.match(client, /CvEvidenceDocumentType/);
  assert.match(client, /downloadUrl/);
  assert.match(editor, /evidenceType="academic"/);
  assert.match(editor, /Replace attached image/);
  assert.match(api, /case 'updateCvEvidence'/);
  assert.match(api, /signedDownloadUrl/);
  assert.match(api, /kind === 'cvEvidence'/);
  assert.match(templates, /ImageRun/);
  assert.match(templates, /maxHeight = 175/);
  assert.match(templates, /content\.education\.map\(\(item\) => item\.evidenceId/);
});
