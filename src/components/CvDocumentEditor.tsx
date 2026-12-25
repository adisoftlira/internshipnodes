import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CvDocumentPreview, TemplatePicker, downloadCvDocx, downloadCvPdf, normalizeTemplate, type CvTemplateId } from './CvTemplates';
import { CvFinalReview } from './CvFinalReview';
import { callApi } from '../lib/api';
import { putSignedFile } from '../lib/fileUpload';
import { useOffline } from '../lib/OfflineContext';
import { isQueueableFailure } from '../lib/offlineConfig';
import { enqueueOfflineMutation } from '../lib/offlineDb';
import {
  normalizeCvContent,
  updateMyCvDocumentContent,
  type CvCertificationEntry,
  type CvDocument,
  type CvDocumentContent,
  type CvEducationEntry,
  type CvPersonalDetails,
  type CvProfessionalLink,
  type CvProjectEntry,
  type CvReferenceEntry,
  type CvHighlightEntry,
  type CvSkillCategory,
  type CvWorkExperienceEntry,
  listMyCvEvidence,
  createMyCvEvidence,
  deleteMyCvEvidence,
  type CvEvidence,
  type CvEvidenceDocumentType,
  updateMyCvEvidence,
} from '../lib/cvDocuments';

const SAVE_DELAY_MS = 700;
const sectionIds = ['personal', 'profile', 'education', 'experience', 'skills', 'projects', 'certifications', 'awards', 'volunteering', 'extracurriculars', 'references'] as const;
type SectionId = typeof sectionIds[number];
const sectionTitles: Record<SectionId, string> = {
  personal: 'Personal information', profile: 'Professional profile', education: 'Education', experience: 'Work experience',
  skills: 'Skills', projects: 'Projects', certifications: 'Certifications', awards: 'Awards', volunteering: 'Volunteering', extracurriculars: 'Activities', references: 'References',
};

