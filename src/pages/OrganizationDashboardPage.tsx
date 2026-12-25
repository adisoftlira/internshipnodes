import { AuthLink } from '../components/AuthLink';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Button, Card, EmptyState, PageHeading, Tag, useToast } from '../components/ui';
import { WorkspaceHeader } from '../components/WorkspaceLayout';
import { useAuth } from '../lib/AuthContext';
import { HostWorkflowPanels } from './HostWorkflowPanels';
import { callApi } from '../lib/api';

type Placement = { id: string; studentUid: string; studentName: string; studentCourse: string; supervisorUid: string; status: string; internshipTitle: string; startDate: string; endDate: string; studentCvAvailable?: boolean };
type LogbookEntry = { id: string; placementId: string; studentUid: string; week: number; topic: string; hours: number; status: string; createdAt: string | null };
type HostRequest = { id: string; titleOrField: string; internsRequired: number; requiredProgramsSkills: string; town: string; region: string; durationWeeks: number; expectedStartDate: string; applicationDeadline: string; compensation: string; supervisorName: string; supervisorEmail: string; supervisorPhone: string; additionalRequirements: string; status: string; reviewNote?: string; createdAt?: string | null };
type Notification = { id: string; title: string; message: string; href?: string; read: boolean; createdAt: string | null };
type HostSkill = { studentUid: string; placementId: string; placementTitle: string; skillId: string; name: string; category?: string; description?: string; evidenceUrl?: string | null; status?: string; reviewFeedback?: string | null; practicePercent: number; endorsedForPlacement: boolean };
type Workspace = { role: string; placements: Placement[]; entries: LogbookEntry[]; entriesMayBeTruncated?: boolean; affiliation: { id: string; name?: string; status?: string; town?: string; region?: string; contactEmail?: string } | null };
type OrganizationProfile = { id: string; name: string; type?: string | null; industry?: string | null; town?: string | null; region?: string | null; address?: string | null; website?: string | null; description?: string | null; officialPhone?: string | null; contactEmail?: string | null; status?: string | null; logoUrl?: string | null; coverUrl?: string | null };
function editableOrganization(item: OrganizationProfile): Partial<OrganizationProfile> { return { name: item.name, type: item.type ?? '', industry: item.industry ?? '', town: item.town ?? '', region: item.region ?? '', address: item.address ?? '', website: item.website ?? '', description: item.description ?? '', officialPhone: item.officialPhone ?? '', contactEmail: item.contactEmail ?? '' }; }
type RequestDraft = { titleOrField: string; internsRequired: string; requiredProgramsSkills: string; town: string; region: string; durationWeeks: string; expectedStartDate: string; applicationDeadline: string; compensation: string; supervisorName: string; supervisorEmail: string; supervisorPhone: string; additionalRequirements: string };

const emptyWorkspace: Workspace = { role: '', placements: [], entries: [], affiliation: null };
const blankRequest: RequestDraft = { titleOrField: '', internsRequired: '1', requiredProgramsSkills: '', town: '', region: 'Central', durationWeeks: '12', expectedStartDate: '', applicationDeadline: '', compensation: '', supervisorName: '', supervisorEmail: '', supervisorPhone: '', additionalRequirements: '' };

function formatDate(value: string | null | undefined) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : new Intl.DateTimeFormat('en-UG', { dateStyle: 'medium' }).format(date);
}
function sortableDate(value: string | null) { const timestamp = value ? Date.parse(value) : 0; return Number.isNaN(timestamp) ? 0 : timestamp; }
function formatStatus(value: string) { return value.replace(/([A-Z])/g, ' $1').replace(/^./, (letter) => letter.toUpperCase()); }
function statusTone(value: string): 'neutral' | 'success' | 'warning' | 'accent' { if (value === 'active' || value === 'completed' || value === 'verified' || value === 'published') return 'success'; if (value === 'pending' || value === 'underReview') return 'warning'; if (value === 'returned' || value === 'changesRequested' || value === 'rejected') return 'accent'; return 'neutral'; }

