import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Button, Card, EmptyState, MetricCard, PageHeading, Tag } from '../components/ui';
import { useAuth } from '../lib/AuthContext';
import { callApi } from '../lib/api';
import { WorkspaceHeader } from '../components/WorkspaceLayout';

type Configuration = { id?: string; version?: number; programmeKey?: string | null; status?: string; configuration?: Record<string, unknown> };
type Analytics = { metrics: Record<string, number | null>; scope: { institutionId: string; programmeKey: string; placementStatus: string | null }; completeness?: { complete: boolean; rowCounts: Record<string, number> }; generatedAt: string };
type InstitutionReport = { reportType: string; institutionId: string; programmeKey: string | null; generatedAt: string; rowCounts: Record<string, number>; completeness: { complete: boolean; totalRows: number }; placements: Array<Record<string, unknown>>; dailyRecords: Array<Record<string, unknown>>; assessments: Array<Record<string, unknown>>; visits: Array<Record<string, unknown>> };
type InstitutionProfile = { id: string; name: string; type?: string | null; industry?: string | null; town?: string | null; region?: string | null; address?: string | null; website?: string | null; description?: string | null; contactEmail?: string | null; officialEmail?: string | null; officialPhone?: string | null; accreditationDetails?: string | null; logoUrl?: string | null; coverUrl?: string | null };
function editableInstitution(item: InstitutionProfile) { return { name: item.name, type: item.type ?? '', industry: item.industry ?? '', town: item.town ?? '', region: item.region ?? '', address: item.address ?? '', website: item.website ?? '', description: item.description ?? '', contactEmail: item.contactEmail ?? '', officialEmail: item.officialEmail ?? '', officialPhone: item.officialPhone ?? '', accreditationDetails: item.accreditationDetails ?? '' }; }
type Workspace = { configurations: Configuration[]; programmes: Array<Record<string, unknown>>; reportTemplates: Array<Record<string, unknown>>; logbookTemplates: Array<Record<string, unknown>> };

const defaultConfig = {
  programmeKey: '', requiredInternshipHours: '160', weeklyReportingFrequency: '1', supervisionFrequencyDays: '30', attendanceRule: 'daily', approvalWorkflow: 'hostSupervisor',
  activityCategories: 'orientation, technical, administrative, community, other', requiredStudentInformation: 'course, studyYear, emergencyContact', dailyEntryFields: 'activity_date, title, work_description, hours_spent', mandatoryFields: 'activity_date, title, work_description, hours_spent', evidenceRequirements: 'Evidence is required for externally assessed work.',
};

