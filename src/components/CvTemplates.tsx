import { Document as PdfDocument, Page, StyleSheet, Text as PdfText, View, pdf } from '@react-pdf/renderer';
import { AlignmentType, Document as DocxDocument, HeadingLevel, Packer, Paragraph, TextRun } from 'docx';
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

const pdfStyles = StyleSheet.create({ page: { padding: 42, fontFamily: 'Helvetica', fontSize: 9, color: '#252525', lineHeight: 1.35 }, header: { borderBottomWidth: 2, borderBottomColor: '#315b45', paddingBottom: 12, marginBottom: 10 }, name: { fontSize: 22, fontFamily: 'Helvetica-Bold', color: '#213c2e' }, target: { fontSize: 11, marginTop: 4, color: '#4c4c4c' }, contacts: { fontSize: 8, color: '#555', marginTop: 7 }, section: { marginTop: 10 }, sectionTitle: { fontSize: 9, fontFamily: 'Helvetica-Bold', color: '#315b45', textTransform: 'uppercase', marginBottom: 5 }, entry: { marginBottom: 6 }, row: { flexDirection: 'row', justifyContent: 'space-between' }, bold: { fontFamily: 'Helvetica-Bold' }, muted: { color: '#5f5f5f' }, pre: { whiteSpace: 'pre-wrap' } });

