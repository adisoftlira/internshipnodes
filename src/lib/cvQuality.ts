import type { CvDocumentContent } from './cvDocuments';

export type CvQualitySeverity = 'essential' | 'optional';
export type CvQualityIssue = { id: string; section: string; severity: CvQualitySeverity; message: string; suggestion: string };
export type CvQualityResult = { completionPercent: number; essentialIssues: number; optionalImprovements: number; status: 'Ready to review' | 'Needs attention' | 'Getting started'; issues: CvQualityIssue[]; sections: Array<{ id: string; label: string; complete: boolean }> };

const text = (value: unknown) => typeof value === 'string' ? value.trim() : '';
const has = (...values: unknown[]) => values.some((value) => text(value));
const issue = (issues: CvQualityIssue[], id: string, section: string, severity: CvQualitySeverity, message: string, suggestion: string) => issues.push({ id, section, severity, message, suggestion });

export function assessCvQuality(content: CvDocumentContent): CvQualityResult {
  const issues: CvQualityIssue[] = [];
  const p = content.personalDetails;
  const profile = content.professionalProfile;
  const validEducation = content.education.filter((entry) => has(entry.institution, entry.qualification, entry.fieldOfStudy));
  const filledSkills = content.skills.filter((skill) => text(skill.name));
  const validProjects = content.projects.filter((entry) => has(entry.name, entry.role));
  const validExperience = content.workExperience.filter((entry) => has(entry.employer, entry.position));
  const validCertifications = content.certifications.filter((entry) => has(entry.name, entry.issuer));

  if (!text(p.fullName)) issue(issues, 'contact-name', 'personal', 'essential', 'Your name is missing.', 'Add the name you want employers to see at the top of the CV.');
  if (!text(p.email)) issue(issues, 'contact-email', 'personal', 'essential', 'A professional email address is missing.', 'Add an email address you check regularly, such as name@example.com.');
  if (!text(p.phone)) issue(issues, 'contact-phone', 'personal', 'optional', 'No phone number is included.', 'Add a reachable phone number if it is appropriate for the roles you are targeting.');
  if (!has(profile.summary, profile.targetRole)) issue(issues, 'profile-empty', 'profile', 'essential', 'Your professional profile or objective is empty.', 'Write two to four sentences describing your direction, strengths, and the value you want to bring.');
  else if (/^(hardworking|motivated|passionate|seeking|student)$/i.test(text(profile.summary).replace(/[.!?]/g, ''))) issue(issues, 'profile-generic', 'profile', 'optional', 'Your profile uses a very generic statement.', 'Replace broad claims with evidence, for example: “Built two accessible React projects and enjoy turning user research into simple tools.”');
  if (!validEducation.length) issue(issues, 'education-empty', 'education', 'essential', 'No complete education entry is included.', 'Add your current programme, qualification, institution, or relevant training.');
  content.education.forEach((entry, index) => {
    if (has(entry.institution, entry.qualification, entry.fieldOfStudy) && !has(entry.startDate, entry.endDate, entry.studyYear, entry.graduationYear)) issue(issues, `education-dates-${entry.id}`, 'education', 'optional', `Education entry ${index + 1} has no dates or study year.`, 'Add a start/end date, current study year, or expected graduation year.');
  });
  if (!filledSkills.length) issue(issues, 'skills-empty', 'skills', 'essential', 'No skills have been added.', 'Add five to ten role-relevant skills and group technical, soft, or other competencies.');
  else if (filledSkills.length < 3) issue(issues, 'skills-sparse', 'skills', 'optional', 'Your skills section is quite short.', 'Add specific tools, methods, languages, or strengths that appear in the roles you want.');
  content.workExperience.forEach((entry, index) => {
    if (!has(entry.employer, entry.position)) issue(issues, `experience-incomplete-${entry.id}`, 'experience', 'optional', `Experience entry ${index + 1} is incomplete.`, 'Add an employer and position, or remove this empty entry.');
    else if (!has(entry.startDate, entry.endDate, entry.isCurrent)) issue(issues, `experience-dates-${entry.id}`, 'experience', 'optional', `Experience entry ${index + 1} has unclear dates.`, 'Add month/year dates or mark the role as current.');
    if (has(entry.employer, entry.position) && !has(entry.description, entry.achievements)) issue(issues, `experience-description-${entry.id}`, 'experience', 'optional', `Experience entry ${index + 1} has no contribution details.`, 'Describe what you changed, delivered, supported, or learned—not only your duties.');
  });
  content.projects.forEach((entry, index) => {
    if (!has(entry.name, entry.role)) issue(issues, `project-incomplete-${entry.id}`, 'projects', 'optional', `Project ${index + 1} is incomplete.`, 'Add a project name and your role, or remove this entry.');
    else if (!has(entry.description, entry.achievements)) issue(issues, `project-description-${entry.id}`, 'projects', 'optional', `Project ${index + 1} needs a description or outcome.`, 'Explain the problem, your contribution, and what changed because of the project.');
  });
  content.certifications.forEach((entry, index) => {
    if (!has(entry.name, entry.issuer)) issue(issues, `certification-incomplete-${entry.id}`, 'certifications', 'optional', `Certification ${index + 1} is incomplete.`, 'Add its name and issuing organisation, or remove the empty entry.');
    else if (!has(entry.issueDate, entry.expiryDate, entry.credentialUrl, entry.evidenceId)) issue(issues, `certification-details-${entry.id}`, 'certifications', 'optional', `Certification ${index + 1} has no date, credential link, or evidence ID.`, 'Add at least one verifiable detail so the achievement can be checked.');
  });
  if (validProjects.length === 0 && validExperience.length === 0) issue(issues, 'evidence-empty', 'projects', 'optional', 'There is no project or experience evidence yet.', 'Fresh graduates do not need work experience; add an academic, personal, volunteer, or community project instead.');
  const allText = [...content.education, ...content.workExperience, ...content.projects, ...content.certifications].flatMap((entry) => Object.values(entry).filter((value): value is string => typeof value === 'string' && value.trim().length > 20).map((value) => value.trim().toLowerCase()));
  const repeated = allText.find((value, index) => allText.indexOf(value) !== index);
  if (repeated) issue(issues, 'repeated-copy', 'review', 'optional', 'Some longer descriptions appear to repeat the same wording.', 'Compare repeated entries and keep the version that is most specific to each role or project.');
  const longDescription = [...content.education.map((item) => item.description), ...content.workExperience.map((item) => item.description), ...content.projects.map((item) => item.description)].find((value) => value.length > 1200);
  if (longDescription) issue(issues, 'long-description', 'review', 'optional', 'At least one description is very long for a CV.', 'Keep the strongest evidence and outcomes; move supporting detail to a portfolio or interview discussion.');

  const sections = [
    { id: 'personal', label: 'Personal information', complete: Boolean(text(p.fullName) && text(p.email)) },
    { id: 'profile', label: 'Professional profile', complete: Boolean(has(profile.summary, profile.targetRole)) },
    { id: 'education', label: 'Education', complete: validEducation.length > 0 },
    { id: 'experience', label: 'Work experience', complete: content.workExperience.length === 0 || validExperience.length === content.workExperience.length },
    { id: 'skills', label: 'Skills', complete: filledSkills.length >= 3 },
    { id: 'projects', label: 'Projects', complete: content.projects.length === 0 || validProjects.length === content.projects.length },
    { id: 'certifications', label: 'Certifications', complete: content.certifications.length === 0 || validCertifications.length === content.certifications.length },
    { id: 'references', label: 'References', complete: content.references.length === 0 || content.references.every((entry) => has(entry.name, entry.email, entry.phone)) || content.referencesAvailableOnRequest },
  ];
  const checks = sections.length + 2;
  const passed = sections.filter((section) => section.complete).length + (text(p.phone) ? 1 : 0) + (content.workExperience.length === 0 || validExperience.length > 0 ? 1 : 0);
  const completionPercent = Math.round((passed / checks) * 100);
  const essentialIssues = issues.filter((item) => item.severity === 'essential').length;
  const optionalImprovements = issues.length - essentialIssues;
  return { completionPercent, essentialIssues, optionalImprovements, status: essentialIssues ? 'Needs attention' : completionPercent >= 80 ? 'Ready to review' : 'Getting started', issues, sections };
}