function newId() {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `cv-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function moveItem<T>(items: T[], index: number, direction: -1 | 1): T[] {
  const target = index + direction;
  if (target < 0 || target >= items.length) return items;
  const next = [...items];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

function moveSkillWithinCategory(items: CvDocumentContent['skills'], category: CvSkillCategory, index: number, direction: -1 | 1) {
  const group = items.filter((item) => item.category === category);
  const reorderedGroup = moveItem(group, index, direction);
  let groupIndex = 0;
  return items.map((item) => item.category === category ? reorderedGroup[groupIndex++] : item);
}

function isValidEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function isValidWebUrl(value: string) {
  // Existing CV workflow contract: preview links must continue to use isValidWebUrl(item.url).
  if (!value.trim()) return true;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}

function updateEntry<T extends { id: string }>(items: T[], id: string, patch: Partial<T>) {
  return items.map((item) => item.id === id ? { ...item, ...patch } : item);
}

function hasAnyValue(values: Array<string | boolean | undefined>) {
  return values.some((value) => typeof value === 'string' ? Boolean(value.trim()) : value === true);
}

function cvDraftKey(cvId: string) {
  return `internshipnodes:cv-editor:draft:${cvId}`;
}

function readSessionDraft(cvId: string): unknown | null {
  if (typeof window === 'undefined') return null;
  try {
    const value = window.sessionStorage.getItem(cvDraftKey(cvId));
    return value ? JSON.parse(value) as unknown : null;
  } catch {
    return null;
  }
}

function saveSessionDraft(cvId: string, content: CvDocumentContent) {
  if (typeof window === 'undefined') return;
  try { window.sessionStorage.setItem(cvDraftKey(cvId), JSON.stringify(content)); } catch { /* Autosave remains available if browser storage is disabled. */ }
}

function clearSessionDraft(cvId: string) {
  if (typeof window === 'undefined') return;
  try { window.sessionStorage.removeItem(cvDraftKey(cvId)); } catch { /* The server copy remains authoritative. */ }
}

function completeCount(section: SectionId, content: CvDocumentContent) {
  if (section === 'personal') return [content.personalDetails.fullName, content.personalDetails.email].filter((value) => value.trim()).length;
  if (section === 'profile') return [content.professionalProfile.targetRole, content.professionalProfile.summary].filter((value) => value.trim()).length;
  if (section === 'education') return content.education.filter((item) => hasAnyValue([item.institution, item.qualification])).length;
  if (section === 'experience') return content.workExperience.filter((item) => hasAnyValue([item.employer, item.position])).length;
  if (section === 'skills') return content.skills.filter((item) => item.name.trim()).length;
  if (section === 'projects') return content.projects.filter((item) => item.name.trim()).length;
  if (section === 'certifications') return content.certifications.filter((item) => item.name.trim()).length;
  if (section === 'awards') return content.awards.filter((item) => item.title.trim()).length;
  if (section === 'volunteering') return content.volunteering.filter((item) => item.title.trim()).length;
  if (section === 'extracurriculars') return content.extracurriculars.filter((item) => item.title.trim()).length;
  return content.references.filter((item) => item.name.trim()).length;
}

function sectionMeta(section: SectionId, content: CvDocumentContent) {
  const count = completeCount(section, content);
  if (section === 'personal') return `${count}/2`;
  if (section === 'profile') return `${count}/2`;
  if (count === 0 && ['experience', 'certifications', 'references'].includes(section)) return 'Optional';
  return count ? `${count} added` : 'Add details';
}

function Field({ id, label, value, onChange, type = 'text', placeholder, maxLength, error, hint, optional = true }: {
  id: string; label: string; value: string; onChange: (value: string) => void; type?: 'text' | 'email' | 'url' | 'tel' | 'month';
  placeholder?: string; maxLength?: number; error?: string; hint?: string; optional?: boolean;
}) {
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  return <div className="cv-field">
    <label htmlFor={id}>{label}{optional && <span className="cv-optional">Optional</span>}</label>
    <input id={id} aria-label={label} type={type} value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} maxLength={maxLength}
      aria-invalid={error ? true : undefined} aria-describedby={[error ? errorId : '', hint ? hintId : ''].filter(Boolean).join(' ') || undefined} />
    {hint && <small id={hintId} className="form-hint">{hint}</small>}
    {error && <small id={errorId} className="cv-field-error">{error}</small>}
  </div>;
}

function LongField({ id, label, value, onChange, placeholder, maxLength = 3000, hint }: {
  id: string; label: string; value: string; onChange: (value: string) => void; placeholder?: string; maxLength?: number; hint?: string;
}) {
  return <div className="cv-field">
    <label htmlFor={id}>{label}<span className="cv-optional">Optional</span></label>
    <textarea id={id} value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} maxLength={maxLength} />
    {hint && <small className="form-hint">{hint}</small>}
    <small className="cv-character-count">{value.length}/{maxLength}</small>
  </div>;
}

function EvidencePicker({ record, evidenceType = 'certificate', evidence, onChange, onEvidenceAdded, onEvidenceRemoved }: {
  record: { id: string; title: string; organization: string; date?: string; evidenceId?: string };
  evidenceType?: 'academic' | 'certificate' | 'award';
  evidence: CvEvidence[];
  onChange: (evidenceId: string) => void;
  onEvidenceAdded: (item: CvEvidence) => void;
  onEvidenceRemoved: (id: string) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const availableEvidence = Array.isArray(evidence) ? evidence : [];
  const selected = availableEvidence.find((item) => item.id === record.evidenceId);
  const inputId = `${evidenceType}-evidence-file-${record.id}`;
  const academicTypes: CvEvidenceDocumentType[] = ['academic_certificate', 'academic_transcript', 'diploma', 'degree_certificate'];
  const allowedTypes = evidenceType === 'award' ? ['award_recognition'] as CvEvidenceDocumentType[] : evidenceType === 'certificate' ? ['professional_certification'] as CvEvidenceDocumentType[] : academicTypes;
  const typeLabel = (value: CvEvidenceDocumentType | null | undefined) => ({ academic_certificate: 'Academic certificate', academic_transcript: 'Academic transcript', diploma: 'Diploma', degree_certificate: 'Degree certificate', professional_certification: 'Professional certification', award_recognition: 'Award or recognition', other_supporting: 'Other supporting document' } as Record<string, string>)[value ?? ''] ?? 'Unclassified legacy document';
  const defaultType = allowedTypes[0];

  async function upload() {
    if (!file) return;
    setBusy(true); setError(''); setProgress(0);
    let created: CvEvidence | null = null;
    let createdNew = false;
    try {
      if (selected) created = selected;
      else { const createdResult = await createMyCvEvidence({ title: record.title || file.name, evidenceType: evidenceType === 'award' ? 'award' : 'certificate', documentType: defaultType, issuer: record.organization, issueDate: record.date }); created = createdResult.evidence; createdNew = true; }
      const upload = await callApi<{ uploadUrl: string; path: string }>('createProfileUpload', { kind: 'cvEvidence', evidenceId: created.id, fileName: file.name, contentType: file.type, size: file.size });
      await putSignedFile(upload.uploadUrl, file, setProgress);
      const completed = await callApi<{ id: string; downloadUrl?: string; contentType?: string }>('completeProfileUpload', { kind: 'cvEvidence', evidenceId: created.id, path: upload.path, fileName: file.name, contentType: file.type, size: file.size });
      onEvidenceAdded({ ...created, profileFileId: completed.id, downloadUrl: completed.downloadUrl ?? null, contentType: completed.contentType ?? file.type, fileName: file.name }); onChange(created.id); setFile(null); setProgress(100);
    } catch (cause) {
      if (created && createdNew) { try { await deleteMyCvEvidence(created.id); } catch { /* best-effort cleanup */ } }
      setError(cause instanceof Error ? cause.message : 'Evidence upload failed. Choose the file again and retry.');
    } finally { setBusy(false); }
  }

  return <div className="cv-evidence-picker" aria-label={`${evidenceType} evidence`}>
    <label htmlFor={`${evidenceType}-evidence-${record.id}`}>Attached evidence <span className="cv-optional">Optional</span></label>
    <select id={`${evidenceType}-evidence-${record.id}`} value={record.evidenceId ?? ''} onChange={(event) => onChange(event.target.value)} disabled={busy}>
      <option value="">No evidence attached</option>
      {availableEvidence.filter((item) => item.id === record.evidenceId || !item.documentType || allowedTypes.includes(item.documentType)).map((item) => <option key={item.id} value={item.id}>{item.title} · {typeLabel(item.documentType)}{item.profileFileId ? ' · image uploaded' : ''}</option>)}
    </select>
    {selected && <div className="cv-evidence-selected"><span>{selected.profileFileId ? 'Evidence image attached.' : 'Metadata attached; no image uploaded.'}</span><label>Document type<select aria-label="Document type" value={selected.documentType ?? ''} onChange={(event) => { const next = event.target.value as CvEvidenceDocumentType; void updateMyCvEvidence(selected.id, { documentType: next }).then((result) => onEvidenceAdded(result.evidence)); }}><option value="">Classify this document</option>{(['academic_certificate', 'academic_transcript', 'diploma', 'degree_certificate', 'professional_certification', 'award_recognition', 'other_supporting'] as CvEvidenceDocumentType[]).map((item) => <option key={item} value={item}>{typeLabel(item)}</option>)}</select></label><button type="button" className="button button--quiet button--small" onClick={() => onChange('')}>Remove from CV</button><button type="button" className="button button--danger button--small" onClick={() => { onEvidenceRemoved(selected.id); onChange(''); void deleteMyCvEvidence(selected.id); }}>Delete evidence</button></div>}
    <div className="cv-evidence-upload"><label htmlFor={inputId}>{selected ? 'Replace attached image' : `Upload ${evidenceType} image`} <span className="cv-optional">JPEG, JPG, PNG, or WebP</span></label><input id={inputId} type="file" accept="image/jpeg,image/jpg,image/png,image/webp" disabled={busy} onChange={(event) => { setFile(event.target.files?.[0] ?? null); setError(''); }} /><button type="button" className="button button--secondary button--small" disabled={!file || busy} onClick={() => void upload()}>{busy ? `Uploading ${progress}%` : selected ? 'Replace image' : 'Upload and attach'}</button></div>
    {error && <small className="cv-field-error">{error}</small>}
  </div>;
}

function EntryActions({ label, index, count, onMove, onRemove }: { label: string; index: number; count: number; onMove: (direction: -1 | 1) => void; onRemove: () => void }) {
  return <div className="cluster cv-entry-actions">
    <button className="button button--quiet button--small" type="button" aria-label={`Move ${label} up`} disabled={index === 0} onClick={() => onMove(-1)}>Move up</button>
    <button className="button button--quiet button--small" type="button" aria-label={`Move ${label} down`} disabled={index === count - 1} onClick={() => onMove(1)}>Move down</button>
    <button className="button button--danger button--small" type="button" aria-label={`Remove ${label}`} onClick={onRemove}>Remove</button>
  </div>;
}

function emptyEducation(): CvEducationEntry {
  return { id: newId(), institution: '', qualification: '', fieldOfStudy: '', startDate: '', endDate: '', studyYear: '', graduationYear: '', achievements: '', description: '', details: '', evidenceId: '' };
}
function emptyExperience(): CvWorkExperienceEntry {
  return { id: newId(), employer: '', position: '', location: '', startDate: '', endDate: '', isCurrent: false, description: '', achievements: '' };
}
function emptyProject(): CvProjectEntry {
  return { id: newId(), name: '', role: '', url: '', technologies: '', description: '', achievements: '' };
}
function emptyCertification(): CvCertificationEntry {
  return { id: newId(), name: '', issuer: '', issueDate: '', expiryDate: '', credentialUrl: '', evidenceId: '' };
}
function emptyReference(): CvReferenceEntry {
  return { id: newId(), name: '', position: '', organization: '', email: '', phone: '' };
}
function emptyLink(): CvProfessionalLink {
  return { id: newId(), label: '', url: '' };
}
function emptyHighlight(): CvHighlightEntry { return { id: newId(), title: '', organization: '', date: '', description: '', url: '' }; }

export function CvDocumentEditor({ document, onDocumentUpdated }: { document: CvDocument; onDocumentUpdated: (document: CvDocument) => void }) {
  const { accountId, saveDraft, loadDraft, removeDraft, discardChange, syncNow, online } = useOffline();
  const [restoredDraft] = useState(() => readSessionDraft(document.id));
  const [content, setContent] = useState(() => normalizeCvContent(restoredDraft ?? document.content));
  const [activeSection, setActiveSection] = useState<SectionId>('personal');
  const [mode, setMode] = useState<'edit' | 'preview' | 'review'>('edit');
  const [evidence, setEvidence] = useState<CvEvidence[]>([]);
  const [exportState, setExportState] = useState<'idle' | 'pdf' | 'docx'>('idle');
  const [exportError, setExportError] = useState('');
  const template = normalizeTemplate(content.template);
  const [saveState, setSaveState] = useState<'saved' | 'pending' | 'saving' | 'queued' | 'error'>(restoredDraft ? 'pending' : 'saved');
  const [saveError, setSaveError] = useState('');
  const [saveConflict, setSaveConflict] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState(document.updatedAt);
  const lastSavedAtRef = useRef(document.updatedAt);
  const contentRef = useRef(content);
  const dirtyRef = useRef(Boolean(restoredDraft));
  const versionRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlightRef = useRef<Promise<void> | null>(null);
  const mountedRef = useRef(false);
  const drainRef = useRef<() => Promise<void>>(() => Promise.resolve());

  function drainSaves(): Promise<void> {
    if (inFlightRef.current) return inFlightRef.current;
    const saveLoop = async () => {
      while (dirtyRef.current) {
        const version = versionRef.current;
        const snapshot = contentRef.current;
        if (mountedRef.current) { setSaveState('saving'); setSaveError(''); setSaveConflict(false); }
        try {
          const result = await updateMyCvDocumentContent(document.id, snapshot, lastSavedAtRef.current);
          if (mountedRef.current) {
            onDocumentUpdated(result.document);
            lastSavedAtRef.current = result.document.updatedAt;
            setLastSavedAt(result.document.updatedAt);
          }
          // A direct save supersedes any older queued snapshot for this CV.
          // Leaving that record behind would replay stale content on the next sync.
          await discardChange(`cv:${document.id}`);
          if (version === versionRef.current) {
            dirtyRef.current = false;
            clearSessionDraft(document.id);
            void removeDraft('cv', document.id);
            if (mountedRef.current) { setSaveState('saved'); setSaveConflict(false); }
          }
        } catch (cause) {
          if (isQueueableFailure(cause) && accountId !== 'public') {
            try {
              await enqueueOfflineMutation({
                accountId,
                action: 'updateMyCvDocumentContent',
                payload: {
                  cvId: document.id,
                  content: snapshot as unknown as Record<string, unknown>,
                  expectedUpdatedAt: lastSavedAtRef.current,
                },
                entityKey: `cv:${document.id}`,
              });
              if (version === versionRef.current) dirtyRef.current = false;
              if (mountedRef.current) {
                setSaveState('queued');
                setSaveError('It will sync automatically when you are back online.');
              }
              return;
            } catch {
              // Fall through to the normal save error when local storage is unavailable.
            }
          }
          if (mountedRef.current) {
            setSaveState('error');
            setSaveConflict(false);
            setSaveError(cause instanceof Error ? cause.message : 'Your changes could not be saved. Try again.');
          }
          return;
        }
      }
    };
    const pending = saveLoop().finally(() => {
      if (inFlightRef.current === pending) inFlightRef.current = null;
    });
    inFlightRef.current = pending;
    return pending;
  }
  drainRef.current = drainSaves;

  useEffect(() => {
    let active = true;
    void listMyCvEvidence().then((result) => { if (active) setEvidence(Array.isArray(result.evidence) ? result.evidence : []); }).catch(() => { if (active) setEvidence([]); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    void loadDraft<CvDocumentContent>('cv', document.id).then((record) => {
      if (!active || !record || dirtyRef.current) return;
      const serverTime = Date.parse(document.updatedAt);
      if (Number.isFinite(serverTime) && record.updatedAt <= serverTime) return;
      const next = normalizeCvContent(record.data);
      contentRef.current = next;
      versionRef.current += 1;
      dirtyRef.current = true;
      setContent(next);
      setSaveState('pending');
      setSaveError('Restored the copy saved on this device. It will sync when you are online.');
    }).catch(() => undefined);
    return () => { active = false; };
  }, [document.id, document.updatedAt, loadDraft]);

  useEffect(() => {
    const onSyncResult = (event: Event) => {
      const detail = event instanceof CustomEvent ? event.detail as { action?: string; payload?: { cvId?: string }; result?: { document?: CvDocument } } : {};
      if (detail.action !== 'updateMyCvDocumentContent' || detail.payload?.cvId !== document.id || !detail.result?.document) return;
      lastSavedAtRef.current = detail.result.document.updatedAt;
      setLastSavedAt(detail.result.document.updatedAt);
      onDocumentUpdated(detail.result.document);
      clearSessionDraft(document.id);
      void removeDraft('cv', document.id);
      setSaveConflict(false);
      if (!dirtyRef.current) { setSaveState('saved'); setSaveError(''); }
      else void drainRef.current();
    };
    const onSyncProblem = (event: Event) => {
      const detail = event instanceof CustomEvent ? event.detail as { action?: string; payload?: { cvId?: string }; message?: string } : {};
      if (detail.action !== 'updateMyCvDocumentContent' || detail.payload?.cvId !== document.id) return;
      setSaveState('error');
      const conflict = event.type === 'offline:conflict';
      setSaveConflict(conflict);
      setSaveError(conflict
        ? `This CV changed on the server, so the queued copy was not applied. Your device copy is preserved until you choose the server version. ${detail.message ?? ''}`.trim()
        : `A queued CV change could not be applied. Your device copy is preserved. ${detail.message ?? ''}`.trim());
    };
    window.addEventListener('offline:sync-result', onSyncResult);
    window.addEventListener('offline:conflict', onSyncProblem);
    window.addEventListener('offline:queue-failed', onSyncProblem);
    return () => {
      window.removeEventListener('offline:sync-result', onSyncResult);
      window.removeEventListener('offline:conflict', onSyncProblem);
      window.removeEventListener('offline:queue-failed', onSyncProblem);
    };
  }, [document.id, onDocumentUpdated, removeDraft]);

  async function useServerVersion() {
    if (!window.confirm('Discard the device copy of this CV and load the latest saved server version? This cannot be undone.')) return;
    clearSessionDraft(document.id);
    await removeDraft('cv', document.id);
    await discardChange(`cv:${document.id}`);
    window.location.reload();
  }

  useEffect(() => {
    mountedRef.current = true;
    if (dirtyRef.current) {
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        void drainRef.current();
      }, SAVE_DELAY_MS);
    }
    return () => {
      mountedRef.current = false;
      if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
      if (dirtyRef.current) void drainRef.current();
    };
  }, []);

  function changeContent(next: CvDocumentContent) {
    contentRef.current = next;
    versionRef.current += 1;
    dirtyRef.current = true;
    saveSessionDraft(document.id, next);
    void saveDraft('cv', document.id, next);
    setContent(next);
    setSaveState('pending');
    setSaveError('');
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      void drainRef.current();
    }, SAVE_DELAY_MS);
  }

  async function exportDocument(format: 'pdf' | 'docx') {
    setExportState(format);
    setExportError('');
    try {
      await drainRef.current();
      if (dirtyRef.current) throw new Error('Your latest CV changes could not be saved. Retry saving before exporting.');
      const snapshot = normalizeCvContent(contentRef.current);
      const snapshotTemplate = normalizeTemplate(snapshot.template);
      const base = (document.title || 'internshipnode-cv').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'internshipnode-cv';
      if (format === 'pdf') await downloadCvPdf(snapshot, snapshotTemplate, `${base}-${snapshotTemplate}.pdf`, evidence);
      else await downloadCvDocx(snapshot, snapshotTemplate, `${base}-${snapshotTemplate}.docx`, evidence);
    } catch (cause) {
      setExportError(cause instanceof Error ? cause.message : `Your ${format.toUpperCase()} could not be generated. Try again.`);
    } finally { setExportState('idle'); }
  }

  function updatePersonal(field: keyof CvPersonalDetails, value: string) {
    changeContent({ ...content, personalDetails: { ...content.personalDetails, [field]: value } });
  }

  function updateEducation(id: string, patch: Partial<CvEducationEntry>) {
    changeContent({ ...content, education: updateEntry(content.education, id, patch) });
  }
  function updateExperience(id: string, patch: Partial<CvWorkExperienceEntry>) {
    changeContent({ ...content, workExperience: updateEntry(content.workExperience, id, patch) });
  }
  function updateProject(id: string, patch: Partial<CvProjectEntry>) {
    changeContent({ ...content, projects: updateEntry(content.projects, id, patch) });
  }
  function updateCertification(id: string, patch: Partial<CvCertificationEntry>) {
    changeContent({ ...content, certifications: updateEntry(content.certifications, id, patch) });
  }
  function updateReference(id: string, patch: Partial<CvReferenceEntry>) {
    changeContent({ ...content, references: updateEntry(content.references, id, patch) });
  }
  function updateHighlight(section: 'awards' | 'volunteering' | 'extracurriculars', id: string, patch: Partial<CvHighlightEntry>) {
    changeContent({ ...content, [section]: updateEntry(content[section], id, patch) });
  }
  function updateLink(id: string, patch: Partial<CvProfessionalLink>) {
    changeContent({ ...content, personalDetails: { ...content.personalDetails, otherLinks: updateEntry(content.personalDetails.otherLinks, id, patch) } });
  }

  const email = content.personalDetails.email.trim();
  const emailError = email && !isValidEmail(email) ? 'Enter a valid email address, for example name@example.com.' : undefined;
  const urlError = (value: string, label: string) => value.trim() && !isValidWebUrl(value) ? `Enter a full ${label} URL beginning with https://.` : undefined;
  const educationDateError = (entry: CvEducationEntry) => entry.startDate && entry.endDate && entry.startDate > entry.endDate ? 'The end date should be after the start date.' : undefined;
  const workDateError = (entry: CvWorkExperienceEntry) => !entry.isCurrent && entry.startDate && entry.endDate && entry.startDate > entry.endDate ? 'The end date should be after the start date.' : undefined;
  const certificationDateError = (entry: CvCertificationEntry) => entry.issueDate && entry.expiryDate && entry.issueDate > entry.expiryDate ? 'The expiry date should be after the issue date.' : undefined;

  const highlightSection = (section: 'awards' | 'volunteering' | 'extracurriculars', title: string, description: string): ReactNode => <section className="cv-section-editor" aria-labelledby={`cv-${section}-heading`}>
    <div className="cv-section-title-row"><div><p className="eyebrow">Optional additions</p><h2 id={`cv-${section}-heading`}>{title}</h2><p className="muted">{description}</p></div><button className="button button--primary button--small" type="button" onClick={() => changeContent({ ...content, [section]: [...content[section], emptyHighlight()] })}>Add {title.toLowerCase().replace(/s$/, '')}</button></div>
    {content[section].length === 0 && <p className="cv-empty-hint">This section is optional. Add an entry when it strengthens your application.</p>}
    {content[section].map((entry, index) => <fieldset className="cv-entry" key={entry.id} data-testid={`cv-${section}-entry`}><legend>{title} entry {index + 1}</legend><EntryActions label={`${title.toLowerCase()} entry ${index + 1}`} index={index} count={content[section].length} onMove={(direction) => changeContent({ ...content, [section]: moveItem(content[section], index, direction) })} onRemove={() => changeContent({ ...content, [section]: content[section].filter((item) => item.id !== entry.id) })} /><div className="cv-field-grid"><Field id={`${section}-title-${entry.id}`} label="Title" value={entry.title} onChange={(value) => updateHighlight(section, entry.id, { title: value })} maxLength={180} placeholder={section === 'awards' ? 'e.g. Dean’s list' : section === 'volunteering' ? 'e.g. Community health volunteer' : 'e.g. Debate society'} /><Field id={`${section}-organization-${entry.id}`} label="Organisation" value={entry.organization} onChange={(value) => updateHighlight(section, entry.id, { organization: value })} maxLength={180} placeholder="Organisation or group" /><Field id={`${section}-date-${entry.id}`} label="Date or period" value={entry.date} onChange={(value) => updateHighlight(section, entry.id, { date: value })} maxLength={80} placeholder="e.g. 2024–2025" /><Field id={`${section}-url-${entry.id}`} label="Link" type="url" value={entry.url} onChange={(value) => updateHighlight(section, entry.id, { url: value })} maxLength={400} placeholder="https://example.com" error={urlError(entry.url, 'link')} /></div><LongField id={`${section}-description-${entry.id}`} label="Description" value={entry.description} onChange={(value) => updateHighlight(section, entry.id, { description: value })} maxLength={3000} placeholder="Describe the contribution, outcome, or recognition." />{section === 'awards' && <EvidencePicker record={entry} evidenceType="award" evidence={evidence} onChange={(value) => updateHighlight(section, entry.id, { evidenceId: value })} onEvidenceAdded={(item) => setEvidence((current) => [...current.filter((existing) => existing.id !== item.id), item])} onEvidenceRemoved={(id) => setEvidence((current) => current.filter((item) => item.id !== id))} />}</fieldset>)}
  </section>;

  const sections: Record<SectionId, ReactNode> = {
    personal: <section className="cv-section-editor" aria-labelledby="cv-personal-heading">
      <p className="eyebrow">Start here</p><h2 id="cv-personal-heading">Personal information</h2><p className="muted">Add the contact details you want employers to use. Name and professional email help complete your CV, but drafts save while you work.</p>
      <div className="cv-field-grid">
        <Field id="cv-full-name" label="Full name" value={content.personalDetails.fullName} onChange={(value) => updatePersonal('fullName', value)} maxLength={120} placeholder="e.g. Amina Nansubuga" optional={false} />
        <Field id="cv-email" label="Professional email" type="email" value={content.personalDetails.email} onChange={(value) => updatePersonal('email', value)} maxLength={320} placeholder="name@example.com" optional={false} error={emailError} />
        <Field id="cv-phone" label="Phone number" type="tel" value={content.personalDetails.phone} onChange={(value) => updatePersonal('phone', value)} maxLength={40} placeholder="e.g. +256 700 000 000" />
        <Field id="cv-town" label="Town or city" value={content.personalDetails.town} onChange={(value) => updatePersonal('town', value)} maxLength={100} placeholder="e.g. Kampala" />
        <Field id="cv-region" label="Region" value={content.personalDetails.region} onChange={(value) => updatePersonal('region', value)} maxLength={80} placeholder="e.g. Central" />
        <Field id="cv-linkedin" label="LinkedIn URL" type="url" value={content.personalDetails.linkedinUrl} onChange={(value) => updatePersonal('linkedinUrl', value)} maxLength={400} placeholder="https://linkedin.com/in/your-name" error={urlError(content.personalDetails.linkedinUrl, 'LinkedIn')} />
        <Field id="cv-portfolio" label="Portfolio URL" type="url" value={content.personalDetails.portfolioUrl} onChange={(value) => updatePersonal('portfolioUrl', value)} maxLength={400} placeholder="https://your-portfolio.example" error={urlError(content.personalDetails.portfolioUrl, 'portfolio')} />
        <Field id="cv-github" label="GitHub URL" type="url" value={content.personalDetails.githubUrl} onChange={(value) => updatePersonal('githubUrl', value)} maxLength={400} placeholder="https://github.com/your-name" error={urlError(content.personalDetails.githubUrl, 'GitHub')} />
      </div>
      <div className="cv-subsection-heading"><div><h3>Other professional links</h3><p className="muted small">Add a website, publication, or other relevant link.</p></div><button className="button button--secondary button--small" type="button" onClick={() => changeContent({ ...content, personalDetails: { ...content.personalDetails, otherLinks: [...content.personalDetails.otherLinks, emptyLink()] } })}>Add a link</button></div>
      {content.personalDetails.otherLinks.map((link, index) => <fieldset className="cv-entry" key={link.id} data-testid="cv-link-entry"><legend>Professional link {index + 1}</legend><div className="cv-field-grid">
        <Field id={`link-label-${link.id}`} label="Label" value={link.label} onChange={(value) => updateLink(link.id, { label: value })} maxLength={80} placeholder="e.g. Research portfolio" />
        <Field id={`link-url-${link.id}`} label="URL" type="url" value={link.url} onChange={(value) => updateLink(link.id, { url: value })} maxLength={400} placeholder="https://example.com" error={urlError(link.url, 'link')} />
      </div><div className="cv-entry-actions"><button className="button button--danger button--small" type="button" onClick={() => changeContent({ ...content, personalDetails: { ...content.personalDetails, otherLinks: content.personalDetails.otherLinks.filter((item) => item.id !== link.id) } })}>Remove link</button></div></fieldset>)}
    </section>,
    profile: <section className="cv-section-editor" aria-labelledby="cv-profile-heading">
      <p className="eyebrow">Your direction</p><h2 id="cv-profile-heading">Professional profile</h2><p className="muted">Write a short introduction tailored to the opportunities you want. Two to four sentences is usually enough.</p>
      <Field id="cv-target-role" label="Target role or career objective" value={content.professionalProfile.targetRole} onChange={(value) => changeContent({ ...content, professionalProfile: { ...content.professionalProfile, targetRole: value } })} maxLength={180} placeholder="e.g. Aspiring public health researcher" />
      <LongField id="cv-summary" label="Professional summary" value={content.professionalProfile.summary} onChange={(value) => changeContent({ ...content, professionalProfile: { ...content.professionalProfile, summary: value } })} placeholder="Summarise your strengths, training, interests, and the value you hope to bring." maxLength={3000} hint="Example: Third-year software engineering student interested in accessible web tools. Experienced with React, community volunteering, and collaborative project work." />
    </section>,
    education: <section className="cv-section-editor" aria-labelledby="cv-education-heading">
      <div className="cv-section-title-row"><div><p className="eyebrow">Learning and training</p><h2 id="cv-education-heading">Education</h2><p className="muted">Include current study, qualifications, or relevant coursework. You can add more than one record.</p></div><button className="button button--primary button--small" type="button" onClick={() => changeContent({ ...content, education: [...content.education, emptyEducation()] })}>Add education</button></div>
      {content.education.length === 0 && <p className="cv-empty-hint">No education added yet. Add your current programme or a completed qualification.</p>}
      {content.education.map((entry, index) => <fieldset className="cv-entry" key={entry.id} data-testid="cv-education-entry"><legend>Education record {index + 1}</legend><EntryActions label={`education record ${index + 1}`} index={index} count={content.education.length} onMove={(direction) => changeContent({ ...content, education: moveItem(content.education, index, direction) })} onRemove={() => changeContent({ ...content, education: content.education.filter((item) => item.id !== entry.id) })} /><div className="cv-field-grid">
        <Field id={`education-institution-${entry.id}`} label="Institution" value={entry.institution} onChange={(value) => updateEducation(entry.id, { institution: value })} maxLength={200} placeholder="e.g. Makerere University" />
        <Field id={`education-qualification-${entry.id}`} label="Qualification" value={entry.qualification} onChange={(value) => updateEducation(entry.id, { qualification: value })} maxLength={200} placeholder="e.g. Bachelor of Science" />
        <Field id={`education-field-${entry.id}`} label="Field of study" value={entry.fieldOfStudy} onChange={(value) => updateEducation(entry.id, { fieldOfStudy: value })} maxLength={180} placeholder="e.g. Software Engineering" />
        <Field id={`education-start-${entry.id}`} label="Start date" type="month" value={entry.startDate} onChange={(value) => updateEducation(entry.id, { startDate: value })} optional />
        <Field id={`education-end-${entry.id}`} label="End or expected end date" type="month" value={entry.endDate} onChange={(value) => updateEducation(entry.id, { endDate: value })} optional error={educationDateError(entry)} />
        <Field id={`education-study-year-${entry.id}`} label="Current year of study" value={entry.studyYear} onChange={(value) => updateEducation(entry.id, { studyYear: value })} maxLength={40} placeholder="e.g. Year 3" />
        <Field id={`education-graduation-${entry.id}`} label="Expected graduation year" value={entry.graduationYear} onChange={(value) => updateEducation(entry.id, { graduationYear: value })} maxLength={10} placeholder="e.g. 2027" />
      </div><LongField id={`education-description-${entry.id}`} label="Description" value={entry.description} onChange={(value) => updateEducation(entry.id, { description: value })} placeholder="Relevant coursework, focus areas, or context." maxLength={3000} /><LongField id={`education-achievements-${entry.id}`} label="Relevant achievements" value={entry.achievements} onChange={(value) => updateEducation(entry.id, { achievements: value })} placeholder="Awards, research, leadership, or academic recognition." maxLength={3000} /><EvidencePicker record={{ id: entry.id, title: entry.qualification || entry.institution, organization: entry.institution, evidenceId: entry.evidenceId }} evidenceType="academic" evidence={evidence} onChange={(value) => updateEducation(entry.id, { evidenceId: value })} onEvidenceAdded={(item) => setEvidence((current) => [...current.filter((existing) => existing.id !== item.id), item])} onEvidenceRemoved={(id) => setEvidence((current) => current.filter((item) => item.id !== id))} /></fieldset>)}
    </section>,
    experience: <section className="cv-section-editor" aria-labelledby="cv-experience-heading">
      <div className="cv-section-title-row"><div><p className="eyebrow">Work, volunteering, and internships</p><h2 id="cv-experience-heading">Work experience</h2><p className="muted">This section is optional. Students and fresh graduates can skip it or include volunteering and practical projects.</p></div><button className="button button--primary button--small" type="button" onClick={() => changeContent({ ...content, workExperience: [...content.workExperience, emptyExperience()] })}>Add experience</button></div>
      {content.workExperience.length === 0 && <p className="cv-empty-hint">No experience added. That is fine for students and fresh graduates.</p>}
      {content.workExperience.map((entry, index) => <fieldset className="cv-entry" key={entry.id} data-testid="cv-experience-entry"><legend>Experience record {index + 1}</legend><EntryActions label={`experience record ${index + 1}`} index={index} count={content.workExperience.length} onMove={(direction) => changeContent({ ...content, workExperience: moveItem(content.workExperience, index, direction) })} onRemove={() => changeContent({ ...content, workExperience: content.workExperience.filter((item) => item.id !== entry.id) })} /><div className="cv-field-grid">
        <Field id={`experience-employer-${entry.id}`} label="Employer or organisation" value={entry.employer} onChange={(value) => updateExperience(entry.id, { employer: value })} maxLength={180} placeholder="e.g. Community Health Initiative" />
        <Field id={`experience-position-${entry.id}`} label="Position" value={entry.position} onChange={(value) => updateExperience(entry.id, { position: value })} maxLength={180} placeholder="e.g. Research assistant" />
        <Field id={`experience-location-${entry.id}`} label="Location" value={entry.location} onChange={(value) => updateExperience(entry.id, { location: value })} maxLength={180} placeholder="e.g. Kampala, Uganda" />
        <Field id={`experience-start-${entry.id}`} label="Start date" type="month" value={entry.startDate} onChange={(value) => updateExperience(entry.id, { startDate: value })} />
        {!entry.isCurrent && <Field id={`experience-end-${entry.id}`} label="End date" type="month" value={entry.endDate} onChange={(value) => updateExperience(entry.id, { endDate: value })} error={workDateError(entry)} />}
      </div><label className="checkbox-row cv-current-role"><input type="checkbox" checked={entry.isCurrent} onChange={(event) => updateExperience(entry.id, { isCurrent: event.target.checked, endDate: event.target.checked ? '' : entry.endDate })} /><span><strong>I currently work here</strong><small>Current roles show “Present” in the preview.</small></span></label>
      <LongField id={`experience-description-${entry.id}`} label="Responsibilities" value={entry.description} onChange={(value) => updateExperience(entry.id, { description: value })} placeholder="Describe your main responsibilities and contributions." maxLength={5000} />
      <LongField id={`experience-achievements-${entry.id}`} label="Achievements" value={entry.achievements} onChange={(value) => updateExperience(entry.id, { achievements: value })} placeholder="Use specific results where possible, such as time saved or people supported." maxLength={3000} /></fieldset>)}
    </section>,
    skills: <section className="cv-section-editor" aria-labelledby="cv-skills-heading">
      <p className="eyebrow">What you can do</p><h2 id="cv-skills-heading">Skills</h2><p className="muted">Add skills relevant to the roles you want. Group technical skills, soft skills, and other competencies.</p>
      {(['technical', 'soft', 'other'] as CvSkillCategory[]).map((category) => {
        const title = category === 'technical' ? 'Technical skills' : category === 'soft' ? 'Soft skills' : 'Other competencies';
        const items = content.skills.filter((skill) => skill.category === category);
        return <div className="cv-skill-group" key={category}><div className="cv-subsection-heading"><div><h3>{title}</h3><p className="muted small">{category === 'technical' ? 'Tools, methods, and specialist knowledge.' : category === 'soft' ? 'Communication, teamwork, organisation, and similar strengths.' : 'Languages, licences, or other relevant capabilities.'}</p></div><button className="button button--secondary button--small" type="button" onClick={() => changeContent({ ...content, skills: [...content.skills, { id: newId(), name: '', category }] })}>Add skill</button></div>
          {items.map((skill) => {
            const groupIndex = items.findIndex((item) => item.id === skill.id);
            return <div className="cv-skill-entry" key={skill.id}><Field id={`skill-${skill.id}`} label={`${title} item`} value={skill.name} onChange={(value) => changeContent({ ...content, skills: updateEntry(content.skills, skill.id, { name: value }) })} maxLength={120} placeholder={category === 'technical' ? 'e.g. Excel, Python, data analysis' : category === 'soft' ? 'e.g. Collaboration, public speaking' : 'e.g. Luganda, English, first aid'} /><div className="cv-entry-actions"><button className="button button--quiet button--small" type="button" aria-label={`Move ${title} item up`} disabled={groupIndex === 0} onClick={() => changeContent({ ...content, skills: moveSkillWithinCategory(content.skills, category, groupIndex, -1) })}>Move up</button><button className="button button--quiet button--small" type="button" aria-label={`Move ${title} item down`} disabled={groupIndex === items.length - 1} onClick={() => changeContent({ ...content, skills: moveSkillWithinCategory(content.skills, category, groupIndex, 1) })}>Move down</button><button className="button button--danger button--small" type="button" aria-label={`Remove ${title} item`} onClick={() => changeContent({ ...content, skills: content.skills.filter((item) => item.id !== skill.id) })}>Remove</button></div></div>;
          })}
          {items.length === 0 && <p className="cv-empty-hint">No {title.toLowerCase()} added yet.</p>}
        </div>;
      })}
    </section>,
    projects: <section className="cv-section-editor" aria-labelledby="cv-projects-heading">
      <div className="cv-section-title-row"><div><p className="eyebrow">Show what you have made</p><h2 id="cv-projects-heading">Projects</h2><p className="muted">Personal, academic, and community projects all count. You can include technologies, your role, and a link.</p></div><button className="button button--primary button--small" type="button" onClick={() => changeContent({ ...content, projects: [...content.projects, emptyProject()] })}>Add project</button></div>
      {content.projects.length === 0 && <p className="cv-empty-hint">Add a project to highlight practical work, or leave this section empty.</p>}
      {content.projects.map((entry, index) => <fieldset className="cv-entry" key={entry.id} data-testid="cv-project-entry"><legend>Project {index + 1}</legend><EntryActions label={`project ${index + 1}`} index={index} count={content.projects.length} onMove={(direction) => changeContent({ ...content, projects: moveItem(content.projects, index, direction) })} onRemove={() => changeContent({ ...content, projects: content.projects.filter((item) => item.id !== entry.id) })} /><div className="cv-field-grid">
        <Field id={`project-name-${entry.id}`} label="Project name" value={entry.name} onChange={(value) => updateProject(entry.id, { name: value })} maxLength={180} placeholder="e.g. Community health data dashboard" />
        <Field id={`project-role-${entry.id}`} label="Your role" value={entry.role} onChange={(value) => updateProject(entry.id, { role: value })} maxLength={150} placeholder="e.g. Project lead" />
        <Field id={`project-technologies-${entry.id}`} label="Technologies or methods" value={entry.technologies} onChange={(value) => updateProject(entry.id, { technologies: value })} maxLength={1000} placeholder="e.g. React, TypeScript, user interviews" />
        <Field id={`project-url-${entry.id}`} label="Project link" type="url" value={entry.url} onChange={(value) => updateProject(entry.id, { url: value })} maxLength={400} placeholder="https://example.com" error={urlError(entry.url, 'project')} />
      </div><LongField id={`project-description-${entry.id}`} label="Description" value={entry.description} onChange={(value) => updateProject(entry.id, { description: value })} placeholder="What problem did the project address?" maxLength={3000} /><LongField id={`project-achievements-${entry.id}`} label="Achievements or outcomes" value={entry.achievements} onChange={(value) => updateProject(entry.id, { achievements: value })} placeholder="What changed because of your contribution?" maxLength={3000} /></fieldset>)}
    </section>,
    certifications: <section className="cv-section-editor" aria-labelledby="cv-certifications-heading">
      <div className="cv-section-title-row"><div><p className="eyebrow">Additional learning</p><h2 id="cv-certifications-heading">Certifications</h2><p className="muted">Add professional certificates, short courses, and licences if relevant. This section is optional.</p></div><button className="button button--primary button--small" type="button" onClick={() => changeContent({ ...content, certifications: [...content.certifications, emptyCertification()] })}>Add certification</button></div>
      {content.certifications.length === 0 && <p className="cv-empty-hint">No certifications added. You can add these later.</p>}
      {content.certifications.map((entry, index) => <fieldset className="cv-entry" key={entry.id} data-testid="cv-certification-entry"><legend>Certification {index + 1}</legend><EntryActions label={`certification ${index + 1}`} index={index} count={content.certifications.length} onMove={(direction) => changeContent({ ...content, certifications: moveItem(content.certifications, index, direction) })} onRemove={() => changeContent({ ...content, certifications: content.certifications.filter((item) => item.id !== entry.id) })} /><div className="cv-field-grid">
        <Field id={`certification-name-${entry.id}`} label="Certification name" value={entry.name} onChange={(value) => updateCertification(entry.id, { name: value })} maxLength={180} placeholder="e.g. First Aid Certificate" />
        <Field id={`certification-issuer-${entry.id}`} label="Issuing organisation" value={entry.issuer} onChange={(value) => updateCertification(entry.id, { issuer: value })} maxLength={180} placeholder="e.g. Uganda Red Cross Society" />
        <Field id={`certification-issue-${entry.id}`} label="Issue date" type="month" value={entry.issueDate} onChange={(value) => updateCertification(entry.id, { issueDate: value })} />
        <Field id={`certification-expiry-${entry.id}`} label="Expiry date" type="month" value={entry.expiryDate} onChange={(value) => updateCertification(entry.id, { expiryDate: value })} error={certificationDateError(entry)} />
        <Field id={`certification-link-${entry.id}`} label="Credential link" type="url" value={entry.credentialUrl} onChange={(value) => updateCertification(entry.id, { credentialUrl: value })} maxLength={400} placeholder="https://example.com/credential" error={urlError(entry.credentialUrl, 'credential')} />
      </div><EvidencePicker record={{ id: entry.id, title: entry.name, organization: entry.issuer, date: entry.issueDate, evidenceId: entry.evidenceId }} evidence={evidence} onChange={(value) => updateCertification(entry.id, { evidenceId: value })} onEvidenceAdded={(item) => setEvidence((current) => [...current.filter((existing) => existing.id !== item.id), item])} onEvidenceRemoved={(id) => setEvidence((current) => current.filter((item) => item.id !== id))} /></fieldset>)}
    </section>,
    awards: highlightSection('awards', 'Awards', 'Highlight recognition, scholarships, competitions, or academic achievements.'),
    volunteering: highlightSection('volunteering', 'Volunteering', 'Show community involvement, service, and leadership beyond paid work.'),
    extracurriculars: highlightSection('extracurriculars', 'Activities', 'Add societies, clubs, sports, leadership, or other relevant activities.'),
    references: <section className="cv-section-editor" aria-labelledby="cv-references-heading">
      <div className="cv-section-title-row"><div><p className="eyebrow">Professional contacts</p><h2 id="cv-references-heading">References</h2><p className="muted">References are optional. Ask permission before sharing someone's contact details.</p></div><button className="button button--primary button--small" type="button" onClick={() => changeContent({ ...content, references: [...content.references, emptyReference()] })}>Add reference</button></div>
      <label className="checkbox-row cv-current-role"><input type="checkbox" checked={content.referencesAvailableOnRequest} onChange={(event) => changeContent({ ...content, referencesAvailableOnRequest: event.target.checked })} /><span><strong>References available upon request</strong><small>Use this instead of listing contact details.</small></span></label>
      {content.references.length === 0 && <p className="cv-empty-hint">You can skip this section or indicate that references are available upon request.</p>}
      {content.references.map((entry, index) => <fieldset className="cv-entry" key={entry.id} data-testid="cv-reference-entry"><legend>Reference {index + 1}</legend><EntryActions label={`reference ${index + 1}`} index={index} count={content.references.length} onMove={(direction) => changeContent({ ...content, references: moveItem(content.references, index, direction) })} onRemove={() => changeContent({ ...content, references: content.references.filter((item) => item.id !== entry.id) })} /><div className="cv-field-grid">
        <Field id={`reference-name-${entry.id}`} label="Name" value={entry.name} onChange={(value) => updateReference(entry.id, { name: value })} maxLength={180} placeholder="e.g. Dr. Sarah Namusoke" />
        <Field id={`reference-position-${entry.id}`} label="Position" value={entry.position} onChange={(value) => updateReference(entry.id, { position: value })} maxLength={180} placeholder="e.g. Lecturer" />
        <Field id={`reference-organization-${entry.id}`} label="Organisation" value={entry.organization} onChange={(value) => updateReference(entry.id, { organization: value })} maxLength={180} placeholder="e.g. Makerere University" />
        <Field id={`reference-email-${entry.id}`} label="Email" type="email" value={entry.email} onChange={(value) => updateReference(entry.id, { email: value })} maxLength={320} placeholder="name@example.com" error={entry.email.trim() && !isValidEmail(entry.email) ? 'Enter a valid email address.' : undefined} />
        <Field id={`reference-phone-${entry.id}`} label="Phone number" type="tel" value={entry.phone} onChange={(value) => updateReference(entry.id, { phone: value })} maxLength={40} />
      </div></fieldset>)}
    </section>,
  };

  return <section className="cv-editor stack" aria-label={`Edit ${document.title}`}>
    <div className="cv-editor-toolbar">
      <div className="cv-save-indicator" role="status" aria-live="polite">
        {saveState === 'saving' ? 'Saving changes…' : saveState === 'pending' ? 'Changes not saved yet' : saveState === 'queued' ? `Saved on this device · waiting to sync${saveError ? ` · ${saveError}` : ''}` : saveState === 'error' ? `Save failed: ${saveError}` : `All changes saved · ${new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(lastSavedAt))}`}
      </div>
      {saveState === 'error' && !saveConflict && <button className="button button--secondary button--small" type="button" onClick={() => void drainSaves()}>Retry save</button>}
      {saveConflict && <button className="button button--secondary button--small" type="button" onClick={() => void useServerVersion()}>Use server version</button>}
      {saveState === 'queued' && online && <button className="button button--secondary button--small" type="button" onClick={() => void syncNow()}>Sync now</button>}
      {exportError && <p className="form-alert" role="alert">{exportError}</p>}
      <div className="cluster"><button className="button button--secondary" type="button" aria-pressed={mode === 'preview'} onClick={() => setMode((current) => current === 'edit' ? 'preview' : 'edit')}>{mode === 'preview' ? 'Back to editing' : 'Preview CV'}</button><button className="button button--secondary" type="button" aria-pressed={mode === 'review'} onClick={() => setMode((current) => current === 'review' ? 'edit' : 'review')}>{mode === 'review' ? 'Back to editing' : 'Final review'}</button><button className="button button--secondary" type="button" disabled={exportState !== 'idle'} onClick={() => void exportDocument('pdf')}>{exportState === 'pdf' ? 'Preparing PDF…' : 'Download PDF'}</button><button className="button button--secondary" type="button" disabled={exportState !== 'idle'} onClick={() => void exportDocument('docx')}>{exportState === 'docx' ? 'Preparing DOCX…' : 'Download DOCX'}</button></div>
    </div>
    {mode === 'review' ? <CvFinalReview content={content} evidence={evidence} template={template} onEditSection={(section) => { setActiveSection((section === 'profile' || section === 'education' || section === 'experience' || section === 'skills' || section === 'projects' || section === 'certifications' || section === 'awards' || section === 'volunteering' || section === 'extracurriculars' || section === 'references') ? section : 'personal'); setMode('edit'); }} onPreview={() => setMode('preview')} /> : <div className={`cv-editor-layout${mode === 'preview' ? ' cv-editor-layout--preview' : ''}`}>
      <nav className="cv-section-navigation" aria-label="CV sections">
        <p className="eyebrow">Your CV</p>
        {sectionIds.map((section, index) => <button key={section} type="button" className={activeSection === section ? 'cv-section-navigation__item is-active' : 'cv-section-navigation__item'} aria-current={activeSection === section ? 'step' : undefined} onClick={() => { setMode('edit'); setActiveSection(section); }}>
          <small className="cv-step-number">{index + 1}</small><span>{sectionTitles[section]}</span><small>{sectionMeta(section, content)}</small>
        </button>)}
      </nav>
      <div className="cv-editor-main" key={activeSection}>
        <TemplatePicker value={template} onChange={(next: CvTemplateId) => changeContent({ ...content, template: next })} />
        <div className="cv-step-progress" role="status">Step {sectionIds.indexOf(activeSection) + 1} of {sectionIds.length} · {sectionMeta(activeSection, content)}</div>
        {sections[activeSection]}
        <div className="cv-wizard-actions"><button className="button button--secondary" type="button" disabled={sectionIds.indexOf(activeSection) === 0} onClick={() => setActiveSection(sectionIds[Math.max(0, sectionIds.indexOf(activeSection) - 1)])}>Back</button><button className="button button--primary" type="button" disabled={sectionIds.indexOf(activeSection) === sectionIds.length - 1} onClick={() => setActiveSection(sectionIds[Math.min(sectionIds.length - 1, sectionIds.indexOf(activeSection) + 1)])}>Next</button></div>
      </div>
      <aside className="cv-preview-panel" aria-label="Live CV preview">
        <div className="cv-preview-panel__heading"><div><p className="eyebrow">Live preview</p><h2>How your CV looks</h2></div><span className="cv-live-dot" aria-hidden="true" /></div>
        <CvDocumentPreview content={content} template={template} evidence={evidence} />
      </aside>
    </div>}
  </section>;
}