function PdfCv({ content, template, evidence }: { content: CvDocumentContent; template: CvTemplateId; evidence: CvEvidence[] }) {
  const data = visible(content);
  const graduate = template === 'graduate';
  const groups = graduate ? [['Education', data.education], ['Projects', data.projects], ['Skills', data.skills], ['Work experience', data.experience], ['Certifications', data.certifications], ['References', data.references]] : [['Professional profile', content.professionalProfile.summary ? [{ description: content.professionalProfile.summary }] : []], ['Education', data.education], ['Work experience', data.experience], ['Skills', data.skills], ['Projects', data.projects], ['Certifications', data.certifications], ['References', data.references]];
  const includedEvidence = evidence.filter((item) => content.certifications.some((entry) => entry.evidenceId === item.id));
  return <PdfDocument><Page size="A4" style={pdfStyles.page} wrap><View style={pdfStyles.header}><PdfText style={pdfStyles.name}>{data.personal.fullName || 'Your name'}</PdfText>{content.professionalProfile.targetRole && <PdfText style={pdfStyles.target}>{content.professionalProfile.targetRole}</PdfText>}<PdfText style={pdfStyles.contacts}>{[...data.contacts, ...data.links.map(([label, url]) => `${label}: ${url}`)].join('  ·  ')}</PdfText></View>{groups.map(([title, rows]) => Array.isArray(rows) && rows.length ? <View style={pdfStyles.section} key={String(title)} wrap><PdfText style={pdfStyles.sectionTitle}>{String(title)}</PdfText>{(rows as Array<Record<string, unknown>>).map((row, index) => <View style={pdfStyles.entry} key={String(row.id ?? index)} wrap><View style={pdfStyles.row}><PdfText style={pdfStyles.bold}>{String(row.qualification ?? row.position ?? row.name ?? row.category ?? '')}</PdfText><PdfText style={pdfStyles.muted}>{String(row.endDate ?? row.issueDate ?? '')}</PdfText></View><PdfText style={pdfStyles.muted}>{String(row.institution ?? row.employer ?? row.issuer ?? '')}</PdfText><PdfText style={pdfStyles.pre}>{String(row.description ?? (Array.isArray(row.items) ? row.items.join(' · ') : row.achievements ?? ''))}</PdfText></View>)}</View> : null)}</Page>{includedEvidence.map((item) => <Page size="A4" style={pdfStyles.page} key={item.id}><View style={pdfStyles.header}><PdfText style={pdfStyles.name}>Evidence page</PdfText><PdfText style={pdfStyles.target}>{item.title}</PdfText></View><PdfText style={pdfStyles.bold}>{item.evidenceType === 'award' ? 'Award' : 'Certificate'}</PdfText>{item.issuer && <PdfText style={pdfStyles.section}>{`Issuer: ${item.issuer}`}</PdfText>}{item.issueDate && <PdfText style={pdfStyles.section}>{`Issued: ${item.issueDate}`}</PdfText>}{item.expiryDate && <PdfText style={pdfStyles.section}>{`Expires: ${item.expiryDate}`}</PdfText>}{item.description && <PdfText style={pdfStyles.section}>{item.description}</PdfText>}{item.verificationUrl && <PdfText style={pdfStyles.section}>{`Verification: ${item.verificationUrl}`}</PdfText>}<PdfText style={pdfStyles.section}>Owner-linked evidence ID: {item.id}</PdfText></Page>)}</PdfDocument>;
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export async function createCvPdfBlob(content: CvDocumentContent, template: CvTemplateId, evidence: CvEvidence[] = []) {
  return pdf(<PdfCv content={content} template={template} evidence={evidence} />).toBlob();
}
export async function downloadCvPdf(content: CvDocumentContent, template: CvTemplateId, filename: string, evidence: CvEvidence[] = []) { downloadBlob(await createCvPdfBlob(content, template, evidence), filename); }

function docxParagraph(text: string, bold = false) { return new Paragraph({ children: [new TextRun({ text, bold, font: 'Arial', size: 20 })], spacing: { after: 100 } }); }
export async function downloadCvDocx(content: CvDocumentContent, template: CvTemplateId, filename: string, evidence: CvEvidence[] = []) {
  const data = visible(content); const children: Paragraph[] = [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: data.personal.fullName || 'Your name', bold: true, font: 'Arial', size: 32 })] }), docxParagraph(content.professionalProfile.targetRole, false), docxParagraph([...data.contacts, ...data.links.map(([label, url]) => `${label}: ${url}`)].join(' · '))];
  const groups: Array<[string, Array<Record<string, unknown>>]> = template === 'graduate' ? [['Education', data.education], ['Projects', data.projects], ['Skills', data.skills], ['Work experience', data.experience], ['Certifications', data.certifications], ['References', data.references]] : [['Professional profile', content.professionalProfile.summary ? [{ description: content.professionalProfile.summary }] : []], ['Education', data.education], ['Work experience', data.experience], ['Skills', data.skills], ['Projects', data.projects], ['Certifications', data.certifications], ['References', data.references]];
  for (const [title, rows] of groups) { if (!rows.length) continue; children.push(new Paragraph({ text: title, heading: HeadingLevel.HEADING_2, keepNext: true })); for (const row of rows) { const heading = String(row.qualification ?? row.position ?? row.name ?? row.category ?? ''); const details = [row.institution ?? row.employer ?? row.issuer, row.description ?? (Array.isArray(row.items) ? row.items.join(' · ') : row.achievements)].filter(Boolean).map(String).join('\n'); children.push(new Paragraph({ children: [new TextRun({ text: heading, bold: true, font: 'Arial', size: 21 })] }), new Paragraph({ children: [new TextRun({ text: details, font: 'Arial', size: 20 })], spacing: { after: 140 } })); } }
  for (const item of evidence.filter((candidate) => content.certifications.some((entry) => entry.evidenceId === candidate.id))) { children.push(new Paragraph({ pageBreakBefore: true, heading: HeadingLevel.HEADING_1, text: 'Evidence page' }), new Paragraph({ children: [new TextRun({ text: item.title, bold: true, font: 'Arial', size: 28 })] }), new Paragraph({ text: `${item.evidenceType === 'award' ? 'Award' : 'Certificate'}${item.issuer ? ` · ${item.issuer}` : ''}${item.issueDate ? ` · Issued ${item.issueDate}` : ''}\n${item.description ?? ''}\nOwner-linked evidence ID: ${item.id}`, spacing: { after: 140 } })); }
  const file = await Packer.toBlob(new DocxDocument({ sections: [{ properties: {}, children }] })); downloadBlob(file, filename);
}