export function OrganizationDashboardPage() {
  const { user, profile, loading: authLoading } = useAuth();
  const toast = useToast();
  const scopeKey = user && profile?.role === 'hostSupervisor' && profile.status === 'active' && profile.organizationId ? `${user.id}:${profile.uid}:${profile.organizationId}` : '';
  const [workspace, setWorkspace] = useState<Workspace>(emptyWorkspace);
  const [organization, setOrganization] = useState<OrganizationProfile | null>(null);
  const [organizationDraft, setOrganizationDraft] = useState<Partial<OrganizationProfile>>({});
  const [organizationBusy, setOrganizationBusy] = useState(false);
  const [organizationMessage, setOrganizationMessage] = useState('');
  const [requests, setRequests] = useState<HostRequest[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [skills, setSkills] = useState<HostSkill[]>([]);
  const [workspaceScope, setWorkspaceScope] = useState('');
  const [draft, setDraft] = useState<RequestDraft>(blankRequest);
  const [editingRequestId, setEditingRequestId] = useState('');
  const [endorsementNotes, setEndorsementNotes] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [errorScope, setErrorScope] = useState('');
  const [formError, setFormError] = useState('');
  const [openingCvId, setOpeningCvId] = useState('');
  const [reviewPage, setReviewPage] = useState(0);
  const loadSequence = useRef(0);

  const load = useCallback(async () => {
    const sequence = ++loadSequence.current;
    if (!scopeKey) return;
    setLoading(true);
    setError('');
    try {
      const [result, organizationResult, notificationResult] = await Promise.all([
        callApi<Workspace>('getMyLogbookWorkspace'),
        callApi<{ organization: OrganizationProfile }>('getMyOrganizationProfile'),
        callApi<{ records: Notification[] }>('getMyNotifications'),
      ]);
      if (sequence !== loadSequence.current) return;
      setWorkspace(result);
      setOrganization(organizationResult.organization);
      setOrganizationDraft(editableOrganization(organizationResult.organization));
      setNotifications(notificationResult.records.slice(0, 5));
      if (result.affiliation?.status === 'verified') {
        const [requestResult, skillResult] = await Promise.all([
          callApi<{ records: HostRequest[] }>('getMyPlacementRequests'),
          callApi<{ records: HostSkill[] }>('getMySkillWorkspace'),
        ]);
        if (sequence !== loadSequence.current) return;
        setRequests(requestResult.records);
        setSkills(skillResult.records);
      } else {
        setRequests([]);
        setSkills([]);
      }
      setWorkspaceScope(scopeKey);
    } catch (cause) {
      if (sequence !== loadSequence.current) return;
      setError(cause instanceof Error ? cause.message : 'The host workspace could not be loaded.');
      setErrorScope(scopeKey);
    } finally { if (sequence === loadSequence.current) setLoading(false); }
  }, [scopeKey]);

  useEffect(() => {
    if (!scopeKey) { loadSequence.current += 1; setWorkspace(emptyWorkspace); setRequests([]); setSkills([]); setNotifications([]); setWorkspaceScope(''); setLoading(false); setError(''); setErrorScope(''); return; }
    setWorkspace(emptyWorkspace); setRequests([]); setSkills([]); setNotifications([]); setWorkspaceScope(''); setLoading(true); setError(''); setErrorScope('');
    void load();
    return () => { loadSequence.current += 1; };
  }, [scopeKey, load]);

  async function saveOrganization(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setOrganizationBusy(true); setOrganizationMessage('');
    try {
      const result = await callApi<{ organization: OrganizationProfile }>('updateMyOrganizationProfile', { data: organizationDraft });
      setOrganization((current) => ({ ...result.organization, logoUrl: result.organization.logoUrl ?? current?.logoUrl ?? null, coverUrl: result.organization.coverUrl ?? current?.coverUrl ?? null }));
      setOrganizationDraft(editableOrganization(result.organization));
      setOrganizationMessage('Organisation profile saved.'); toast('Organisation profile saved.');
    }
    catch (cause) { setOrganizationMessage(cause instanceof Error ? cause.message : 'Organisation profile could not be saved.'); }
    finally { setOrganizationBusy(false); }
  }
  async function uploadOrganizationImage(kind: 'logo' | 'cover', file: File) {
    setOrganizationBusy(true); setOrganizationMessage('');
    try { const upload = await callApi<{ uploadUrl: string; path: string; contentType: string; size: number }>('createOrganizationImageUpload', { kind, fileName: file.name, contentType: file.type, size: file.size }); const response = await fetch(upload.uploadUrl, { method: 'PUT', headers: { 'Content-Type': upload.contentType }, body: file }); if (!response.ok) throw new Error('The image upload could not be completed.'); await callApi('completeOrganizationImageUpload', { kind, path: upload.path, fileName: file.name, contentType: file.type, size: file.size }); const refreshed = await callApi<{ organization: OrganizationProfile }>('getMyOrganizationProfile'); setOrganization(refreshed.organization); setOrganizationDraft(editableOrganization(refreshed.organization)); toast(`${kind === 'logo' ? 'Logo' : 'Cover image'} updated.`); }
    catch (cause) { setOrganizationMessage(cause instanceof Error ? cause.message : 'The image could not be uploaded.'); }
    finally { setOrganizationBusy(false); }
  }
  async function removeOrganizationImage(kind: 'logo' | 'cover') { setOrganizationBusy(true); setOrganizationMessage(''); try { await callApi('removeOrganizationImage', { kind }); const refreshed = await callApi<{ organization: OrganizationProfile }>('getMyOrganizationProfile'); setOrganization(refreshed.organization); setOrganizationDraft(editableOrganization(refreshed.organization)); toast(`${kind === 'logo' ? 'Logo' : 'Cover image'} removed.`); } catch (cause) { setOrganizationMessage(cause instanceof Error ? cause.message : 'The image could not be removed.'); } finally { setOrganizationBusy(false); } }

  async function openStudentCv(placement: Placement) {
    const popup = window.open('about:blank', '_blank');
    if (!popup) { setFormError('Allow pop-ups for this site to open the private student CV.'); return; }
    popup.opener = null;
    setOpeningCvId(placement.id);
    setFormError('');
    try {
      const result = await callApi<{ url: string }>('createProfileDownload', { uid: placement.studentUid, kind: 'cv' });
      popup.location.replace(result.url);
    } catch (cause) {
      popup.close();
      setFormError(cause instanceof Error ? cause.message : 'Student attachment is unavailable.');
    } finally { setOpeningCvId(''); }
  }

  function beginResubmit(request: HostRequest) {
    setEditingRequestId(request.id);
    setDraft({ titleOrField: request.titleOrField, internsRequired: String(request.internsRequired), requiredProgramsSkills: request.requiredProgramsSkills, town: request.town, region: request.region, durationWeeks: String(request.durationWeeks), expectedStartDate: request.expectedStartDate, applicationDeadline: request.applicationDeadline, compensation: request.compensation, supervisorName: request.supervisorName, supervisorEmail: request.supervisorEmail, supervisorPhone: request.supervisorPhone, additionalRequirements: request.additionalRequirements });
    document.getElementById('host-placement-request-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  async function submitRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(''); setPending(true);
    try {
      await callApi('submitPlacementRequest', { ...(editingRequestId ? { requestId: editingRequestId } : {}), ...draft, internsRequired: Number(draft.internsRequired), durationWeeks: Number(draft.durationWeeks) });
      setDraft({ ...blankRequest, supervisorName: profile?.displayName ?? '', supervisorEmail: profile?.contactEmail ?? profile?.email ?? '', supervisorPhone: profile?.phone ?? '', town: profile?.town ?? '', region: profile?.region ?? 'Central' });
      setEditingRequestId(''); toast(editingRequestId ? 'Placement request resubmitted for review.' : 'Placement request submitted for administrator review.');
      await load();
    } catch (cause) { setFormError(cause instanceof Error ? cause.message : 'The placement request could not be submitted.'); }
    finally { setPending(false); }
  }

  async function endorseSkill(skill: HostSkill) {
    const key = `${skill.placementId}:${skill.skillId}`;
    const note = (endorsementNotes[key] ?? '').trim();
    if (!note) { setFormError('Add an endorsement note before confirming a student skill.'); return; }
    setPending(true); setFormError('');
    try {
      await callApi('createSkillEndorsement', { placementId: skill.placementId, studentUid: skill.studentUid, skillId: skill.skillId, note });
      setEndorsementNotes((current) => ({ ...current, [key]: '' })); toast('Skill endorsement recorded.'); await load();
    } catch (cause) { setFormError(cause instanceof Error ? cause.message : 'The endorsement could not be saved.'); }
    finally { setPending(false); }
  }

  async function reviewSkill(skill: HostSkill, status: 'assessed' | 'changesRequested') {
    const key = `${skill.placementId}:${skill.skillId}`;
    const note = (endorsementNotes[key] ?? '').trim();
    if (status === 'changesRequested' && !note) { setFormError('Add feedback before requesting changes.'); return; }
    setPending(true); setFormError('');
    try {
      await callApi('reviewStudentSkill', { placementId: skill.placementId, skillId: skill.skillId, status, note });
      setEndorsementNotes((current) => ({ ...current, [key]: '' }));
      toast(status === 'assessed' ? 'Skill assessment recorded.' : 'Feedback sent to the student.');
      await load();
    } catch (cause) { setFormError(cause instanceof Error ? cause.message : 'The skill review could not be saved.'); }
    finally { setPending(false); }
  }

  const hasWorkspaceForScope = Boolean(scopeKey) && workspaceScope === scopeKey;
  const currentWorkspace = hasWorkspaceForScope ? workspace : emptyWorkspace;
  const currentError = scopeKey && errorScope === scopeKey ? error : '';
  const currentLoading = Boolean(scopeKey) && !currentError && (loading || !hasWorkspaceForScope);

  if (authLoading) return <Card role="status"><p>Loading your account…</p></Card>;
  if (!user) return <Card className="notice-card"><PageHeading eyebrow="Host organisation" title="Sign in to open your workspace" description="Host-supervisor access is provided to individual accounts linked by an administrator to an organisation." /><AuthLink className="button button--primary" to="/login">Sign in</AuthLink></Card>;
  if (!profile || profile.status !== 'active') return <Card role="status"><p>Your host workspace is unavailable until your account is active.</p></Card>;
  if (profile.role !== 'hostSupervisor') return <Card className="notice-card"><PageHeading eyebrow="Host organisation" title="Host-supervisor access required" description="This workspace is available to active host-supervisor accounts linked to an organisation." /><Link className="button button--secondary" to="/dashboard">Open your dashboard</Link></Card>;
  if (!profile.organizationId) return <Card className="notice-card"><PageHeading eyebrow="Host organisation" title="Organisation link required" description="A platform administrator must link your account to an organisation before this workspace is available." /></Card>;

  const pendingEntries = currentWorkspace.entries.filter((entry) => entry.status === 'pending').slice().sort((left, right) => sortableDate(right.createdAt) - sortableDate(left.createdAt));
  const entryCounts = new Map<string, number>();
  for (const entry of currentWorkspace.entries) entryCounts.set(entry.placementId, (entryCounts.get(entry.placementId) ?? 0) + 1);
  const verified = currentWorkspace.affiliation?.status === 'verified';
  const profileFields = [organization?.name, organization?.type, organization?.industry, organization?.town, organization?.region, organization?.address, organization?.website, organization?.description, organization?.contactEmail, organization?.officialPhone];
  const profileCompletion = Math.round((profileFields.filter((value) => Boolean(String(value ?? '').trim())).length / profileFields.length) * 100);
  const requestCounts = requests.reduce<Record<string, number>>((counts, request) => ({ ...counts, [request.status]: (counts[request.status] ?? 0) + 1 }), {});

  return <><WorkspaceHeader eyebrow="Host workspace" title="Placements and applicants" description="Manage placement requests, assigned interns, logbook reviews, and observed skills."><Link className="button button--primary" to="/organization/requests/new">Request a placement</Link><Link className="button button--secondary" to="/logbook">Review logbooks</Link></WorkspaceHeader><div className="reference-workspace">
    <div className="cluster cluster--between"><strong>{currentWorkspace.affiliation?.name || profile.organizationName || 'Your organisation'}</strong><Tag tone={verified ? 'success' : 'warning'}>{verified ? 'Verified' : 'Pending verification'}</Tag></div>
    {currentLoading && <p className="form-hint section" role="status" aria-live="polite">Loading your organisation and assigned placements…</p>}
    {currentError && <p className="form-alert section" role="alert">{currentError} <Button size="small" onClick={() => void load()}>Try again</Button></p>}
    <Card className="notice-card"><div className="cluster cluster--between"><div><p className="strong">{currentWorkspace.affiliation?.name ?? profile.organizationName ?? 'Your organisation'}</p><p className="muted small">{currentWorkspace.affiliation?.town ?? profile.town ?? '—'} · {currentWorkspace.affiliation?.region ?? profile.region ?? '—'} · {currentWorkspace.affiliation?.contactEmail ?? profile.contactEmail ?? profile.email}</p><p className="muted small">You can access only your organisation and placements assigned to your supervisor account. Public listings are published by administrators after request review.</p></div><div className="cluster"><Tag tone={statusTone(currentWorkspace.affiliation?.status ?? 'pending')}>{formatStatus(currentWorkspace.affiliation?.status ?? 'verification status unavailable')}</Tag>{verified && <Link className="button button--secondary button--small" to="/profile">Edit organisation profile</Link>}<Link className="button button--secondary button--small" to="/notifications">Notifications</Link></div></div>{!verified && <p className="form-hint form-hint mt-10">Your organisation must be verified before you can request interns, supervise placements, or edit the shared profile. Contact the platform team if you need a pending or rejected organisation record corrected.</p>}</Card>
    {formError && <p className="form-alert section" role="alert">{formError}</p>}
    <section className="section grid grid--wide" aria-label="Organisation account overview"><Card><div className="cluster cluster--between"><div><p className="eyebrow">Profile readiness</p><h2 className="text-md">{profileCompletion}% complete</h2></div><Tag tone={profileCompletion === 100 ? 'success' : 'warning'}>{profileCompletion === 100 ? 'Ready to review' : 'Complete profile'}</Tag></div><p className="muted small mt-8">Complete public organisation details so administrators and students see accurate information.</p><progress className="profile-completion-bar mt-12" aria-label="Organisation profile completion" value={profileCompletion} max={100}>{profileCompletion}%</progress><a className="button button--secondary button--small mt-12" href="#organization-profile">Review profile</a></Card><Card><p className="eyebrow">Placement requests</p><h2 className="text-md">{requests.length} submitted</h2>{requests.length ? <div className="cluster mt-10">{Object.entries(requestCounts).map(([status, count]) => <Tag key={status} tone={statusTone(status)}>{formatStatus(status)} · {count}</Tag>)}</div> : <p className="muted small mt-8">Requests submitted after verification appear here with administrator feedback.</p>}<a className="button button--secondary button--small mt-12" href="#host-placement-request-form">View request workflow</a></Card><Card><div className="cluster cluster--between"><div><p className="eyebrow">Recent updates</p><h2 className="text-md">Notifications</h2></div><Link className="button button--quiet button--small" to="/notifications">View all</Link></div>{notifications.length ? <div className="stack stack--tight mt-10">{notifications.slice(0, 3).map((item) => <Link className="detail-block" key={item.id} to={item.href || '/notifications'}><strong>{item.title}</strong><span className="muted small">{item.read ? 'Read' : 'New'} · {formatDate(item.createdAt)}</span><span className="muted small">{item.message}</span></Link>)}</div> : <p className="muted small mt-8">You have no recent notifications.</p>}</Card></section>
    <section className="section" id="organization-profile"><div className="section-heading"><div><h2>Organisation profile</h2><p className="muted small">Keep the shared public profile accurate. Verification, administrative settings, and internship publishing remain administrator-controlled.</p></div></div><Card>{organization ? <form className="form-stack" onSubmit={(event) => void saveOrganization(event)}><div className="form-row"><label>Organisation name<input required maxLength={180} value={organizationDraft.name ?? ''} onChange={(event) => setOrganizationDraft({ ...organizationDraft, name: event.target.value })} /></label><label>Organisation type<input maxLength={80} value={organizationDraft.type ?? ''} onChange={(event) => setOrganizationDraft({ ...organizationDraft, type: event.target.value })} /></label></div><div className="form-row"><label>Industry<input maxLength={120} value={organizationDraft.industry ?? ''} onChange={(event) => setOrganizationDraft({ ...organizationDraft, industry: event.target.value })} /></label><label>Town / district<input maxLength={100} value={organizationDraft.town ?? ''} onChange={(event) => setOrganizationDraft({ ...organizationDraft, town: event.target.value })} /></label></div><div className="form-row"><label>Region<select value={organizationDraft.region ?? ''} onChange={(event) => setOrganizationDraft({ ...organizationDraft, region: event.target.value })}><option value="">Select region</option>{['Central', 'Eastern', 'Northern', 'Western'].map((item) => <option key={item}>{item}</option>)}</select></label><label>Website<input type="url" placeholder="https://…" value={organizationDraft.website ?? ''} onChange={(event) => setOrganizationDraft({ ...organizationDraft, website: event.target.value })} /></label></div><label>Address<input maxLength={300} value={organizationDraft.address ?? ''} onChange={(event) => setOrganizationDraft({ ...organizationDraft, address: event.target.value })} /></label><div className="form-row"><label>Public contact email<input type="email" value={organizationDraft.contactEmail ?? ''} onChange={(event) => setOrganizationDraft({ ...organizationDraft, contactEmail: event.target.value })} /></label><label>Official phone<input value={organizationDraft.officialPhone ?? ''} onChange={(event) => setOrganizationDraft({ ...organizationDraft, officialPhone: event.target.value })} /></label></div><label>Description<textarea rows={5} maxLength={3000} value={organizationDraft.description ?? ''} onChange={(event) => setOrganizationDraft({ ...organizationDraft, description: event.target.value })} /></label><div className="form-row"><div><p className="strong">Logo</p>{organization.logoUrl && <img className="organization-profile-image organization-profile-image--logo" src={organization.logoUrl} alt="Current organisation logo" />}<div className="cluster mt-8"><label className="button button--secondary button--small">Upload logo<input hidden type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => { const file = event.target.files?.[0]; if (file) void uploadOrganizationImage('logo', file); event.currentTarget.value = ''; }} /></label>{organization.logoUrl && <Button type="button" size="small" variant="danger" onClick={() => void removeOrganizationImage('logo')}>Remove</Button>}</div></div><div><p className="strong">Cover image</p>{organization.coverUrl && <img className="organization-profile-image organization-profile-image--cover" src={organization.coverUrl} alt="Current organisation cover" />}<div className="cluster mt-8"><label className="button button--secondary button--small">Upload cover<input hidden type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => { const file = event.target.files?.[0]; if (file) void uploadOrganizationImage('cover', file); event.currentTarget.value = ''; }} /></label>{organization.coverUrl && <Button type="button" size="small" variant="danger" onClick={() => void removeOrganizationImage('cover')}>Remove</Button>}</div></div></div>{organizationMessage && <p className="form-hint" role="status">{organizationMessage}</p>}<Button type="submit" variant="primary" disabled={organizationBusy}>{organizationBusy ? 'Saving…' : 'Save organisation profile'}</Button></form> : <p className="form-hint" role="status">Loading organisation profile…</p>}</Card></section>

    <div className="next"><div><span className="k k text-ink">Your next action</span><h3 className="mt-8">{pendingEntries.length ? `${pendingEntries.length} logbook ${pendingEntries.length === 1 ? 'entry needs' : 'entries need'} your review.` : verified ? 'Request placement students when you are ready.' : 'Complete organisation verification before requesting interns.'}</h3><p>{pendingEntries.length ? 'Only entries from placements assigned to your supervisor account are shown.' : 'The platform team reviews and publishes public listings.'}</p></div><Link className="button button button-ink" to={pendingEntries.length ? '/logbook' : '#host-placement-request-form'}>{pendingEntries.length ? 'Open review queue →' : 'Request placement students →'}</Link></div>
    <section className="ticker" aria-label="Host workspace metrics"><div><b>{currentWorkspace.placements.length}</b><span>Assigned placements</span></div><div><b>{currentWorkspace.placements.filter((placement) => placement.status === 'active').length}</b><span>In progress</span></div><div><b>{currentWorkspace.placements.filter((placement) => placement.status === 'completed').length}</b><span>Completed</span></div><div><b>{pendingEntries.length}</b><span>Awaiting review</span></div></section>

    <section className="section"><div className="section-heading"><div><h2>Assigned interns and placement progress</h2><p className="muted small">Only placements assigned to your supervisor account are shown.</p></div></div><Card>{currentWorkspace.placements.length ? <div className="table-wrap"><table><thead><tr><th>Student and programme</th><th>Placement</th><th>Logbook entries</th><th>Status</th></tr></thead><tbody>{currentWorkspace.placements.map((placement) => <tr key={placement.id}><td><strong>{placement.studentName || 'Student'}</strong><br /><span className="muted small">{placement.studentCourse || 'Programme not listed'}</span></td><td>{placement.internshipTitle || 'Field placement'}<br /><span className="muted small">{formatDate(placement.startDate)} – {formatDate(placement.endDate)}</span></td><td>{entryCounts.get(placement.id) ?? 0}</td><td><Tag tone={statusTone(placement.status)}>{formatStatus(placement.status || 'unknown')}</Tag></td></tr>)}</tbody></table></div> : <EmptyState title={currentLoading ? 'Loading placements' : currentError ? 'Placement records unavailable' : 'No assigned placements yet'}>{currentLoading ? 'Your placement records will appear here.' : currentError ? 'Try loading the workspace again to check for assigned placements.' : verified ? 'Placements appear here after an administrator assigns a student to your supervisor account.' : 'Placements will be available after your organisation is verified.'}</EmptyState>}</Card></section>

    <section className="section"><div className="section-heading"><div><h2>Intern progress summaries</h2><p className="muted small">Status totals, signed/pending/returned weeks, hours, and most recent submission across the logbook records available for each assigned placement.</p></div></div><div className="grid">{currentWorkspace.placements.map((placement) => { const rows = currentWorkspace.entries.filter((entry) => entry.placementId === placement.id); const count = (status: string) => rows.filter((entry) => entry.status === status).length; const weeks = (status: string) => new Set(rows.filter((entry) => entry.status === status).map((entry) => entry.week)).size; const endorsements = skills.filter((skill) => skill.placementId === placement.id && skill.endorsedForPlacement); const latest = [...rows.filter((entry) => entry.status !== 'draft')].sort((a, b) => new Date(b.createdAt ?? 0).getTime() - new Date(a.createdAt ?? 0).getTime())[0]; return <Card key={placement.id}><h3>{placement.studentName || 'Student'}</h3><p className="muted small">{placement.internshipTitle} · {formatDate(placement.startDate)} – {formatDate(placement.endDate)} · {formatStatus(placement.status)}</p><p className="small">Logbook entries: {rows.length} total · {count('signed')} signed · {count('pending')} pending · {count('returned')} returned</p><p className="small">Weeks: {weeks('signed')} signed · {weeks('pending')} pending · {weeks('returned')} returned</p><p className="small">Hours recorded: {rows.reduce((sum, entry) => sum + Number(entry.hours || 0), 0)} · Skill endorsements: {endorsements.length}{endorsements.length ? ` (${endorsements.map((skill) => skill.name).join(', ')})` : ''} · Latest submission: {latest ? `Week ${latest.week}, ${formatDate(latest.createdAt)}` : 'None'}</p><div className="cluster">{placement.studentCvAvailable && <Button size="small" variant="secondary" disabled={Boolean(openingCvId)} onClick={() => void openStudentCv(placement)}>{openingCvId === placement.id ? 'Opening CV…' : 'Open student CV (private)'}</Button>}<Link className="button button--secondary button--small" to={rows[0] ? `/logbook#logbook-entry-${rows[0].id}` : '/logbook'}>Open placement logbook</Link></div></Card>; })}</div></section>
    {currentWorkspace.entriesMayBeTruncated && <p className="form-hint section" role="status">The workspace reached its safety bound of 2,000 logbook records per assigned placement. This dashboard includes the records returned within that bound; contact an administrator if you need older records beyond it.</p>}
    <section className="section"><div className="section-heading"><div><h2>Logbooks awaiting review</h2><p className="muted small">Review, comment, and sign only entries for placements assigned to you.</p></div><Link className="button button--secondary button--small" to="/logbook">Open logbook</Link></div><Card>{pendingEntries.length ? <div className="table-wrap"><table><thead><tr><th>Week and learning focus</th><th>Student</th><th>Placement</th><th>Submitted</th></tr></thead><tbody>{pendingEntries.slice(reviewPage * 25, reviewPage * 25 + 25).map((entry) => { const placement = currentWorkspace.placements.find((item) => item.id === entry.placementId); return <tr key={entry.id}><td><Link to={`/logbook#logbook-entry-${entry.id}`}>Week {entry.week} · {entry.topic}</Link> <span className="muted small">({entry.hours} hours)</span></td><td>{placement?.studentName || 'Student'}</td><td>{placement?.internshipTitle || 'Field placement'}</td><td>{formatDate(entry.createdAt)}</td></tr>; })}</tbody></table></div> : <EmptyState title={currentLoading ? 'Loading logbooks' : 'No entries awaiting review'}>New student logbook entries for your assigned placements will appear here.</EmptyState>}{pendingEntries.length > 25 && <div className="cluster cluster--between section"><span className="muted small">Page {reviewPage + 1} of {Math.ceil(pendingEntries.length / 25)} · {pendingEntries.length} entries in this workspace</span><div className="cluster"><Button size="small" variant="secondary" disabled={reviewPage === 0} onClick={() => setReviewPage((page) => Math.max(0, page - 1))}>Previous</Button><Button size="small" variant="secondary" disabled={(reviewPage + 1) * 25 >= pendingEntries.length} onClick={() => setReviewPage((page) => page + 1)}>Next</Button></div></div>}</Card></section>

    <section className="section grid grid--wide" aria-label="Placement requests and skills">
      <Card id="host-placement-request-form"><p className="eyebrow">Administrator-reviewed placement workflow</p><h2 className="text-md">{editingRequestId ? 'Resubmit placement request' : 'Request placement students'}</h2><p className="muted small muted small mt-8">Requests are private until reviewed. Only administrators can approve and publish a public listing.</p>{verified ? <form className="form-stack form-stack mt-14" onSubmit={submitRequest}>
        <label>Placement title or field<input required maxLength={140} value={draft.titleOrField} onChange={(event) => setDraft({ ...draft, titleOrField: event.target.value })} /></label>
        <div className="form-row"><label>Number of interns<input required type="number" min="1" max="500" step="1" value={draft.internsRequired} onChange={(event) => setDraft({ ...draft, internsRequired: event.target.value })} /></label><label>Duration (weeks)<input required type="number" min="1" max="104" step="1" value={draft.durationWeeks} onChange={(event) => setDraft({ ...draft, durationWeeks: event.target.value })} /></label></div>
        <label>Required course, programme, or skills<textarea required maxLength={2000} rows={3} value={draft.requiredProgramsSkills} onChange={(event) => setDraft({ ...draft, requiredProgramsSkills: event.target.value })} /></label>
        <div className="form-row"><label>Town / district<input required maxLength={120} value={draft.town} onChange={(event) => setDraft({ ...draft, town: event.target.value })} /></label><label>Region<select value={draft.region} onChange={(event) => setDraft({ ...draft, region: event.target.value })}>{['Central', 'Eastern', 'Northern', 'Western'].map((region) => <option key={region}>{region}</option>)}</select></label></div>
        <div className="form-row"><label>Expected start date<input required type="date" value={draft.expectedStartDate} onChange={(event) => setDraft({ ...draft, expectedStartDate: event.target.value })} /></label><label>Application deadline<input required type="date" value={draft.applicationDeadline} onChange={(event) => setDraft({ ...draft, applicationDeadline: event.target.value })} /></label></div>
        <label>Compensation, stipend, or transport details<input maxLength={500} value={draft.compensation} onChange={(event) => setDraft({ ...draft, compensation: event.target.value })} placeholder="For example, monthly stipend or transport support" /></label>
        <div className="form-row"><label>Supervisor name<input required maxLength={120} value={draft.supervisorName} onChange={(event) => setDraft({ ...draft, supervisorName: event.target.value })} /></label><label>Supervisor email<input required type="email" maxLength={254} value={draft.supervisorEmail} onChange={(event) => setDraft({ ...draft, supervisorEmail: event.target.value })} /></label></div>
        <label>Supervisor phone<input maxLength={40} value={draft.supervisorPhone} onChange={(event) => setDraft({ ...draft, supervisorPhone: event.target.value })} /></label>
        <label>Additional requirements or instructions<textarea maxLength={2000} rows={3} value={draft.additionalRequirements} onChange={(event) => setDraft({ ...draft, additionalRequirements: event.target.value })} /></label>
        <div className="cluster">{editingRequestId && <Button type="button" variant="secondary" onClick={() => { setEditingRequestId(''); setDraft(blankRequest); }}>Cancel resubmission</Button>}<Button type="submit" variant="primary" disabled={pending}>{pending ? 'Submitting…' : editingRequestId ? 'Resubmit for review' : 'Submit placement request'}</Button></div>
      </form> : <p className="form-hint form-hint mt-12">Placement requests are available after organisation verification.</p>}</Card>

      <Card><p className="eyebrow">Request history</p><h2 className="text-md">Placement requests</h2>{requests.length ? <div className="stack stack mt-14">{requests.slice().sort((a, b) => sortableDate(b.createdAt ?? null) - sortableDate(a.createdAt ?? null)).map((item) => <div className="detail-block" key={item.id}><div className="cluster cluster--between"><strong>{item.titleOrField}</strong><Tag tone={statusTone(item.status)}>{formatStatus(item.status)}</Tag></div><p className="muted small">{item.internsRequired} interns · {item.durationWeeks} weeks · {item.town}, {item.region}</p><p className="muted small">Start {formatDate(item.expectedStartDate)} · deadline {formatDate(item.applicationDeadline)}</p>{item.reviewNote && <p className="form-alert form-alert mt-8">{item.reviewNote}</p>}{item.status === 'changesRequested' && <Button size="small" variant="secondary" className="mt-8" onClick={() => beginResubmit(item)}>Edit and resubmit</Button>}</div>)}</div> : <EmptyState title={verified ? 'No requests submitted' : 'Verification required'}>{verified ? 'Submitted requests will appear here with administrator review decisions.' : 'Your organisation must be verified before requests can be submitted.'}</EmptyState>}</Card>
    </section>

    <section className="section"><div className="section-heading"><div><h2>Skill assessments</h2><p className="muted small">Review skills students submitted for placements assigned to you. Endorsements record an observed skill, not a professional certification.</p></div><Link className="button button--secondary button--small" to="/skills">Open skills workspace</Link></div><Card>{skills.filter((skill) => skill.status === 'submittedForAssessment').length ? <div className="table-wrap"><table><thead><tr><th>Student</th><th>Placement</th><th>Submitted skill</th><th>Supervisor assessment</th></tr></thead><tbody>{skills.filter((skill) => skill.status === 'submittedForAssessment').map((skill) => { const placement = currentWorkspace.placements.find((item) => item.id === skill.placementId); const key = `${skill.placementId}:${skill.skillId}`; return <tr key={key}><td>{placement?.studentName || 'Student'}</td><td>{skill.placementTitle}</td><td><strong>{skill.name}</strong><br /><span className="muted small">{skill.category || 'Skill'} · {skill.practicePercent}% self-reported practice</span>{skill.description && <p className="small">{skill.description}</p>}{skill.evidenceUrl && <a href={skill.evidenceUrl} target="_blank" rel="noreferrer">Open student evidence</a>}</td><td><label>Feedback / observation note<textarea rows={2} maxLength={2000} value={endorsementNotes[key] ?? ''} onChange={(event) => setEndorsementNotes({ ...endorsementNotes, [key]: event.target.value })} /></label><div className="cluster mt-8"><Button size="small" variant="secondary" disabled={pending} onClick={() => void reviewSkill(skill, 'assessed')}>Mark assessed</Button><Button size="small" variant="primary" disabled={pending} onClick={() => void endorseSkill(skill)}>Record observed skill</Button><Button size="small" variant="quiet" disabled={pending} onClick={() => void reviewSkill(skill, 'changesRequested')}>Request changes</Button></div></td></tr>; })}</tbody></table></div> : <EmptyState title={verified ? 'No skills awaiting assessment' : 'Verification required'}>Only skills submitted by interns in your assigned placements will appear here.</EmptyState>}</Card></section>

    <HostWorkflowPanels />
    <Card className="notice-card section"><p className="strong">Need help with your host account?</p><p className="muted small">Contact the InternshipNode team about verification, supervisor assignment, or placement requests.</p><div className="cluster cluster mt-10"><Link className="button button--secondary button--small" to="/resources#connect-heading">Contact the team</Link><Link className="button button--secondary button--small" to="/notifications">Open notifications</Link></div></Card>
  </div></>;
}
