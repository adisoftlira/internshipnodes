import { useEffect, useRef, useState, type ReactNode } from 'react';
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
  type CvSkillCategory,
  type CvWorkExperienceEntry,
} from '../lib/cvDocuments';

const SAVE_DELAY_MS = 700;
const sectionIds = ['personal', 'profile', 'education', 'experience', 'skills', 'projects', 'certifications', 'references'] as const;
type SectionId = typeof sectionIds[number];
const sectionTitles: Record<SectionId, string> = {
  personal: 'Personal information', profile: 'Professional profile', education: 'Education', experience: 'Work experience',
  skills: 'Skills', projects: 'Projects', certifications: 'Certifications', references: 'References',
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

function monthLabel(value: string) {
  if (!/^\d{4}-\d{2}$/.test(value)) return value;
  const [year, month] = value.split('-');
  return new Intl.DateTimeFormat(undefined, { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${year}-${month}-01T00:00:00Z`));
}

function dateRange(start: string, end: string, current = false) {
  const left = monthLabel(start);
  const right = current ? 'Present' : monthLabel(end);
  return [left, right].filter(Boolean).join(' – ');
}

function isValidEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function isValidWebUrl(value: string) {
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
    <input id={id} type={type} value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} maxLength={maxLength}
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

function EntryActions({ label, index, count, onMove, onRemove }: { label: string; index: number; count: number; onMove: (direction: -1 | 1) => void; onRemove: () => void }) {
  return <div className="cluster cv-entry-actions">
    <button className="button button--quiet button--small" type="button" aria-label={`Move ${label} up`} disabled={index === 0} onClick={() => onMove(-1)}>Move up</button>
    <button className="button button--quiet button--small" type="button" aria-label={`Move ${label} down`} disabled={index === count - 1} onClick={() => onMove(1)}>Move down</button>
    <button className="button button--danger button--small" type="button" aria-label={`Remove ${label}`} onClick={onRemove}>Remove</button>
  </div>;
}

function DocumentPreview({ content }: { content: CvDocumentContent }) {
  const personal = content.personalDetails;
  const contacts = [personal.email, personal.phone, [personal.town, personal.region].filter(Boolean).join(', ')].filter(Boolean);
  const links = [
    ['LinkedIn', personal.linkedinUrl], ['Portfolio', personal.portfolioUrl], ['GitHub', personal.githubUrl],
    ...personal.otherLinks.map((link) => [link.label, link.url] as [string, string]),
  ].filter((item): item is [string, string] => Boolean(item[0].trim() && item[1].trim()) && isValidWebUrl(item[1]));
  const education = content.education.filter((item) => hasAnyValue([item.institution, item.qualification, item.fieldOfStudy, item.description, item.achievements, item.startDate, item.endDate, item.studyYear, item.graduationYear]));
  const experience = content.workExperience.filter((item) => hasAnyValue([item.employer, item.position, item.location, item.startDate, item.endDate, item.isCurrent, item.description, item.achievements]));
  const skills = (['technical', 'soft', 'other'] as const).map((category) => ({ category, items: content.skills.filter((skill) => skill.category === category && skill.name.trim()).map((skill) => skill.name.trim()) })).filter((group) => group.items.length);
  const projects = content.projects.filter((item) => hasAnyValue([item.name, item.role, item.url, item.technologies, item.description, item.achievements]));
  const certifications = content.certifications.filter((item) => hasAnyValue([item.name, item.issuer, item.issueDate, item.expiryDate, item.credentialUrl]));
  const references = content.references.filter((item) => hasAnyValue([item.name, item.position, item.organization, item.email, item.phone]));
  const profileVisible = hasAnyValue([content.professionalProfile.targetRole, content.professionalProfile.summary]);
  const anyVisible = profileVisible || education.length > 0 || experience.length > 0 || skills.length > 0 || projects.length > 0 || certifications.length > 0 || references.length > 0 || content.referencesAvailableOnRequest;

  return <article className="cv-preview-paper" aria-label="Live CV preview">
    <header className="cv-preview-header">
      <h2>{personal.fullName.trim() || 'Your name'}</h2>
      {content.professionalProfile.targetRole.trim() && <p className="cv-preview-target">{content.professionalProfile.targetRole}</p>}
      {(contacts.length > 0 || links.length > 0) && <div className="cv-preview-contact">
        {contacts.map((item) => <span key={item}>{item}</span>)}
        {links.map(([label, url]) => <a key={`${label}-${url}`} href={url} target="_blank" rel="noreferrer">{label}</a>)}
      </div>}
    </header>
    {profileVisible && <section className="cv-preview-section"><h3>Professional profile</h3>{content.professionalProfile.summary.trim() && <p className="cv-preview-prewrap">{content.professionalProfile.summary}</p>}</section>}
    {education.length > 0 && <section className="cv-preview-section"><h3>Education</h3>{education.map((item) => <div className="cv-preview-entry" key={item.id}>
      <div className="cv-preview-entry__top"><strong>{item.qualification || item.fieldOfStudy || item.institution}</strong>{dateRange(item.startDate, item.endDate) && <span>{dateRange(item.startDate, item.endDate)}</span>}</div>
      {item.institution && <p>{item.institution}</p>}
      {item.fieldOfStudy && item.qualification && <p className="cv-preview-muted">{item.fieldOfStudy}</p>}
      {!item.startDate && item.studyYear && <p className="cv-preview-muted">{item.studyYear}{item.graduationYear ? ` · Expected ${item.graduationYear}` : ''}</p>}
      {(item.description || item.achievements) && <p className="cv-preview-prewrap">{[item.description, item.achievements].filter(Boolean).join('\n')}</p>}
    </div>)}</section>}
    {experience.length > 0 && <section className="cv-preview-section"><h3>Work experience</h3>{experience.map((item) => <div className="cv-preview-entry" key={item.id}>
      <div className="cv-preview-entry__top"><strong>{item.position || item.employer}</strong>{dateRange(item.startDate, item.endDate, item.isCurrent) && <span>{dateRange(item.startDate, item.endDate, item.isCurrent)}</span>}</div>
      {(item.employer || item.location) && <p className="cv-preview-muted">{[item.employer, item.location].filter(Boolean).join(' · ')}</p>}
      {(item.description || item.achievements) && <p className="cv-preview-prewrap">{[item.description, item.achievements].filter(Boolean).join('\n')}</p>}
    </div>)}</section>}
    {skills.length > 0 && <section className="cv-preview-section"><h3>Skills</h3>{skills.map(({ category, items }) => <p className="cv-preview-skill-group" key={category}><strong>{category === 'technical' ? 'Technical' : category === 'soft' ? 'Soft skills' : 'Other competencies'}:</strong> {items.join(' · ')}</p>)}</section>}
    {projects.length > 0 && <section className="cv-preview-section"><h3>Projects</h3>{projects.map((item) => <div className="cv-preview-entry" key={item.id}>
      <div className="cv-preview-entry__top"><strong>{item.name || item.role}</strong>{item.role && item.name && <span>{item.role}</span>}</div>
      {item.url && isValidWebUrl(item.url) && <p><a href={item.url} target="_blank" rel="noreferrer">Project link</a></p>}
      {item.technologies && <p className="cv-preview-muted">{item.technologies}</p>}
      {(item.description || item.achievements) && <p className="cv-preview-prewrap">{[item.description, item.achievements].filter(Boolean).join('\n')}</p>}
    </div>)}</section>}
    {certifications.length > 0 && <section className="cv-preview-section"><h3>Certifications</h3>{certifications.map((item) => <div className="cv-preview-entry" key={item.id}>
      <div className="cv-preview-entry__top"><strong>{item.name || item.issuer}</strong>{item.issueDate && <span>{monthLabel(item.issueDate)}{item.expiryDate ? ` – ${monthLabel(item.expiryDate)}` : ''}</span>}</div>
      {item.issuer && <p className="cv-preview-muted">{item.issuer}</p>}
      {item.credentialUrl && isValidWebUrl(item.credentialUrl) && <p><a href={item.credentialUrl} target="_blank" rel="noreferrer">View credential</a></p>}
    </div>)}</section>}
    {(references.length > 0 || content.referencesAvailableOnRequest) && <section className="cv-preview-section"><h3>References</h3>
      {references.map((item) => <div className="cv-preview-entry" key={item.id}>
        <strong>{item.name || item.position}</strong>
        {(item.position || item.organization) && <p className="cv-preview-muted">{[item.position, item.organization].filter(Boolean).join(' · ')}</p>}
        {[item.email, item.phone].filter(Boolean).length > 0 && <p>{[item.email, item.phone].filter(Boolean).join(' · ')}</p>}
      </div>)}
      {content.referencesAvailableOnRequest && <p>References available upon request.</p>}
    </section>}
    {!anyVisible && <p className="cv-preview-empty">Add information in the editor to build your CV preview. Optional sections remain hidden until you add content.</p>}
  </article>;
}

function emptyEducation(): CvEducationEntry {
  return { id: newId(), institution: '', qualification: '', fieldOfStudy: '', startDate: '', endDate: '', studyYear: '', graduationYear: '', achievements: '', description: '', details: '' };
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

export function CvDocumentEditor({ document, onDocumentUpdated }: { document: CvDocument; onDocumentUpdated: (document: CvDocument) => void }) {
  const [restoredDraft] = useState(() => readSessionDraft(document.id));
  const [content, setContent] = useState(() => normalizeCvContent(restoredDraft ?? document.content));
  const [activeSection, setActiveSection] = useState<SectionId>('personal');
  const [mode, setMode] = useState<'edit' | 'preview'>('edit');
  const [saveState, setSaveState] = useState<'saved' | 'pending' | 'saving' | 'error'>(restoredDraft ? 'pending' : 'saved');
  const [saveError, setSaveError] = useState('');
  const [lastSavedAt, setLastSavedAt] = useState(document.updatedAt);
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
        if (mountedRef.current) { setSaveState('saving'); setSaveError(''); }
        try {
          const result = await updateMyCvDocumentContent(document.id, snapshot);
          if (mountedRef.current) {
            onDocumentUpdated(result.document);
            setLastSavedAt(result.document.updatedAt);
          }
          if (version === versionRef.current) {
            dirtyRef.current = false;
            clearSessionDraft(document.id);
            if (mountedRef.current) setSaveState('saved');
          }
        } catch (cause) {
          if (mountedRef.current) {
            setSaveState('error');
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
    setContent(next);
    setSaveState('pending');
    setSaveError('');
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      void drainRef.current();
    }, SAVE_DELAY_MS);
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
  function updateLink(id: string, patch: Partial<CvProfessionalLink>) {
    changeContent({ ...content, personalDetails: { ...content.personalDetails, otherLinks: updateEntry(content.personalDetails.otherLinks, id, patch) } });
  }

  const email = content.personalDetails.email.trim();
  const emailError = email && !isValidEmail(email) ? 'Enter a valid email address, for example name@example.com.' : undefined;
  const urlError = (value: string, label: string) => value.trim() && !isValidWebUrl(value) ? `Enter a full ${label} URL beginning with https://.` : undefined;
  const educationDateError = (entry: CvEducationEntry) => entry.startDate && entry.endDate && entry.startDate > entry.endDate ? 'The end date should be after the start date.' : undefined;
  const workDateError = (entry: CvWorkExperienceEntry) => !entry.isCurrent && entry.startDate && entry.endDate && entry.startDate > entry.endDate ? 'The end date should be after the start date.' : undefined;
  const certificationDateError = (entry: CvCertificationEntry) => entry.issueDate && entry.expiryDate && entry.issueDate > entry.expiryDate ? 'The expiry date should be after the issue date.' : undefined;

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
      </div><LongField id={`education-description-${entry.id}`} label="Description" value={entry.description} onChange={(value) => updateEducation(entry.id, { description: value })} placeholder="Relevant coursework, focus areas, or context." maxLength={3000} /><LongField id={`education-achievements-${entry.id}`} label="Relevant achievements" value={entry.achievements} onChange={(value) => updateEducation(entry.id, { achievements: value })} placeholder="Awards, research, leadership, or academic recognition." maxLength={3000} /></fieldset>)}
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
        <Field id={`certification-evidence-${entry.id}`} label="Attached evidence ID" value={entry.evidenceId} onChange={(value) => updateCertification(entry.id, { evidenceId: value })} maxLength={80} placeholder="Choose from your evidence library" hint="Evidence IDs are owner-only and prepare this entry for a dedicated evidence page in the full CV generator." />
      </div></fieldset>)}
    </section>,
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
        {saveState === 'saving' ? 'Saving changes…' : saveState === 'pending' ? 'Changes not saved yet' : saveState === 'error' ? `Save failed: ${saveError}` : `All changes saved · ${new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(lastSavedAt))}`}
      </div>
      {saveState === 'error' && <button className="button button--secondary button--small" type="button" onClick={() => void drainSaves()}>Retry save</button>}
      <button className="button button--secondary" type="button" aria-pressed={mode === 'preview'} onClick={() => setMode((current) => current === 'edit' ? 'preview' : 'edit')}>{mode === 'preview' ? 'Back to editing' : 'Preview CV'}</button>
    </div>
    <div className={`cv-editor-layout${mode === 'preview' ? ' cv-editor-layout--preview' : ''}`}>
      <nav className="cv-section-navigation" aria-label="CV sections">
        <p className="eyebrow">Your CV</p>
        {sectionIds.map((section) => <button key={section} type="button" className={activeSection === section ? 'cv-section-navigation__item is-active' : 'cv-section-navigation__item'} aria-current={activeSection === section ? 'step' : undefined} onClick={() => { setMode('edit'); setActiveSection(section); }}>
          <span>{sectionTitles[section]}</span><small>{sectionMeta(section, content)}</small>
        </button>)}
      </nav>
      <div className="cv-editor-main" key={activeSection}>
        {sections[activeSection]}
      </div>
      <aside className="cv-preview-panel" aria-label="Live CV preview">
        <div className="cv-preview-panel__heading"><div><p className="eyebrow">Live preview</p><h2>How your CV looks</h2></div><span className="cv-live-dot" aria-hidden="true" /></div>
        <DocumentPreview content={content} />
      </aside>
    </div>
  </section>;
}
