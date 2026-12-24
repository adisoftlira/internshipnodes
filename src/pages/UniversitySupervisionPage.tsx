import { useCallback, useEffect, useState } from 'react';
import { AuthLink } from '../components/AuthLink';
import { Button, Card, EmptyState, PageHeading, Tag, useToast } from '../components/ui';
import { useAuth } from '../lib/AuthContext';
import { callApi } from '../lib/api';
import { WorkspaceHeader } from '../components/WorkspaceLayout';
import { PageBody } from '../components/shared/panels';

type Placement = { id: string; studentName?: string; course?: string; internshipTitle?: string; status: string; startDate?: string | null; endDate?: string | null };
type Visit = { id: string; placementId: string; visitAt: string; meetingMethod: string; location?: string | null; purpose: string; status: string; followUpDate?: string | null; followUpActions?: string | null };
type Assessment = { id: string; placementId: string; assessorRole: string; status: string; overallScore?: number | null; assessmentPeriod?: string; finalRecommendation?: string | null };
type Competency = { id: string; placementId: string; status: string; targetLevel?: string | null; progressNote?: string | null; competencies?: { name?: string; expectedProficiency?: string; assessmentCriteria?: string } };
type Workspace = { placements: Placement[]; visits: Visit[]; competencies: Competency[]; assessments: Assessment[]; metrics: { overdueVisits: number; competencyGaps: number; pendingAssessments: number; missingHours: number } };

function dateLabel(value?: string | null) { if (!value) return 'Not scheduled'; const date = new Date(value); return Number.isNaN(date.getTime()) ? 'Invalid date' : new Intl.DateTimeFormat('en-UG', { dateStyle: 'medium', timeStyle: 'short' }).format(date); }
function label(value: string) { return value.replace(/([A-Z])/g, ' $1').replace(/^./, (letter) => letter.toUpperCase()); }

