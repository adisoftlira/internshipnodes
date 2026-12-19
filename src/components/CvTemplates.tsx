import { AlignmentType, Document as DocxDocument, HeadingLevel, Packer, Paragraph, TextRun } from 'docx';
import { jsPDF } from 'jspdf';
import type { ReactNode } from 'react';
import type { CvDocumentContent, CvEvidence } from '../lib/cvDocuments';

export type CvTemplateId = 'classic' | 'modern' | 'graduate';
export type CvTemplate = { id: CvTemplateId; name: string; description: string };

export const CV_TEMPLATES: CvTemplate[] = [
  { id: 'classic', name: 'Classic Professional', description: 'Traditional, clean and suitable for general job applications.' },
  { id: 'modern', name: 'Modern Professional', description: 'Contemporary hierarchy with restrained styling for technology and business roles.' },
  { id: 'graduate', name: 'Graduate CV', description: 'Puts education, projects, skills and certifications first for students and fresh graduates.' },
];

export function templateLabel(id: CvTemplateId) {
  return CV_TEMPLATES.find((template) => template.id === id)?.name ?? CV_TEMPLATES[0].name;
}

export function normalizeTemplate(value: unknown): CvTemplateId {
  return value === 'modern' || value === 'graduate' ? value : 'classic';
}

