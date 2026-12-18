import { callApi } from './api';

export type CvDocumentStatus = 'draft' | 'ready' | 'archived';

export type CvPersonalDetails = {
  fullName: string;
  email: string;
  phone: string;
  town: string;
  region: string;
  linkedinUrl: string;
  portfolioUrl: string;
  githubUrl: string;
};

export type CvEducationEntry = {
  id: string;
  institution: string;
  qualification: string;
  fieldOfStudy: string;
  studyYear: string;
  graduationYear: string;
  details: string;
};

export type CvWorkExperienceEntry = {
  id: string;
  employer: string;
  position: string;
  location: string;
  startDate: string;
  endDate: string;
  description: string;
};

export type CvProjectEntry = {
  id: string;
  name: string;
  role: string;
  url: string;
  description: string;
};

export type CvCertificationEntry = {
  id: string;
  name: string;
  issuer: string;
  issueDate: string;
  expiryDate: string;
  credentialUrl: string;
};

export type CvReferenceEntry = {
  id: string;
  name: string;
  position: string;
  organization: string;
  email: string;
  phone: string;
};

export type CvDocumentContent = {
  personalDetails: CvPersonalDetails;
  professionalProfile: { summary: string; targetRole: string };
  education: CvEducationEntry[];
  workExperience: CvWorkExperienceEntry[];
  skills: string[];
  projects: CvProjectEntry[];
  certifications: CvCertificationEntry[];
  references: CvReferenceEntry[];
};

export type CvDocumentSummary = {
  id: string;
  title: string;
  status: CvDocumentStatus;
  createdAt: string;
  updatedAt: string;
};

export type CvDocument = CvDocumentSummary & { content: CvDocumentContent };

export async function listMyCvDocuments() {
  return callApi<{ documents: CvDocumentSummary[] }>('getMyCvDocuments');
}

export async function getMyCvDocument(cvId: string) {
  return callApi<{ document: CvDocument }>('getMyCvDocument', { cvId });
}

export async function createMyCvDocument(title: string) {
  return callApi<{ document: CvDocumentSummary }>('createMyCvDocument', { title });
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