export function UniversitySupervisionPage() {
  const { user, profile, loading: authLoading } = useAuth();
  const toast = useToast();
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [visitForm, setVisitForm] = useState({ placementId: '', visitAt: '', meetingMethod: 'physical', location: '', purpose: '', participants: '', observations: '', recommendations: '', followUpDate: '' });
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true); setError('');
    try { setWorkspace(await callApi<Workspace>('getMySupervisionWorkspace')); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'The supervision workspace could not be loaded.'); }
    finally { setLoading(false); }
  }, [user]);
  useEffect(() => { void load(); }, [load]);

  async function saveVisit() {
    if (!visitForm.placementId || !visitForm.visitAt || !visitForm.purpose.trim()) { setError('Choose a placement, date, and purpose before saving a visit.'); return; }
    setSaving(true); setError('');
    try { await callApi('saveCoordinatorVisit', { ...visitForm, visitAt: new Date(visitForm.visitAt).toISOString(), status: 'planned' }); toast('Supervision visit scheduled.'); setVisitForm((current) => ({ ...current, visitAt: '', purpose: '', participants: '', observations: '', recommendations: '', followUpDate: '' })); await load(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'The visit could not be saved.'); }
    finally { setSaving(false); }
  }

  if (authLoading) return <Card role="status"><p>Loading your account…</p></Card>;
  if (!user) return <Card className="notice-card"><PageHeading eyebrow="University supervision" title="Sign in to open the workspace" description="Supervision records are restricted to assigned placement participants." /><AuthLink className="button button--primary" to="/login">Sign in</AuthLink></Card>;
  if (!profile || profile.status !== 'active') return <Card role="status"><p>Your supervision workspace is unavailable until your account is active.</p></Card>;
  if (!['universityCoordinator', 'hostSupervisor', 'student'].includes(profile.role)) return <Card><EmptyState title="No supervision access">This workspace is available to students, assigned industry supervisors, and authorised university coordinators.</EmptyState></Card>;

  const metrics = workspace?.metrics ?? { overdueVisits: 0, competencyGaps: 0, pendingAssessments: 0, missingHours: 0 };
  return <>
    <WorkspaceHeader eyebrow="Universal digital internship logbook · Phase 2" title="Supervision and assessment" description="Monitor assigned placements, record visits, track learning outcomes, and review assessment progress."><div className="cluster"><Tag>{label(profile.role)}</Tag><Button variant="secondary" onClick={() => void load()} disabled={loading}>{loading ? 'Refreshing…' : 'Refresh workspace'}</Button></div></WorkspaceHeader>
    <PageBody>
    {loading && <p className="form-hint" role="status" aria-live="polite">Loading institution-scoped supervision records…</p>}
    {error && <p className="form-alert" role="alert">{error} <Button size="small" onClick={() => void load()}>Try again</Button></p>}
    <section className="ticker" aria-label="Supervision metrics"><div><b>{workspace?.placements.length ?? 0}</b><span>Assigned placements</span></div><div><b>{metrics.overdueVisits}</b><span>Overdue visits</span></div><div><b>{metrics.competencyGaps}</b><span>Competency gaps</span></div><div><b>{metrics.pendingAssessments}</b><span>Pending assessments</span></div></section>
    <section className="section grid grid--wide" aria-label="Placement monitoring"><Card><div className="section-heading"><div><p className="eyebrow">Placement monitoring</p><h2>Assigned students</h2></div><Tag>{workspace?.placements.length ?? 0}</Tag></div>{workspace?.placements.length ? <div className="stack">{workspace.placements.map((placement) => <div className="detail-block" key={placement.id}><div className="cluster cluster--between"><strong>{placement.studentName || 'Student placement'}</strong><Tag tone={placement.status === 'active' ? 'success' : 'neutral'}>{label(placement.status)}</Tag></div><p className="muted small">{placement.course || 'Programme not listed'} · {placement.internshipTitle || 'Field placement'}</p><p className="muted small">{placement.startDate || 'Start not listed'} – {placement.endDate || 'End not listed'} · Placement ID {placement.id}</p></div>)}</div> : <EmptyState title={loading ? 'Loading placements' : 'No assigned placements'}>Students appear here only within your authorised placement scope.</EmptyState>}</Card>
      <Card><div className="section-heading"><div><p className="eyebrow">Competency tracking</p><h2>Learning outcomes</h2></div><Tag>{workspace?.competencies.length ?? 0}</Tag></div>{workspace?.competencies.length ? <div className="stack">{workspace.competencies.slice(0, 20).map((item) => <div className="detail-block" key={item.id}><div className="cluster cluster--between"><strong>{item.competencies?.name || 'Competency'}</strong><Tag tone={item.status === 'achieved' ? 'success' : item.status === 'needs_support' ? 'warning' : 'neutral'}>{label(item.status)}</Tag></div><p className="muted small">Expected: {item.competencies?.expectedProficiency || item.targetLevel || 'Configured by institution'}</p>{item.progressNote && <p>{item.progressNote}</p>}<p className="muted small">Assessment criteria: {item.competencies?.assessmentCriteria || 'Not supplied'}</p></div>)}</div> : <EmptyState title="No learning outcomes assigned yet">Your institution can add programme-specific learning outcomes for these placements.</EmptyState>}</Card></section>
    <section className="section grid grid--wide" aria-label="Visits and assessments"><Card><div className="section-heading"><div><p className="eyebrow">Supervision visits</p><h2>Visit history</h2></div><Tag>{workspace?.visits.length ?? 0}</Tag></div>{workspace?.visits.length ? <div className="stack">{workspace.visits.slice(0, 20).map((visit) => <div className="detail-block" key={visit.id}><div className="cluster cluster--between"><strong>{dateLabel(visit.visitAt)}</strong><Tag tone={visit.status === 'completed' ? 'success' : 'warning'}>{label(visit.status)}</Tag></div><p>{visit.purpose} · {label(visit.meetingMethod)}</p><p className="muted small">{visit.location || 'Location not listed'}{visit.followUpDate ? ` · Follow-up ${visit.followUpDate}` : ''}</p>{visit.followUpActions && <p className="muted small"><strong>Follow-up:</strong> {visit.followUpActions}</p>}</div>)}</div> : <EmptyState title="No visits recorded">Schedule a physical or virtual visit to create the first structured supervision record.</EmptyState>}</Card>
      <Card><div className="section-heading"><div><p className="eyebrow">Structured assessment</p><h2>Assessment queue</h2></div><Tag>{workspace?.assessments.length ?? 0}</Tag></div>{workspace?.assessments.length ? <div className="stack">{workspace.assessments.slice(0, 20).map((assessment) => <div className="detail-block" key={assessment.id}><div className="cluster cluster--between"><strong>{assessment.assessmentPeriod || 'Placement assessment'}</strong><Tag tone={assessment.status === 'finalised' ? 'success' : 'warning'}>{label(assessment.status)}</Tag></div><p className="muted small">{label(assessment.assessorRole)} · {assessment.overallScore == null ? 'Not scored' : `${assessment.overallScore}%`}{assessment.finalRecommendation ? ` · ${assessment.finalRecommendation}` : ''}</p></div>)}</div> : <EmptyState title="No assessments are available yet">Assessments appear after an institution configures a rubric for the placement period.</EmptyState>}</Card></section>
    {profile.role === 'universityCoordinator' && <Card className="section" id="schedule-visit"><p className="eyebrow">Coordinator action</p><h2>Schedule a supervision visit</h2><p className="muted small">Physical and virtual visits use the same institution-scoped record and can be followed by structured actions.</p><div className="form-stack mt-14"><div className="form-row"><label>Placement<select required value={visitForm.placementId} onChange={(event) => setVisitForm({ ...visitForm, placementId: event.target.value })}><option value="">Choose placement</option>{workspace?.placements.map((placement) => <option key={placement.id} value={placement.id}>{placement.studentName || placement.id} · {placement.internshipTitle || 'Placement'}</option>)}</select></label><label>Date and time<input required type="datetime-local" value={visitForm.visitAt} onChange={(event) => setVisitForm({ ...visitForm, visitAt: event.target.value })} /></label></div><div className="form-row"><label>Meeting method<select value={visitForm.meetingMethod} onChange={(event) => setVisitForm({ ...visitForm, meetingMethod: event.target.value })}><option value="physical">Physical</option><option value="virtual">Virtual</option></select></label><label>Location or meeting link<input maxLength={500} value={visitForm.location} onChange={(event) => setVisitForm({ ...visitForm, location: event.target.value })} /></label></div><label>Purpose / agenda<input required maxLength={1000} value={visitForm.purpose} onChange={(event) => setVisitForm({ ...visitForm, purpose: event.target.value })} /></label><label>Participants<input maxLength={2000} value={visitForm.participants} onChange={(event) => setVisitForm({ ...visitForm, participants: event.target.value })} /></label><div className="form-row"><label>Observations<textarea rows={3} maxLength={5000} value={visitForm.observations} onChange={(event) => setVisitForm({ ...visitForm, observations: event.target.value })} /></label><label>Recommendations<textarea rows={3} maxLength={5000} value={visitForm.recommendations} onChange={(event) => setVisitForm({ ...visitForm, recommendations: event.target.value })} /></label></div><label>Follow-up date<input type="date" value={visitForm.followUpDate} onChange={(event) => setVisitForm({ ...visitForm, followUpDate: event.target.value })} /></label><Button variant="primary" onClick={() => void saveVisit()} disabled={saving || loading}>{saving ? 'Saving visit…' : 'Save supervision visit'}</Button></div></Card>}
    </PageBody>
  </>;
}
