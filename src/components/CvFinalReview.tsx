import { useMemo } from 'react';
import { assessCvQuality, type CvQualityResult } from '../lib/cvQuality';
import { CV_TEMPLATES, templateLabel, type CvTemplateId } from './CvTemplates';
import type { CvDocumentContent, CvEvidence } from '../lib/cvDocuments';

export function CvFinalReview({ content, evidence, template, onEditSection, onPreview }: { content: CvDocumentContent; evidence: CvEvidence[]; template: CvTemplateId; onEditSection: (section: string) => void; onPreview: () => void }) {
  const quality: CvQualityResult = useMemo(() => assessCvQuality(content), [content]);
  const includedEvidence = evidence.filter((item) => content.certifications.some((entry) => entry.evidenceId === item.id));
  const certificatesWithoutEvidence = content.certifications.filter((entry) => entry.name.trim() && !entry.evidenceId);
  return <section className="cv-final-review stack" aria-label="Final CV review">
    <div className="cv-readiness-card">
      <div><p className="eyebrow">Transparent readiness check</p><h2>{quality.status}</h2><p className="muted small">This score reflects the information present in this CV, not your employability or likelihood of getting a job.</p></div>
      <div className="cv-readiness-score" aria-label={`${quality.completionPercent}% CV completion`}><strong>{quality.completionPercent}%</strong><span>complete</span></div>
    </div>
    <div className="grid grid--three cv-review-metrics"><div className="card"><strong>{quality.essentialIssues}</strong><span>Issues needing attention</span></div><div className="card"><strong>{quality.optionalImprovements}</strong><span>Optional improvements</span></div><div className="card"><strong>{quality.sections.filter((section) => section.complete).length}/{quality.sections.length}</strong><span>Sections complete</span></div></div>
    <div className="card stack"><div className="section-heading"><div><p className="eyebrow">Resolve before downloading</p><h2>Quality checks</h2></div><button className="button button--secondary button--small" type="button" onClick={onPreview}>Preview final document</button></div>{quality.issues.length ? <div className="cv-quality-issues">{quality.issues.map((item) => <div className={`cv-quality-issue cv-quality-issue--${item.severity}`} key={item.id}><div><strong>{item.severity === 'essential' ? 'Needs attention' : 'Suggestion'}</strong><p>{item.message}</p><small>{item.suggestion}</small></div><button className="button button--quiet button--small" type="button" onClick={() => onEditSection(item.section)}>Review section</button></div>)}</div> : <p className="form-success">No quality issues found in the current information.</p>}</div>
    <div className="card stack"><div className="section-heading"><div><p className="eyebrow">Layout confirmation</p><h2>Selected template</h2></div><button className="button button--quiet button--small" type="button" onClick={() => onEditSection('personal')}>Change template</button></div><p><strong>{templateLabel(template)}</strong> · {CV_TEMPLATES.find((item) => item.id === template)?.description}</p></div>
    <div className="card stack"><div><p className="eyebrow">Certificates and awards</p><h2>Evidence pages</h2><p className="muted small">Included evidence is kept owner-only and each selected item receives a separate evidence page in generated documents.</p></div>{includedEvidence.length ? <ul className="cv-evidence-review">{includedEvidence.map((item) => <li key={item.id}><strong>{item.title}</strong><span>{item.evidenceType} · separate evidence page confirmed</span></li>)}</ul> : <p className="cv-empty-hint">No certificate or award evidence is linked to this CV yet.</p>}{certificatesWithoutEvidence.length > 0 && <p className="form-hint">{certificatesWithoutEvidence.length} included certification{certificatesWithoutEvidence.length === 1 ? '' : 's'} have no linked evidence ID. You can still download the CV, but no separate evidence page will be added for those entries.</p>}</div>
  </section>;
}
