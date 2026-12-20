import { callApi } from './api';
import { normalizeTemplate, type CvTemplateId } from '../components/CvTemplates';

export type CvDocumentStatus = 'draft' | 'ready' | 'archived';
export type CvSkillCategory = 'technical' | 'soft' | 'other';
export type CvEvidenceDocumentType = 'academic_certificate' | 'academic_transcript' | 'diploma' | 'degree_certificate' | 'professional_certification' | 'award_recognition' | 'other_supporting';

export type CvProfessionalLink = { id: string; label: string; url: string };
export type CvPersonalDetails = {
  fullName: string;
  email: string;
  phone: string;
  town: string;
  region: string;
  linkedinUrl: string;
  portfolioUrl: string;
  githubUrl: string;
  otherLinks: CvProfessionalLink[];
};

export type CvEducationEntry = {
  id: string;
  institution: string;
  qualification: string;
  fieldOfStudy: string;
  startDate: string;
  endDate: string;
  studyYear: string;
  graduationYear: string;
  achievements: string;
  description: string;
  details: string;
  evidenceId: string;
};

export type CvWorkExperienceEntry = {
  id: string;
  employer: string;
  position: string;
  location: string;
  startDate: string;
  endDate: string;
  isCurrent: boolean;
  description: string;
  achievements: string;
};

export type CvSkillEntry = { id: string; name: string; category: CvSkillCategory };
export type CvProjectEntry = {
  id: string;
  name: string;
  role: string;
  url: string;
  technologies: string;
  description: string;
  achievements: string;
};
export type CvCertificationEntry = {
  id: string;
  name: string;
  issuer: string;
  issueDate: string;
  expiryDate: string;
  credentialUrl: string;
  evidenceId: string;
};
export type CvEvidence = { id: string; title: string; evidenceType: 'certificate' | 'award'; documentType?: CvEvidenceDocumentType | null; issuer: string; issueDate: string; expiryDate: string; description: string; verificationUrl: string; profileFileId?: string | null; downloadUrl?: string | null; fileName?: string | null; contentType?: string | null };
export type CvReferenceEntry = {
  id: string;
  name: string;
  position: string;
  organization: string;
  email: string;
  phone: string;
};
export type CvHighlightEntry = {
  id: string;
  title: string;
  organization: string;
  date: string;
  description: string;
  url: string;
  evidenceId?: string;
};

export type CvDocumentContent = {
  template: CvTemplateId;
  personalDetails: CvPersonalDetails;
  professionalProfile: { summary: string; targetRole: string };
  education: CvEducationEntry[];
  workExperience: CvWorkExperienceEntry[];
  skills: CvSkillEntry[];
  projects: CvProjectEntry[];
  certifications: CvCertificationEntry[];
  awards: CvHighlightEntry[];
  volunteering: CvHighlightEntry[];
  extracurriculars: CvHighlightEntry[];
  references: CvReferenceEntry[];
  referencesAvailableOnRequest: boolean;
};

export type CvDocumentSummary = {
  id: string;
  title: string;
  status: CvDocumentStatus;
  createdAt: string;
  updatedAt: string;
};
export type CvDocument = CvDocumentSummary & { content: CvDocumentContent };

type Dict = Record<string, unknown>;
const record = (value: unknown): Dict => value && typeof value === 'object' && !Array.isArray(value) ? value as Dict : {};
const stringValue = (value: unknown) => typeof value === 'string' ? value : '';
const entryId = (value: unknown, prefix: string, index: number) => stringValue(value).trim() || `${prefix}-${index + 1}`;