export function InstitutionConfigurationPage() {
  const { user, profile, loading: authLoading } = useAuth();
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [institution, setInstitution] = useState<InstitutionProfile | null>(null);
  const [institutionDraft, setInstitutionDraft] = useState<Record<string, string>>({});
  const [profileBusy, setProfileBusy] = useState(false);
  const [analytics, setAnalytics] = useState<Analytics | null>(null);
  const [config, setConfig] = useState(defaultConfig);
  const [programmeKey, setProgrammeKey] = useState('');
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [printReport, setPrintReport] = useState<InstitutionReport | null>(null);

  const allowed = profile?.role === 'platformAdmin' || profile?.role === 'institutionAdmin' || profile?.role === 'universityCoordinator';

  const load = useCallback(async (nextProgramme = programmeKey) => {
    setError('');
    try {
      const [loaded, summary, profileResult] = await Promise.all([
        callApi<Workspace>('getInstitutionConfiguration', nextProgramme ? { programmeKey: nextProgramme } : {}),
        callApi<Analytics>('getInstitutionAnalytics', { filters: nextProgramme ? { programmeKey: nextProgramme } : {} }),
        callApi<{ institution: InstitutionProfile }>('getMyInstitutionProfile'),
      ]);
      setWorkspace(loaded); setAnalytics(summary);
      setInstitution(profileResult.institution); setInstitutionDraft(editableInstitution(profileResult.institution));
      const current = loaded.configurations[0]?.configuration;
      if (current) setConfig({ ...defaultConfig, ...Object.fromEntries(Object.entries(current).map(([key, value]) => [key, Array.isArray(value) ? value.join(', ') : String(value ?? '')])) } as typeof defaultConfig);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The institution workspace could not be loaded.'); }
  }, [programmeKey]);

  useEffect(() => { if (user && allowed) void load(); }, [user, allowed, load]);
  useEffect(() => {
    if (!printReport) return;
    const afterPrint = () => setPrintReport(null);
    window.addEventListener('afterprint', afterPrint);
    const frame = window.requestAnimationFrame(() => window.print());
    return () => { window.cancelAnimationFrame(frame); window.removeEventListener('afterprint', afterPrint); };
  }, [printReport]);

  async function saveInstitutionProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setProfileBusy(true); setStatus(''); setError('');
    try {
      const coordinatorFields = ['description', 'address', 'website', 'contactEmail', 'officialEmail', 'officialPhone'];
      const editableFields = profile?.role === 'universityCoordinator' ? coordinatorFields : Object.keys(institutionDraft);
      const data = Object.fromEntries(editableFields.map((key) => [key, institutionDraft[key] ?? '']));
      const result = await callApi<{ institution: InstitutionProfile }>('updateMyInstitutionProfile', { data });
      setInstitution((current) => ({ ...result.institution, logoUrl: result.institution.logoUrl ?? current?.logoUrl ?? null, coverUrl: result.institution.coverUrl ?? current?.coverUrl ?? null }));
      setInstitutionDraft(editableInstitution(result.institution)); setStatus('Institution profile saved.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Institution profile could not be saved.'); }
    finally { setProfileBusy(false); }
  }
  async function uploadInstitutionImage(kind: 'logo' | 'cover', file: File) { setProfileBusy(true); setError(''); try { const upload = await callApi<{ uploadUrl: string; path: string; contentType: string }>('createInstitutionImageUpload', { kind, fileName: file.name, contentType: file.type, size: file.size }); const response = await fetch(upload.uploadUrl, { method: 'PUT', headers: { 'Content-Type': upload.contentType }, body: file }); if (!response.ok) throw new Error('The image upload could not be completed.'); await callApi('completeInstitutionImageUpload', { kind, path: upload.path, fileName: file.name, contentType: file.type, size: file.size }); const result = await callApi<{ institution: InstitutionProfile }>('getMyInstitutionProfile'); setInstitution(result.institution); setInstitutionDraft(editableInstitution(result.institution)); setStatus(`${kind === 'logo' ? 'Logo' : 'Cover image'} updated.`); } catch (cause) { setError(cause instanceof Error ? cause.message : 'The image could not be uploaded.'); } finally { setProfileBusy(false); } }
  async function removeInstitutionImage(kind: 'logo' | 'cover') { setProfileBusy(true); setError(''); try { await callApi('removeInstitutionImage', { kind }); const result = await callApi<{ institution: InstitutionProfile }>('getMyInstitutionProfile'); setInstitution(result.institution); setInstitutionDraft(editableInstitution(result.institution)); setStatus(`${kind === 'logo' ? 'Logo' : 'Cover image'} removed.`); } catch (cause) { setError(cause instanceof Error ? cause.message : 'The image could not be removed.'); } finally { setProfileBusy(false); } }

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
    try {
      const result = await callApi<{ report: InstitutionReport; csv?: string | null }>('generateInstitutionReport', { reportType: 'institutionSummary', format, filters: programmeKey ? { programmeKey } : {} });
      if (format === 'print') setPrintReport(result.report);
      else {
        const body = format === 'csv' ? result.csv ?? '' : JSON.stringify(result.report, null, 2);
        const blob = new Blob([body], { type: format === 'csv' ? 'text/csv;charset=utf-8' : 'application/json;charset=utf-8' });
        const url = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = url; link.download = `internshipnodes-institution-summary.${format === 'csv' ? 'csv' : 'json'}`; link.click(); URL.revokeObjectURL(url);
      }
    }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'The report could not be generated.'); }
    finally { setPending(false); }
  }

  if (authLoading) return <Card role="status">Loading your account…</Card>;
  if (!user) return <Card><PageHeading eyebrow="Institution administration" title="Sign in to continue" description="Institution configuration and analytics are restricted to authorised accounts." /><Link className="button button--primary" to="/login">Sign in</Link></Card>;
  if (!allowed) return <Card><PageHeading eyebrow="Institution administration" title="Authorisation required" description="This workspace is available to institution administrators, university coordinators, and platform administrators." /><Link className="button button--secondary" to="/dashboard">Open your workspace</Link></Card>;

  const metrics = analytics?.metrics ?? {};
  const reportPrintSections: Array<{ title: string; records: Array<Record<string, unknown>> }> = printReport ? [
    { title: 'Placements', records: printReport.placements },
    { title: 'Daily logbook records', records: printReport.dailyRecords },
    { title: 'Assessments', records: printReport.assessments },
    { title: 'Supervision visits', records: printReport.visits },
  ] : [];
  return <div className="reference-workspace">
    <WorkspaceHeader eyebrow="Institution configuration" title="Set the rules once. Keep every record trustworthy." description="Publish institution and programme settings without rewriting historical logbooks, reviews, visits, or assessments." />
    {error && <p className="form-alert" role="alert">{error}</p>}
    {status && <p className="form-hint" role="status" aria-live="polite">{status}</p>}
    <section className="grid grid--wide" aria-label="Institution analytics">
      <MetricCard label="Placements" value={metrics.placements ?? '—'} note={`${metrics.activePlacements ?? 0} active`} />
      <MetricCard label="Accumulated hours" value={metrics.accumulatedHours ?? '—'} note="Attendance totals; weekly totals only when attendance is absent" />
      <MetricCard label="Pending approvals" value={(metrics.pendingDailyRecords ?? 0) + (metrics.pendingWeeklyReports ?? 0) + (metrics.pendingAssessments ?? 0)} note="Requires review" />
      <MetricCard label="Competency gaps" value={metrics.competencyGaps ?? '—'} note={`${metrics.interventionCandidates ?? 0} intervention candidates`} />
      <MetricCard label="Average assessment" value={metrics.averageAssessmentScore === null || metrics.averageAssessmentScore === undefined ? '—' : `${metrics.averageAssessmentScore}%`} note={`${metrics.finalisedAssessments ?? 0} finalised`} />
    </section>
    {analytics?.completeness && <p className="muted small">Analytics include all paginated records in this institution scope. Counts: {Object.entries(analytics.completeness.rowCounts).map(([name, count]) => `${name}: ${count}`).join(' · ')}.</p>}
    <Card className="section"><div className="section-heading"><div><p className="eyebrow">Institution profile</p><h2>Public institution information</h2><p className="muted small">Institution administrators can manage the shared public identity. Coordinators can update permitted presentation and contact fields. Verification and administrative settings remain administrator-controlled.</p></div></div>{institution ? <form className="form-stack" onSubmit={(event) => void saveInstitutionProfile(event)}><div className="form-row"><label>Name<input required maxLength={180} disabled={profile?.role === 'universityCoordinator'} value={institutionDraft.name ?? ''} onChange={(event) => setInstitutionDraft({ ...institutionDraft, name: event.target.value })} /></label><label>Institution type<input maxLength={80} disabled={profile?.role === 'universityCoordinator'} value={institutionDraft.type ?? ''} onChange={(event) => setInstitutionDraft({ ...institutionDraft, type: event.target.value })} /></label></div><div className="form-row"><label>Industry / focus<input maxLength={120} disabled={profile?.role === 'universityCoordinator'} value={institutionDraft.industry ?? ''} onChange={(event) => setInstitutionDraft({ ...institutionDraft, industry: event.target.value })} /></label><label>Town / district<input maxLength={100} disabled={profile?.role === 'universityCoordinator'} value={institutionDraft.town ?? ''} onChange={(event) => setInstitutionDraft({ ...institutionDraft, town: event.target.value })} /></label></div><div className="form-row"><label>Region<select disabled={profile?.role === 'universityCoordinator'} value={institutionDraft.region ?? ''} onChange={(event) => setInstitutionDraft({ ...institutionDraft, region: event.target.value })}><option value="">Select region</option>{['Central', 'Eastern', 'Northern', 'Western'].map((item) => <option key={item}>{item}</option>)}</select></label><label>Website<input type="url" value={institutionDraft.website ?? ''} onChange={(event) => setInstitutionDraft({ ...institutionDraft, website: event.target.value })} /></label></div><label>Address<input maxLength={300} value={institutionDraft.address ?? ''} onChange={(event) => setInstitutionDraft({ ...institutionDraft, address: event.target.value })} /></label><div className="form-row"><label>Public contact email<input type="email" value={institutionDraft.contactEmail ?? ''} onChange={(event) => setInstitutionDraft({ ...institutionDraft, contactEmail: event.target.value })} /></label><label>Official institutional email<input type="email" value={institutionDraft.officialEmail ?? ''} onChange={(event) => setInstitutionDraft({ ...institutionDraft, officialEmail: event.target.value })} /></label></div><label>Official phone<input value={institutionDraft.officialPhone ?? ''} onChange={(event) => setInstitutionDraft({ ...institutionDraft, officialPhone: event.target.value })} /></label><label>Description<textarea rows={4} maxLength={3000} value={institutionDraft.description ?? ''} onChange={(event) => setInstitutionDraft({ ...institutionDraft, description: event.target.value })} /></label><label>Accreditation details<textarea rows={3} maxLength={2000} disabled={profile?.role === 'universityCoordinator'} value={institutionDraft.accreditationDetails ?? ''} onChange={(event) => setInstitutionDraft({ ...institutionDraft, accreditationDetails: event.target.value })} /></label><div className="form-row"><div><p className="strong">Logo</p>{institution.logoUrl && <img className="institution-profile-image institution-profile-image--logo" src={institution.logoUrl} alt="Current institution logo" />}<label className="button button--secondary button--small mt-8">Upload logo<input hidden type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => { const file = event.target.files?.[0]; if (file) void uploadInstitutionImage('logo', file); event.currentTarget.value = ''; }} /></label>{institution.logoUrl && <Button type="button" size="small" variant="danger" onClick={() => void removeInstitutionImage('logo')}>Remove</Button>}</div><div><p className="strong">Cover image</p>{institution.coverUrl && <img className="institution-profile-image institution-profile-image--cover" src={institution.coverUrl} alt="Current institution cover" />}<label className="button button--secondary button--small mt-8">Upload cover<input hidden type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => { const file = event.target.files?.[0]; if (file) void uploadInstitutionImage('cover', file); event.currentTarget.value = ''; }} /></label>{institution.coverUrl && <Button type="button" size="small" variant="danger" onClick={() => void removeInstitutionImage('cover')}>Remove</Button>}</div></div><Button type="submit" variant="primary" disabled={profileBusy}>{profileBusy ? 'Saving…' : 'Save institution profile'}</Button></form> : <p className="form-hint">Loading institution profile…</p>}</Card>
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
    <section className="grid grid--wide section" aria-label="Reports and versions"><Card><p className="eyebrow">Reports</p><h2>Institution reports</h2><p className="muted">Exports include every institution-scoped placement, daily logbook record, assessment, visit, and generation count. Print opens the rendered report for printing or saving as PDF.</p><div className="cluster"><Button size="small" onClick={() => void generateReport('json')} disabled={pending}>Export JSON</Button><Button size="small" onClick={() => void generateReport('csv')} disabled={pending}>Export CSV</Button><Button size="small" variant="quiet" onClick={() => void generateReport('print')} disabled={pending}>Print / save as PDF</Button></div></Card><Card><p className="eyebrow">History</p><h2>Published versions</h2>{workspace?.configurations.length ? <ul className="list">{workspace.configurations.map((item) => <li key={item.id}>Version {item.version} · {item.programmeKey || 'Institution default'} · <Tag tone={item.status === 'active' ? 'success' : 'neutral'}>{item.status}</Tag></li>)}</ul> : <EmptyState title="No configuration versions">Preview and publish the first institution configuration.</EmptyState>}</Card></section>
    <Card className="section"><p className="eyebrow">Governance</p><h2>Audit and reproducibility</h2><p className="muted">Configuration publication and report generation are recorded with actor, timestamp, scope, version, filters, and report type. Historical versions remain available for review.</p><p className="muted small">Analytics generated {analytics?.generatedAt ? new Date(analytics.generatedAt).toLocaleString() : '—'}.</p></Card>
    {printReport && <section className="institution-report-print print-report" aria-label="Generated institution report"><h1>InternshipNode institution report</h1><p>Report: {printReport.reportType} · Institution: {printReport.institutionId}</p><p>Programme: {printReport.programmeKey || 'All programmes'} · Generated: {new Date(printReport.generatedAt).toLocaleString()}</p><p>Rows: {printReport.completeness.totalRows} · Complete dataset: {printReport.completeness.complete ? 'Yes' : 'No'}</p>{reportPrintSections.map(({ title, records }) => { const columns = Array.from(new Set(records.flatMap((record) => Object.keys(record)))); return <section key={title}><h2>{title} ({records.length})</h2>{records.length ? <div className="table-wrap"><table><thead><tr>{columns.map((column) => <th key={column}>{column}</th>)}</tr></thead><tbody>{records.map((record, index) => <tr key={String(record.id ?? index)}>{columns.map((column) => { const value = record[column]; return <td key={column}>{value && typeof value === 'object' ? JSON.stringify(value) : String(value ?? '')}</td>; })}</tr>)}</tbody></table></div> : <p>No records in this section.</p>}</section>; })}</section>}
  </div>;
}