function hasValue(values: Array<string | boolean | undefined>) {
  return values.some((value) => typeof value === 'string' ? Boolean(value.trim()) : value === true);
}
function monthLabel(value: string) {
  if (!/^\d{4}-\d{2}$/.test(value)) return value;
  const [year, month] = value.split('-');
  return new Intl.DateTimeFormat(undefined, { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${year}-${month}-01T00:00:00Z`));
}
function dateRange(start: string, end: string, current = false) {
  return [monthLabel(start), current ? 'Present' : monthLabel(end)].filter(Boolean).join(' – ');
}
function visible(content: CvDocumentContent) {
  const personal = content.personalDetails;
  return {
    personal,
    contacts: [personal.email, personal.phone, [personal.town, personal.region].filter(Boolean).join(', ')].filter(Boolean),
    links: [['LinkedIn', personal.linkedinUrl], ['Portfolio', personal.portfolioUrl], ['GitHub', personal.githubUrl], ...personal.otherLinks.map((link) => [link.label, link.url] as [string, string])].filter((item): item is [string, string] => Boolean(item[0].trim() && item[1].trim())),
    education: content.education.filter((item) => hasValue([item.institution, item.qualification, item.fieldOfStudy, item.description, item.achievements, item.startDate, item.endDate, item.studyYear, item.graduationYear])),
    experience: content.workExperience.filter((item) => hasValue([item.employer, item.position, item.location, item.startDate, item.endDate, item.isCurrent, item.description, item.achievements])),
    skills: (['technical', 'soft', 'other'] as const).map((category) => ({ category, items: content.skills.filter((skill) => skill.category === category && skill.name.trim()).map((skill) => skill.name.trim()) })).filter((group) => group.items.length),
    projects: content.projects.filter((item) => hasValue([item.name, item.role, item.url, item.technologies, item.description, item.achievements])),
    certifications: content.certifications.filter((item) => hasValue([item.name, item.issuer, item.issueDate, item.expiryDate, item.credentialUrl])),
    references: content.references.filter((item) => hasValue([item.name, item.position, item.organization, item.email, item.phone])),
  };
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section className="cv-template-section"><h3>{title}</h3>{children}</section>;
}

export function CvDocumentPreview({ content, template = 'classic' }: { content: CvDocumentContent; template?: CvTemplateId }) {
  const data = visible(content);
  const profileVisible = hasValue([content.professionalProfile.targetRole, content.professionalProfile.summary]);
  const graduate = template === 'graduate';
  const sections = [
    graduate ? 'education' : 'profile', graduate ? 'projects' : 'education', graduate ? 'skills' : 'experience',
    ...(graduate ? ['experience', 'certifications', 'references'] : ['skills', 'projects', 'certifications', 'references']),
  ];
  const renderSection = (section: string) => {
    if (section === 'profile' && profileVisible) return <Section title="Professional profile"><p className="cv-template-prewrap">{content.professionalProfile.summary}</p></Section>;
    if (section === 'education' && data.education.length) return <Section title="Education">{data.education.map((item) => <div className="cv-template-entry" key={item.id}><div className="cv-template-entry__top"><strong>{item.qualification || item.fieldOfStudy || item.institution}</strong><span>{dateRange(item.startDate, item.endDate)}</span></div>{item.institution && <p>{item.institution}</p>}{item.fieldOfStudy && item.qualification && <p className="cv-template-muted">{item.fieldOfStudy}</p>}{!item.startDate && item.studyYear && <p className="cv-template-muted">{item.studyYear}{item.graduationYear ? ` · Expected ${item.graduationYear}` : ''}</p>}{(item.description || item.achievements) && <p className="cv-template-prewrap">{[item.description, item.achievements].filter(Boolean).join('\n')}</p>}</div>)}</Section>;
    if (section === 'experience' && data.experience.length) return <Section title="Work experience">{data.experience.map((item) => <div className="cv-template-entry" key={item.id}><div className="cv-template-entry__top"><strong>{item.position || item.employer}</strong><span>{dateRange(item.startDate, item.endDate, item.isCurrent)}</span></div>{(item.employer || item.location) && <p className="cv-template-muted">{[item.employer, item.location].filter(Boolean).join(' · ')}</p>}{(item.description || item.achievements) && <p className="cv-template-prewrap">{[item.description, item.achievements].filter(Boolean).join('\n')}</p>}</div>)}</Section>;
    if (section === 'skills' && data.skills.length) return <Section title="Skills">{data.skills.map(({ category, items }) => <p className="cv-template-skill" key={category}><strong>{category === 'technical' ? 'Technical' : category === 'soft' ? 'Soft skills' : 'Other competencies'}:</strong> {items.join(' · ')}</p>)}</Section>;
    if (section === 'projects' && data.projects.length) return <Section title="Projects">{data.projects.map((item) => <div className="cv-template-entry" key={item.id}><div className="cv-template-entry__top"><strong>{item.name || item.role}</strong>{item.role && item.name && <span>{item.role}</span>}</div>{item.url && <a href={item.url} target="_blank" rel="noreferrer">{item.url}</a>}{item.technologies && <p className="cv-template-muted">{item.technologies}</p>}{(item.description || item.achievements) && <p className="cv-template-prewrap">{[item.description, item.achievements].filter(Boolean).join('\n')}</p>}</div>)}</Section>;
    if (section === 'certifications' && data.certifications.length) return <Section title="Certifications">{data.certifications.map((item) => <div className="cv-template-entry" key={item.id}><div className="cv-template-entry__top"><strong>{item.name || item.issuer}</strong><span>{item.issueDate && monthLabel(item.issueDate)}{item.expiryDate ? ` – ${monthLabel(item.expiryDate)}` : ''}</span></div>{item.issuer && <p className="cv-template-muted">{item.issuer}</p>}{item.credentialUrl && <a href={item.credentialUrl} target="_blank" rel="noreferrer">{item.credentialUrl}</a>}</div>)}</Section>;
    if (section === 'references' && (data.references.length || content.referencesAvailableOnRequest)) return <Section title="References">{data.references.map((item) => <div className="cv-template-entry" key={item.id}><strong>{item.name || item.position}</strong>{(item.position || item.organization) && <p className="cv-template-muted">{[item.position, item.organization].filter(Boolean).join(' · ')}</p>}{[item.email, item.phone].filter(Boolean).length > 0 && <p>{[item.email, item.phone].filter(Boolean).join(' · ')}</p>}</div>)}{content.referencesAvailableOnRequest && <p>References available upon request.</p>}</Section>;
    return null;
  };
  return <article className={`cv-preview-paper cv-template--${template}`} aria-label="Live CV preview">
    <header className="cv-template-header"><h2>{data.personal.fullName.trim() || 'Your name'}</h2>{content.professionalProfile.targetRole.trim() && <p className="cv-template-target">{content.professionalProfile.targetRole}</p>}<div className="cv-template-contact">{data.contacts.map((item) => <span key={item}>{item}</span>)}{data.links.map(([label, url]) => <a key={`${label}-${url}`} href={url} target="_blank" rel="noreferrer">{label}</a>)}</div></header>
    {sections.map(renderSection)}
    {!profileVisible && !data.education.length && !data.experience.length && !data.skills.length && !data.projects.length && !data.certifications.length && !data.references.length && !content.referencesAvailableOnRequest && <p className="cv-preview-empty">Add information in the editor to build your CV preview. Optional sections remain hidden until you add content.</p>}
  </article>;
}

export function TemplatePicker({ value, onChange }: { value: CvTemplateId; onChange: (value: CvTemplateId) => void }) {
  return <fieldset className="cv-template-picker"><legend>CV template</legend><p className="muted small">Choose a layout. Your CV information stays intact when you switch.</p><div className="cv-template-options">{CV_TEMPLATES.map((template) => <label className={`cv-template-option${value === template.id ? ' is-selected' : ''}`} key={template.id}><input type="radio" name="cv-template" value={template.id} checked={value === template.id} onChange={() => onChange(template.id)} /><span><strong>{template.name}</strong><small>{template.description}</small></span></label>)}</div></fieldset>;
}

async function downloadBlob(blob: Blob, filename: string, kind: 'pdf' | 'docx') {
  if (!blob || blob.size < 16) throw new Error(`The generated ${kind.toUpperCase()} file was empty.`);
  const signature = String.fromCharCode(...new Uint8Array(await blob.slice(0, 4).arrayBuffer()));
  if ((kind === 'pdf' && signature !== '%PDF') || (kind === 'docx' && signature !== 'PK\u0003\u0004')) throw new Error(`The generated ${kind.toUpperCase()} file was invalid. Please retry.`);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function addPdfText(doc: jsPDF, text: string, x: number, y: number, maxWidth: number, lineHeight = 5): number {
  if (!text.trim()) return y;
  const lines = doc.splitTextToSize(text, maxWidth) as string[];
  const pageHeight = doc.internal.pageSize.getHeight();
  for (const line of lines) {
    if (y > pageHeight - 18) { doc.addPage(); y = 18; }
    doc.text(line, x, y); y += lineHeight;
  }
  return y;
}
function addPdfSection(doc: jsPDF, title: string, entries: Array<{ heading: string; date?: string; subheading?: string; body?: string }>, y: number): number {
  if (!entries.length) return y;
  const width = doc.internal.pageSize.getWidth() - 28;
  if (y > doc.internal.pageSize.getHeight() - 28) { doc.addPage(); y = 18; }
  doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(49, 91, 69); doc.text(title.toUpperCase(), 14, y); y += 6;
  for (const entry of entries) {
    doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(37, 37, 37); y = addPdfText(doc, entry.heading, 14, y, width, 4.5);
    if (entry.date) { doc.setFont('helvetica', 'normal'); doc.setTextColor(95, 95, 95); y = addPdfText(doc, entry.date, 14, y, width, 4.5); }
    if (entry.subheading) { doc.setFont('helvetica', 'normal'); doc.setTextColor(95, 95, 95); y = addPdfText(doc, entry.subheading, 14, y, width, 4.5); }
    if (entry.body) { doc.setTextColor(37, 37, 37); y = addPdfText(doc, entry.body, 14, y, width, 4.5); }
    y += 3;
  }
  return y;
}
export async function createCvPdfBlob(content: CvDocumentContent, template: CvTemplateId, evidence: CvEvidence[] = []) {
  const data = visible(content);
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  const width = doc.internal.pageSize.getWidth();
  let y = 18;
  doc.setFont('helvetica', 'bold'); doc.setFontSize(22); doc.setTextColor(33, 60, 46); doc.text(data.personal.fullName.trim() || 'Your name', 14, y); y += 8;
  if (content.professionalProfile.targetRole.trim()) { doc.setFont('helvetica', 'normal'); doc.setFontSize(11); doc.setTextColor(76, 76, 76); y = addPdfText(doc, content.professionalProfile.targetRole, 14, y, width - 28, 5); }
  doc.setFontSize(8); doc.setTextColor(85, 85, 85); y = addPdfText(doc, [...data.contacts, ...data.links.map(([label, url]) => `${label}: ${url}`)].join('  ·  '), 14, y + 2, width - 28, 4);
  doc.setDrawColor(49, 91, 69); doc.line(14, y + 2, width - 14, y + 2); y += 10;
  const graduate = template === 'graduate';
  const groups: Array<[string, Array<{ heading: string; date?: string; subheading?: string; body?: string }>]> = [];
  if (!graduate && content.professionalProfile.summary.trim()) groups.push(['Professional profile', [{ heading: '', body: content.professionalProfile.summary }]]);
  const education = data.education.map((item) => ({ heading: item.qualification || item.fieldOfStudy || item.institution, date: dateRange(item.startDate, item.endDate) || [item.studyYear, item.graduationYear ? `Expected ${item.graduationYear}` : ''].filter(Boolean).join(' · '), subheading: item.institution, body: [item.description, item.details, item.achievements].filter(Boolean).join('\n') }));
  const experience = data.experience.map((item) => ({ heading: item.position || item.employer, date: dateRange(item.startDate, item.endDate, item.isCurrent), subheading: [item.employer, item.location].filter(Boolean).join(' · '), body: [item.description, item.achievements].filter(Boolean).join('\n') }));
  const projects = data.projects.map((item) => ({ heading: item.name || item.role, date: item.role, subheading: [item.technologies, item.url].filter(Boolean).join(' · '), body: [item.description, item.achievements].filter(Boolean).join('\n') }));
  const skills = data.skills.map((group) => ({ heading: group.category === 'technical' ? 'Technical skills' : group.category === 'soft' ? 'Soft skills' : 'Other competencies', body: group.items.join(' · ') }));
  const certifications = data.certifications.map((item) => ({ heading: item.name || item.issuer, date: [item.issueDate, item.expiryDate].filter(Boolean).map(monthLabel).join(' – '), subheading: item.issuer, body: [item.credentialUrl ? `Credential: ${item.credentialUrl}` : ''].filter(Boolean).join('\n') }));
  const references = data.references.map((item) => ({ heading: item.name || item.position, subheading: [item.position, item.organization].filter(Boolean).join(' · '), body: [item.email, item.phone].filter(Boolean).join(' · ') }));
  const ordered: Array<[string, Array<{ heading: string; date?: string; subheading?: string; body?: string }>]> = graduate ? [['Education', education], ['Projects', projects], ['Skills', skills], ['Work experience', experience], ['Certifications', certifications], ['References', references]] : [['Education', education], ['Work experience', experience], ['Skills', skills], ['Projects', projects], ['Certifications', certifications], ['References', references]];
  groups.push(...ordered);
  for (const [title, entries] of groups) y = addPdfSection(doc, title, entries, y);
  if (content.referencesAvailableOnRequest) y = addPdfSection(doc, 'References', [{ heading: 'References available upon request.' }], y);
  for (const item of evidence.filter((candidate) => content.certifications.some((entry) => entry.evidenceId === candidate.id))) {
    doc.addPage(); y = 22; doc.setFont('helvetica', 'bold'); doc.setFontSize(18); doc.setTextColor(33, 60, 46); doc.text('Evidence page', 14, y); y += 10;
    y = addPdfSection(doc, item.evidenceType === 'award' ? 'Award' : 'Certificate', [{ heading: item.title, subheading: [item.issuer, item.issueDate && `Issued ${item.issueDate}`, item.expiryDate && `Expires ${item.expiryDate}`].filter(Boolean).join(' · '), body: [item.description, item.verificationUrl && `Verification: ${item.verificationUrl}`, `Owner-linked evidence ID: ${item.id}`].filter(Boolean).join('\n') }], y);
  }
  return doc.output('blob');
}
export async function downloadCvPdf(content: CvDocumentContent, template: CvTemplateId, filename: string, evidence: CvEvidence[] = []) { await downloadBlob(await createCvPdfBlob(content, template, evidence), filename, 'pdf'); }

function docxParagraph(text: string, bold = false) { return new Paragraph({ children: [new TextRun({ text, bold, font: 'Arial', size: 20 })], spacing: { after: 100 } }); }
export async function downloadCvDocx(content: CvDocumentContent, template: CvTemplateId, filename: string, evidence: CvEvidence[] = []) {
  const data = visible(content); const children: Paragraph[] = [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: data.personal.fullName || 'Your name', bold: true, font: 'Arial', size: 32 })] }), docxParagraph(content.professionalProfile.targetRole, false), docxParagraph([...data.contacts, ...data.links.map(([label, url]) => `${label}: ${url}`)].join(' · '))];
  const groups: Array<[string, Array<Record<string, unknown>>]> = template === 'graduate' ? [['Education', data.education], ['Projects', data.projects], ['Skills', data.skills], ['Work experience', data.experience], ['Certifications', data.certifications], ['References', data.references]] : [['Professional profile', content.professionalProfile.summary ? [{ description: content.professionalProfile.summary }] : []], ['Education', data.education], ['Work experience', data.experience], ['Skills', data.skills], ['Projects', data.projects], ['Certifications', data.certifications], ['References', data.references]];
  for (const [title, rows] of groups) { if (!rows.length) continue; children.push(new Paragraph({ text: title, heading: HeadingLevel.HEADING_2, keepNext: true })); for (const row of rows) { const heading = String(row.qualification ?? row.position ?? row.name ?? row.category ?? ''); const details = [row.institution ?? row.employer ?? row.issuer, row.description ?? (Array.isArray(row.items) ? row.items.join(' · ') : row.achievements)].filter(Boolean).map(String).join('\n'); children.push(new Paragraph({ children: [new TextRun({ text: heading, bold: true, font: 'Arial', size: 21 })] }), new Paragraph({ children: [new TextRun({ text: details, font: 'Arial', size: 20 })], spacing: { after: 140 } })); } }
  for (const item of evidence.filter((candidate) => content.certifications.some((entry) => entry.evidenceId === candidate.id))) { children.push(new Paragraph({ pageBreakBefore: true, heading: HeadingLevel.HEADING_1, text: 'Evidence page' }), new Paragraph({ children: [new TextRun({ text: item.title, bold: true, font: 'Arial', size: 28 })] }), new Paragraph({ text: `${item.evidenceType === 'award' ? 'Award' : 'Certificate'}${item.issuer ? ` · ${item.issuer}` : ''}${item.issueDate ? ` · Issued ${item.issueDate}` : ''}\n${item.description ?? ''}\nOwner-linked evidence ID: ${item.id}`, spacing: { after: 140 } })); }
  const file = await Packer.toBlob(new DocxDocument({ sections: [{ properties: {}, children }] })); await downloadBlob(file, filename, 'docx');
}
