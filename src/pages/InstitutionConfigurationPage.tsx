import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Button, Card, EmptyState, MetricCard, PageHeading, Tag } from '../components/ui';
import { useAuth } from '../lib/AuthContext';
import { callApi } from '../lib/api';

type Configuration = { id?: string; version?: number; programmeKey?: string | null; status?: string; configuration?: Record<string, unknown> };
type Analytics = { metrics: Record<string, number | null>; scope: { institutionId: string; programmeKey: string; placementStatus: string | null }; generatedAt: string };
type Workspace = { configurations: Configuration[]; programmes: Array<Record<string, unknown>>; reportTemplates: Array<Record<string, unknown>>; logbookTemplates: Array<Record<string, unknown>> };

const defaultConfig = {
  programmeKey: '', requiredInternshipHours: '160', weeklyReportingFrequency: '1', supervisionFrequencyDays: '30', attendanceRule: 'daily', approvalWorkflow: 'hostSupervisor',
  activityCategories: 'orientation, technical, administrative, community, other', requiredStudentInformation: 'course, studyYear, emergencyContact', dailyEntryFields: 'activity_date, title, work_description, hours_spent', mandatoryFields: 'activity_date, title, work_description, hours_spent', evidenceRequirements: 'Evidence is required for externally assessed work.',
};