/** Normalize Phase 1 starter and saved records without discarding legacy profile-derived fields. */
export function normalizeCvContent(value: unknown): CvDocumentContent {
  const source = record(value);
  const personal = record(source.personalDetails);
  const professional = record(source.professionalProfile);
  const array = (value: unknown) => Array.isArray(value) ? value : [];

  const otherLinks: CvProfessionalLink[] = array(personal.otherLinks).map((value, index) => {
    const row = record(value);
    return { id: entryId(row.id, 'link', index), label: stringValue(row.label), url: stringValue(row.url) };
  });

  const education: CvEducationEntry[] = array(source.education).map((value, index) => {
    const row = record(value);
    const details = stringValue(row.details);
    return {
      id: entryId(row.id, 'education', index),
      institution: stringValue(row.institution),
      qualification: stringValue(row.qualification),
      fieldOfStudy: stringValue(row.fieldOfStudy),
      startDate: stringValue(row.startDate),
      endDate: stringValue(row.endDate),
      studyYear: stringValue(row.studyYear),
      graduationYear: stringValue(row.graduationYear),
      achievements: stringValue(row.achievements),
      description: stringValue(row.description) || details,
      details,
      evidenceId: stringValue(row.evidenceId),
    };
  });

  const workExperience: CvWorkExperienceEntry[] = array(source.workExperience).map((value, index) => {
    const row = record(value);
    return {
      id: entryId(row.id, 'experience', index),
      employer: stringValue(row.employer),
      position: stringValue(row.position),
      location: stringValue(row.location),
      startDate: stringValue(row.startDate),
      endDate: stringValue(row.endDate),
      isCurrent: row.isCurrent === true,
      description: stringValue(row.description),
      achievements: stringValue(row.achievements),
    };
  });

  const skills: CvSkillEntry[] = array(source.skills).map((value, index) => {
    if (typeof value === 'string') return { id: `legacy-skill-${index + 1}`, name: value, category: 'other' };
    const row = record(value);
    const category = row.category === 'technical' || row.category === 'soft' ? row.category : 'other';
    return { id: entryId(row.id, 'skill', index), name: stringValue(row.name), category };
  });

  const projects: CvProjectEntry[] = array(source.projects).map((value, index) => {
    const row = record(value);
    return {
      id: entryId(row.id, 'project', index), name: stringValue(row.name), role: stringValue(row.role), url: stringValue(row.url),
      technologies: stringValue(row.technologies), description: stringValue(row.description), achievements: stringValue(row.achievements),
    };
  });

  const certifications: CvCertificationEntry[] = array(source.certifications).map((value, index) => {
    const row = record(value);
    return {
      id: entryId(row.id, 'certification', index), name: stringValue(row.name), issuer: stringValue(row.issuer),
      issueDate: stringValue(row.issueDate), expiryDate: stringValue(row.expiryDate), credentialUrl: stringValue(row.credentialUrl), evidenceId: stringValue(row.evidenceId),
    };
  });

  const references: CvReferenceEntry[] = array(source.references).map((value, index) => {
    const row = record(value);
    return {
      id: entryId(row.id, 'reference', index), name: stringValue(row.name), position: stringValue(row.position),
      organization: stringValue(row.organization), email: stringValue(row.email), phone: stringValue(row.phone),
    };
  });
  const highlights = (key: string, prefix: string): CvHighlightEntry[] => array(source[key]).map((value, index) => {
    const row = record(value);
    return { id: entryId(row.id, prefix, index), title: stringValue(row.title), organization: stringValue(row.organization), date: stringValue(row.date), description: stringValue(row.description), url: stringValue(row.url), evidenceId: stringValue(row.evidenceId) };
  });

  return {
    template: normalizeTemplate(source.template),
    personalDetails: {
      fullName: stringValue(personal.fullName), email: stringValue(personal.email), phone: stringValue(personal.phone),
      town: stringValue(personal.town), region: stringValue(personal.region), linkedinUrl: stringValue(personal.linkedinUrl),
      portfolioUrl: stringValue(personal.portfolioUrl), githubUrl: stringValue(personal.githubUrl), otherLinks,
    },
    professionalProfile: { summary: stringValue(professional.summary), targetRole: stringValue(professional.targetRole) },
    education, workExperience, skills, projects, certifications, awards: highlights('awards', 'award'), volunteering: highlights('volunteering', 'volunteering'), extracurriculars: highlights('extracurriculars', 'extracurricular'), references,
    referencesAvailableOnRequest: source.referencesAvailableOnRequest === true,
  };
}

export async function listMyCvDocuments() {
  return callApi<{ documents: CvDocumentSummary[] }>('getMyCvDocuments');
}

export async function getMyCvDocument(cvId: string) {
  return callApi<{ document: CvDocument }>('getMyCvDocument', { cvId });
}

export async function createMyCvDocument(title: string, includeProfileDetails = true) {
  return callApi<{ document: CvDocumentSummary }>('createMyCvDocument', { title, includeProfileDetails });
}

export async function updateMyCvDocumentContent(cvId: string, content: CvDocumentContent, expectedUpdatedAt?: string) {
  return callApi<{ document: CvDocument }>('updateMyCvDocumentContent', { cvId, content: content as unknown as Record<string, unknown>, expectedUpdatedAt });
}

export async function renameMyCvDocument(cvId: string, title: string) {
  return callApi<{ document: CvDocumentSummary }>('renameMyCvDocument', { cvId, title });
}

export async function duplicateMyCvDocument(cvId: string) {
  return callApi<{ document: CvDocumentSummary }>('duplicateMyCvDocument', { cvId });
}

export async function deleteMyCvDocument(cvId: string) {
  return callApi<{ deleted: true }>('deleteMyCvDocument', { cvId });
}

export async function listMyCvEvidence() {
  return callApi<{ evidence: CvEvidence[] }>('listMyCvEvidence');
}

export async function createMyCvEvidence(values: { title: string; evidenceType: 'certificate' | 'award'; documentType?: CvEvidenceDocumentType; issuer?: string; issueDate?: string; expiryDate?: string; description?: string; verificationUrl?: string }) {
  return callApi<{ evidence: CvEvidence }>('createCvEvidence', values);
}

export async function updateMyCvEvidence(id: string, values: { documentType: CvEvidenceDocumentType; title?: string; issuer?: string; issueDate?: string; expiryDate?: string; description?: string; verificationUrl?: string }) {
  return callApi<{ evidence: CvEvidence }>('updateCvEvidence', { id, ...values });
}

export async function deleteMyCvEvidence(id: string) {
  return callApi<{ deleted: true }>('deleteMyCvEvidence', { id });
}