export function InstitutionConfigurationPage() {
  const { user, profile, loading: authLoading } = useAuth();
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [analytics, setAnalytics] = useState<Analytics | null>(null);
  const [config, setConfig] = useState(defaultConfig);
  const [programmeKey, setProgrammeKey] = useState('');
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  const allowed = profile?.role === 'platformAdmin' || profile?.role === 'institutionAdmin' || profile?.role === 'universityCoordinator';

  async function load(nextProgramme = programmeKey) {
    setError('');
    try {
      const [loaded, summary] = await Promise.all([
        callApi<Workspace>('getInstitutionConfiguration', nextProgramme ? { programmeKey: nextProgramme } : {}),
        callApi<Analytics>('getInstitutionAnalytics', { filters: nextProgramme ? { programmeKey: nextProgramme } : {} }),
      ]);
      setWorkspace(loaded); setAnalytics(summary);
      const current = loaded.configurations[0]?.configuration;
      if (current) setConfig({ ...defaultConfig, ...Object.fromEntries(Object.entries(current).map(([key, value]) => [key, Array.isArray(value) ? value.join(', ') : String(value ?? '')])) } as typeof defaultConfig);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The institution workspace could not be loaded.'); }
  }

  useEffect(() => { if (user && allowed) void load(); }, [user, allowed]);

  function setField(key: keyof typeof defaultConfig, value: string) { setConfig((current) => ({ ...current, [key]: value })); }
  async function preview() {
    setStatus(''); setError('');
    try { const result = await callApi<{ valid: boolean; warnings: string[] }>('previewInstitutionConfiguration', { data: toPayload() }); setStatus(result.valid ? `Preview valid${result.warnings.length ? `: ${result.warnings.join(' ')}` : '.'}` : 'Add at least one activity category before publishing.'); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'The configuration preview failed.'); }
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setPending(true); setStatus(''); setError('');
    try { await callApi('saveInstitutionConfiguration', { data: toPayload() }); setStatus('Published as a new version. Existing submissions keep their historical configuration.'); await load(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'The configuration could not be published.'); }
    finally { setPending(false); }
  }
  function toPayload() {
    return { ...config, programmeKey: config.programmeKey.trim() || undefined, requiredInternshipHours: Number(config.requiredInternshipHours), weeklyReportingFrequency: Number(config.weeklyReportingFrequency), supervisionFrequencyDays: Number(config.supervisionFrequencyDays), activityCategories: config.activityCategories.split(',').map((item) => item.trim()).filter(Boolean), requiredStudentInformation: config.requiredStudentInformation.split(',').map((item) => item.trim()).filter(Boolean), dailyEntryFields: config.dailyEntryFields.split(',').map((item) => item.trim()).filter(Boolean), mandatoryFields: config.mandatoryFields.split(',').map((item) => item.trim()).filter(Boolean), evidenceRequirements: { description: config.evidenceRequirements.trim() } };
  }
  async function generateReport(format: 'json' | 'csv' | 'print') {
    setPending(true); setError('');
    try { const result = await callApi<{ report: unknown; csv?: string | null }>('generateInstitutionReport', { reportType: 'institutionSummary', format, filters: programmeKey ? { programmeKey } : {} }); if (format === 'print') window.print(); else { const blob = new Blob([format === 'csv' ? result.csv ?? '' : JSON.stringify(result.report, null, 2)], { type: format === 'csv' ? 'text/csv' : 'application/json' }); const url = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = url; link.download = `internshipnodes-institution-summary.${format === 'csv' ? 'csv' : 'json'}`; link.click(); URL.revokeObjectURL(url); } }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'The report could not be generated.'); }
    finally { setPending(false); }
  }

  if (authLoading) return <Card role="status">Loading your account…</Card>;
  if (!user) return <Card><PageHeading eyebrow="Institution administration" title="Sign in to continue" description="Institution configuration and analytics are restricted to authorised accounts." /><Link className="button button--primary" to="/login">Sign in</Link></Card>;
  if (!allowed) return <Card><PageHeading eyebrow="Institution administration" title="Authorisation required" description="This workspace is available to institution administrators, university coordinators, and platform administrators." /><Link className="button button--secondary" to="/dashboard">Open your workspace</Link></Card>;

  const metrics = analytics?.metrics ?? {};
  return <div className="reference-workspace">
    <PageHeading eyebrow="Institution configuration" title="Set the rules once. Keep every record trustworthy." description="Publish institution and programme settings without rewriting historical logbooks, reviews, visits, or assessments." />
    {error && <p className="form-alert" role="alert">{error}</p>}
    {status && <p className="form-hint" role="status" aria-live="polite">{status}</p>}
    <section className="grid grid--wide" aria-label="Institution analytics">
      <MetricCard label="Placements" value={metrics.placements ?? '—'} note={`${metrics.activePlacements ?? 0} active`} />
      <MetricCard label="Accumulated hours" value={metrics.accumulatedHours ?? '—'} note="From attendance and weekly reports" />
      <MetricCard label="Pending approvals" value={(metrics.pendingDailyRecords ?? 0) + (metrics.pendingWeeklyReports ?? 0) + (metrics.pendingAssessments ?? 0)} note="Requires review" />
      <MetricCard label="Competency gaps" value={metrics.competencyGaps ?? '—'} note={`${metrics.interventionCandidates ?? 0} intervention candidates`} />
      <MetricCard label="Average assessment" value={metrics.averageAssessmentScore === null || metrics.averageAssessmentScore === undefined ? '—' : `${metrics.averageAssessmentScore}%`} note={`${metrics.finalisedAssessments ?? 0} finalised`} />
    </section>
    <Card className="section"><div className="cluster cluster--between"><div><p className="eyebrow">Configuration scope</p><h2>Institution and programme rules</h2></div><Tag tone="success">Version {workspace?.configurations[0]?.version ?? 'new'}</Tag></div><form className="form-stack" onSubmit={save}>
      <div className="form-row"><label>Programme key<input value={config.programmeKey} onChange={(event) => { setField('programmeKey', event.target.value); setProgrammeKey(event.target.value); }} placeholder="e.g. public-health" maxLength={120} /></label><label>Required internship hours<input required type="number" min="0" max="10000" value={config.requiredInternshipHours} onChange={(event) => setField('requiredInternshipHours', event.target.value)} /></label></div>
      <div className="form-row"><label>Weekly reporting frequency<input required type="number" min="1" max="52" value={config.weeklyReportingFrequency} onChange={(event) => setField('weeklyReportingFrequency', event.target.value)} /></label><label>Supervision frequency in days<input required type="number" min="1" max="365" value={config.supervisionFrequencyDays} onChange={(event) => setField('supervisionFrequencyDays', event.target.value)} /></label></div>
      <div className="form-row"><label>Attendance rule<select value={config.attendanceRule} onChange={(event) => setField('attendanceRule', event.target.value)}><option value="daily">Daily</option><option value="weekly">Weekly</option><option value="flexible">Flexible</option></select></label><label>Approval workflow<select value={config.approvalWorkflow} onChange={(event) => setField('approvalWorkflow', event.target.value)}><option value="hostSupervisor">Host supervisor</option><option value="hostAndCoordinator">Host and coordinator</option></select></label></div>
      <label>Activity categories, comma separated<input required value={config.activityCategories} onChange={(event) => setField('activityCategories', event.target.value)} /></label>
      <label>Required student information, comma separated<input value={config.requiredStudentInformation} onChange={(event) => setField('requiredStudentInformation', event.target.value)} /></label>
      <label>Daily entry fields, comma separated<input value={config.dailyEntryFields} onChange={(event) => setField('dailyEntryFields', event.target.value)} /></label>
      <label>Mandatory fields, comma separated<input value={config.mandatoryFields} onChange={(event) => setField('mandatoryFields', event.target.value)} /></label>
      <label>Evidence requirements<textarea rows={3} value={config.evidenceRequirements} onChange={(event) => setField('evidenceRequirements', event.target.value)} /></label>
      <div className="cluster"><Button type="button" variant="secondary" onClick={() => void preview()} disabled={pending}>Preview validation</Button><Button type="submit" variant="primary" disabled={pending}>{pending ? 'Publishing…' : 'Publish new version'}</Button></div>
    </form></Card>
    <section className="grid grid--wide section" aria-label="Reports and versions"><Card><p className="eyebrow">Reports</p><h2>Institution reports</h2><p className="muted">Exports include scoped placements, logbook records, assessments, visits, and generation metadata.</p><div className="cluster"><Button size="small" onClick={() => void generateReport('json')} disabled={pending}>Export JSON</Button><Button size="small" onClick={() => void generateReport('csv')} disabled={pending}>Export CSV</Button><Button size="small" variant="quiet" onClick={() => void generateReport('print')} disabled={pending}>Print report</Button></div></Card><Card><p className="eyebrow">History</p><h2>Published versions</h2>{workspace?.configurations.length ? <ul className="list">{workspace.configurations.map((item) => <li key={item.id}>Version {item.version} · {item.programmeKey || 'Institution default'} · <Tag tone={item.status === 'active' ? 'success' : 'neutral'}>{item.status}</Tag></li>)}</ul> : <EmptyState title="No configuration versions">Preview and publish the first institution configuration.</EmptyState>}</Card></section>
    <Card className="section"><p className="eyebrow">Governance</p><h2>Audit and reproducibility</h2><p className="muted">Configuration publication and report generation are recorded with actor, timestamp, scope, version, filters, and report type. Historical versions remain available for review.</p><p className="muted small">Analytics generated {analytics?.generatedAt ? new Date(analytics.generatedAt).toLocaleString() : '—'}.</p></Card>
  </div>;
}
