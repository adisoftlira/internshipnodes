import { AuthLink } from '../components/AuthLink';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Button, Card, EmptyState, PageHeading, Tag, useToast } from '../components/ui';
import { useAuth } from '../lib/AuthContext';
import { callApi } from '../lib/api';
import { putSignedFile } from '../lib/fileUpload';
import { createLogbookPdf } from '../lib/studentJourney';

type Placement = { id: string; studentUid: string; studentName: string; studentEmail: string; studentCourse: string; studentStudyYear: string; supervisorUid: string; supervisorName: string; supervisorEmail: string; institutionId: string; institutionName: string; institutionTown: string; institutionRegion: string; organizationId: string; hostName: string; hostTown: string; hostRegion: string; hostContactEmail: string; status: string; internshipTitle: string; startDate: string | null; endDate: string | null };
type ReviewHistory = { decision?: string; note?: string; reviewerUid?: string; reviewerName?: string; reviewedAt?: string | null };
type Entry = { id: string; placementId: string; studentUid: string; week: number; dateStart: string; dateEnd: string; topic: string; theory: string; tasks: string; result: string; challenges: string; lessons: string; notes: string; hours: number; status: string; reviewNote: string; reviewedBy: string; reviewerName: string; reviewedAt: string | null; reviewHistory: ReviewHistory[]; createdAt: string | null; attachmentName?: string; attachmentContentType?: string };
type Workspace = { role: string; placements: Placement[]; entries: Entry[]; entriesMayBeTruncated?: boolean; placementsMayBeTruncated?: boolean; affiliation: { id: string; name?: string; status?: string; town?: string; region?: string } | null };
type Draft = { entryId?: string; placementId: string; week: string; dateStart: string; dateEnd: string; hours: string; topic: string; theory: string; tasks: string; result: string; challenges: string; lessons: string; notes: string };
const blankDraft: Draft = { placementId: '', week: '', dateStart: '', dateEnd: '', hours: '', topic: '', theory: '', tasks: '', result: '', challenges: '', lessons: '', notes: '' };

function dateLabel(value: string | null | undefined) { if (!value) return '—'; const date = new Date(value); return Number.isNaN(date.getTime()) ? '—' : new Intl.DateTimeFormat('en-UG', { dateStyle: 'medium' }).format(date); }
function statusText(status: string) { return status === 'signed' ? 'Supervisor signed' : status === 'pending' ? 'Awaiting supervisor review' : status === 'draft' ? 'Draft · not submitted' : status === 'returned' || status === 'changesRequested' ? 'Changes requested' : status.replace(/([A-Z])/g, ' $1'); }
function statusTone(status: string): 'neutral' | 'success' | 'warning' | 'accent' { return status === 'signed' ? 'success' : status === 'pending' ? 'warning' : status === 'returned' || status === 'changesRequested' ? 'accent' : 'neutral'; }

export function ConnectedLogbook() {
  const { user, profile } = useAuth();
  const toast = useToast();
  const [workspace, setWorkspace] = useState<Workspace>({ role: '', placements: [], entries: [], affiliation: null });
  const [draft, setDraft] = useState<Draft>(blankDraft);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [attachmentFile, setAttachmentFile] = useState<File | null>(null);
  const [attachmentBusy, setAttachmentBusy] = useState(false);
  const [openingAttachmentId, setOpeningAttachmentId] = useState('');
  const [printTarget, setPrintTarget] = useState('all');
  const [loading, setLoading] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [formError, setFormError] = useState('');

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true); setError('');
    try {
      const result = await callApi<Workspace>('getMyLogbookWorkspace');
      setWorkspace(result);
      setDraft((current) => ({ ...current, placementId: current.placementId || result.placements.find((item) => item.status === 'active')?.id || '' }));
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Logbook records could not be loaded.'); }
    finally { setLoading(false); }
  }, [user]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { const handleAfterPrint = () => setPrintTarget('all'); window.addEventListener('afterprint', handleAfterPrint); return () => window.removeEventListener('afterprint', handleAfterPrint); }, []);

  function updateDraft<K extends keyof Draft>(key: K, value: Draft[K]) { setDraft((current) => ({ ...current, [key]: value })); }
  function entryPayload() { return { ...draft, week: Number(draft.week), hours: draft.hours === '' ? '' : Number(draft.hours) }; }

  async function saveDraft() {
    setFormError(''); setPending(true);
    try {
      const result = await callApi<{ id: string }>('saveLogbookDraft', entryPayload());
      toast('Logbook draft saved.');
      setDraft((current) => ({ ...current, entryId: result.id }));
      await load();
    } catch (cause) { setFormError(cause instanceof Error ? cause.message : 'The draft could not be saved.'); }
    finally { setPending(false); }
  }

  async function submitEntry(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setFormError(''); setPending(true);
    try {
      await callApi('submitLogbookEntry', entryPayload());
      setDraft((current) => ({ ...blankDraft, placementId: current.placementId }));
      toast('Logbook entry submitted for supervisor review.'); await load();
    } catch (cause) { setFormError(cause instanceof Error ? cause.message : 'The entry could not be submitted.'); }
    finally { setPending(false); }
  }

  function editEntry(entry: Entry) {
    setDraft({ entryId: entry.id, placementId: entry.placementId, week: String(entry.week), dateStart: entry.dateStart || '', dateEnd: entry.dateEnd || '', hours: String(entry.hours ?? ''), topic: entry.topic || '', theory: entry.theory || '', tasks: entry.tasks || '', result: entry.result || '', challenges: entry.challenges || '', lessons: entry.lessons || '', notes: entry.notes || '' });
    setFormError(''); document.getElementById('logbook-entry-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  async function uploadAttachment() {
    if (!draft.entryId) { setFormError('Save the entry as a draft before attaching a file.'); return; }
    if (!attachmentFile) { setFormError('Choose a file before uploading.'); return; }
    setAttachmentBusy(true); setFormError('');
    try {
      const upload = await callApi<{ uploadUrl: string; path: string }>('createLogbookAttachmentUpload', { entryId: draft.entryId, placementId: draft.placementId, fileName: attachmentFile.name, contentType: attachmentFile.type, size: attachmentFile.size });
      await putSignedFile(upload.uploadUrl, attachmentFile);
      await callApi('completeLogbookAttachmentUpload', { entryId: draft.entryId, placementId: draft.placementId, path: upload.path, fileName: attachmentFile.name, contentType: attachmentFile.type, size: attachmentFile.size });
      toast('Private logbook attachment uploaded.'); setAttachmentFile(null); await load();
    } catch (cause) { setFormError(cause instanceof Error ? cause.message : 'The attachment could not be uploaded.'); }
    finally { setAttachmentBusy(false); }
  }
  async function openAttachment(entry: Entry) {
    const popup = window.open('about:blank', '_blank');
    if (!popup) { setFormError('Allow pop-ups for this site to open the private attachment.'); return; }
    popup.opener = null;
    setOpeningAttachmentId(entry.id);
    setFormError('');
    try {
      const result = await callApi<{ url: string }>('getLogbookAttachmentDownload', { entryId: entry.id });
      popup.location.replace(result.url);
    } catch (cause) {
      popup.close();
      setFormError(cause instanceof Error ? cause.message : 'The attachment is not available to your account.');
    } finally { setOpeningAttachmentId(''); }
  }
  async function reviewEntry(entry: Entry, decision: 'signed' | 'returned') {
    const note = (notes[entry.id] ?? '').trim();
    if (!note) { setFormError('Add a review comment before signing or returning an entry.'); return; }
    if (decision === 'signed' && !window.confirm('Record your supervisor sign-off for this entry? This is an in-app review record, not a certified digital signature.')) return;
    setFormError(''); setPending(true);
    try {
      await callApi('reviewLogbookEntry', { entryId: entry.id, decision, note });
      setNotes((current) => ({ ...current, [entry.id]: '' })); toast(decision === 'signed' ? 'Supervisor sign-off recorded.' : 'Entry returned for correction.'); await load();
    } catch (cause) { setFormError(cause instanceof Error ? cause.message : 'The review could not be saved.'); }
    finally { setPending(false); }
  }

  function printEntries(target: string) {
    if (profile?.role === 'student') {
      const selected = target === 'all' ? visibleEntries : visibleEntries.filter((entry) => entry.id === target);
      const pdf = createLogbookPdf(target === 'all' ? 'Full student logbook' : `Logbook entry · Week ${selected[0]?.week ?? ''}`, selected.map((entry) => ({
        week: entry.week, topic: entry.topic, dateStart: entry.dateStart, dateEnd: entry.dateEnd, hours: entry.hours,
        placementTitle: placementFor(entry.placementId)?.internshipTitle, hostName: placementFor(entry.placementId)?.hostName, supervisorName: placementFor(entry.placementId)?.supervisorName,
        status: entry.status, theory: entry.theory, tasks: entry.tasks, result: entry.result, challenges: entry.challenges,
        lessons: entry.lessons, notes: entry.notes, reviewNote: entry.reviewNote, reviewerName: entry.reviewerName, reviewedAt: entry.reviewedAt,
      })));
      const url = URL.createObjectURL(pdf);
      const anchor = document.createElement('a'); anchor.href = url; anchor.download = target === 'all' ? 'internshipnodes-logbook.pdf' : `internshipnodes-logbook-week-${selected[0]?.week ?? 'entry'}.pdf`; anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      return;
    }
    setPrintTarget(target);
    window.setTimeout(() => window.print(), 100);
  }

  if (!user) return <Card className="notice-card"><PageHeading eyebrow="Digital logbook" title="Sign in to use your logbook" description="Your logbook is private to your account. Sign in to view entries and supervisor review records." /><AuthLink className="button button--primary" to="/login">Sign in</AuthLink></Card>;
  if (!profile || profile.status !== 'active') return <Card role="status"><p>Your logbook is unavailable until your account is active.</p></Card>;
  if (!['student', 'hostSupervisor', 'universityCoordinator'].includes(profile.role)) return <Card><EmptyState title="No logbook workspace for this role">Use the admin dashboard to review records assigned for administrative follow-up. Administrators cannot sign on behalf of host supervisors.</EmptyState></Card>;

  const isStudent = profile.role === 'student';
  const isSupervisor = profile.role === 'hostSupervisor';
  const isCoordinator = profile.role === 'universityCoordinator';
  const myPlacements = workspace.placements.filter((item) => isStudent ? item.studentUid === profile.uid : item.status !== 'archived');
  const visibleEntries = workspace.entries.filter((item) => isStudent ? item.studentUid === profile.uid : true).slice().sort((a, b) => a.week - b.week);
  const placementFor = (placementId: string) => workspace.placements.find((item) => item.id === placementId);
  const entryForPrint = (entry: Entry) => printTarget === 'all' || printTarget === entry.id;

  return <>
    <PageHeading eyebrow="Practical learning · Uganda" title="Weekly logbook" description={isStudent ? 'Save drafts, record weekly learning, and submit entries to your assigned host supervisor.' : isSupervisor ? 'Review entries only for placements assigned to your supervisor account.' : 'Monitor entries only for placements in your institution; host supervisors retain sign-off authority.'} action={<div className="cluster"><Button variant="secondary" onClick={() => printEntries('all')} disabled={visibleEntries.length === 0}>{isStudent && (workspace.entriesMayBeTruncated || workspace.placementsMayBeTruncated) ? 'Download available entries PDF' : isStudent ? 'Download full logbook PDF' : 'Print / save full logbook PDF'}</Button><Tag>{isStudent ? 'Student workspace' : isSupervisor ? 'Supervisor workspace' : 'Coordinator view'}</Tag></div>} />
    {loading && <p className="form-hint" role="status" aria-live="polite">Loading your logbook entries…</p>}{error && <p className="form-alert" role="alert">{error} <Button size="small" onClick={() => void load()}>Try again</Button></p>}{formError && <p className="form-alert" role="alert">{formError}</p>}
    {isStudent && (workspace.entriesMayBeTruncated || workspace.placementsMayBeTruncated) && <p className="form-hint" role="status">Some older records are outside this workspace's retrieval bound (100 placements, up to 2,000 entries per placement). The PDF includes only entries currently loaded here; it is not a complete logbook if those bounds were reached.</p>}
    <Card className="notice-card"><p className="strong">Private placement records</p><p className="muted small">Students may edit their own draft or returned entries and download their own logbook at any placement stage. Only the assigned host supervisor can sign off. Coordinator access is institution-scoped and read-only for logbook approvals.</p></Card>
    <section className="section grid grid--wide" aria-label="Logbook entries and submission form">
      <div className="stack"><div className="section-heading"><div><h2>{isStudent ? 'Your weekly entries' : 'Entries in your assigned scope'}</h2><p className="muted small">{visibleEntries.length} {visibleEntries.length === 1 ? 'entry' : 'entries'}</p></div></div>
        {visibleEntries.length ? visibleEntries.map((entry) => {
          const placement = placementFor(entry.placementId);
          return <Card id={`logbook-entry-${entry.id}`} key={entry.id} className="logbook-entry"><div className="cluster cluster--between"><div><p className="eyebrow">Week {entry.week} · {entry.hours} hours · {entry.dateStart || 'date not set'}{entry.dateEnd ? ` to ${entry.dateEnd}` : ''}</p><h3>{entry.topic || 'Weekly learning entry'}</h3><p className="muted small">{placement?.internshipTitle || 'Field placement'} · {placement?.hostName || 'Host not listed'}</p></div><Tag tone={statusTone(entry.status)}>{statusText(entry.status)}</Tag></div>
            {entry.theory && <div className="detail-block"><strong>Theory or knowledge applied</strong><p>{entry.theory}</p></div>}
            {entry.tasks && <div className="detail-block"><strong>Activities and tasks</strong><p>{entry.tasks}</p></div>}
            {entry.result && <div className="detail-block"><strong>Results</strong><p>{entry.result}</p></div>}
            {entry.challenges && <div className="detail-block"><strong>Challenges</strong><p>{entry.challenges}</p></div>}
            {entry.lessons && <div className="detail-block"><strong>Lessons learned</strong><p>{entry.lessons}</p></div>}
            {entry.notes && <div className="detail-block"><strong>Supporting notes</strong><p>{entry.notes}</p></div>}
            {entry.reviewNote && <div className="form-alert"><strong>Review comment</strong><p>{entry.reviewNote}</p>{entry.reviewedAt && <p className="muted small">Reviewed by {entry.reviewerName || 'reviewer'} · {dateLabel(entry.reviewedAt)} · in-app review record, not a certified digital signature.</p>}</div>}
            {entry.attachmentName && (isSupervisor || isStudent) && <div className="detail-block"><strong>Private attachment</strong><p>{entry.attachmentName}</p><Button size="small" variant="secondary" disabled={Boolean(openingAttachmentId)} onClick={() => void openAttachment(entry)}>{openingAttachmentId === entry.id ? 'Opening attachment…' : 'Open attachment'}</Button></div>}
            {entry.reviewHistory.length > 0 && <div className="detail-block"><strong>Previous review history</strong>{entry.reviewHistory.map((review, index) => <p key={`${entry.id}-review-${index}`} className="muted small">{statusText(review.decision || 'reviewed')} · {review.reviewerName || 'reviewer'} · {dateLabel(review.reviewedAt ?? null)}{review.note ? ` · ${review.note}` : ''}</p>)}</div>}
            {isStudent && ['draft', 'returned', 'changesRequested'].includes(entry.status) && <Button size="small" variant="secondary" className="mt-10" onClick={() => editEntry(entry)}>Edit {entry.status === 'draft' ? 'draft' : 'returned entry'}</Button>}
            {isSupervisor && entry.status === 'pending' && <div className="form-stack section"><label htmlFor={`review-${entry.id}`}>Review comment<textarea id={`review-${entry.id}`} maxLength={1000} rows={3} value={notes[entry.id] ?? ''} onChange={(event) => setNotes({ ...notes, [entry.id]: event.target.value })} /></label><div className="cluster"><Button variant="primary" disabled={pending} onClick={() => void reviewEntry(entry, 'signed')}>Record sign-off</Button><Button variant="secondary" disabled={pending} onClick={() => void reviewEntry(entry, 'returned')}>Request changes</Button></div></div>}
            {isCoordinator && <p className="form-hint">Monitoring only. Coordinator accounts cannot approve or sign this entry.</p>}
            <div className="cluster logbook-screen-controls cluster logbook-screen-controls mt-12"><Button size="small" variant="secondary" onClick={() => printEntries(entry.id)}>{isStudent ? 'Download entry PDF' : 'Print / save entry PDF'}</Button></div>
          </Card>;
        }) : <Card><EmptyState title={loading ? 'Loading entries' : 'No logbook entries yet'}>{isStudent ? 'Start a draft or submit a weekly entry for one of your active placements.' : 'Entries will appear when students submit a logbook for a placement in your scope.'}</EmptyState></Card>}
      </div>

      {isStudent && <Card id="logbook-entry-form"><p className="eyebrow">Student self-service</p><h2 className="text-lg">{draft.entryId ? 'Edit your entry' : 'Add a weekly entry'}</h2>{myPlacements.filter((item) => item.status === 'active').length === 0 ? <p className="muted small muted small mt-10">You need an active placement before you can create a logbook entry.</p> : <form className="form-stack form-stack mt-14" onSubmit={submitEntry}>
        <label>Placement<select required value={draft.placementId} onChange={(event) => updateDraft('placementId', event.target.value)}>{myPlacements.filter((item) => item.status === 'active').map((item) => <option key={item.id} value={item.id}>{item.internshipTitle} · {item.hostName || 'Host'}</option>)}</select></label>
        <div className="form-row"><label>Week number<input required type="number" min="1" max="52" step="1" value={draft.week} onChange={(event) => updateDraft('week', event.target.value)} /></label><label>Hours worked<input type="number" min="0" max="168" step="0.5" value={draft.hours} onChange={(event) => updateDraft('hours', event.target.value)} /></label></div>
        <div className="form-row"><label>Week start<input type="date" value={draft.dateStart} onChange={(event) => updateDraft('dateStart', event.target.value)} /></label><label>Week end<input type="date" value={draft.dateEnd} onChange={(event) => updateDraft('dateEnd', event.target.value)} /></label></div>
        <label>Learning focus<input maxLength={120} value={draft.topic} onChange={(event) => updateDraft('topic', event.target.value)} /></label>
        <label>Theory or knowledge applied<textarea maxLength={1500} rows={3} value={draft.theory} onChange={(event) => updateDraft('theory', event.target.value)} /></label>
        <label>Activities and tasks<textarea maxLength={2000} rows={4} value={draft.tasks} onChange={(event) => updateDraft('tasks', event.target.value)} /></label>
        <label>Results<textarea maxLength={1500} rows={3} value={draft.result} onChange={(event) => updateDraft('result', event.target.value)} /></label>
        <label>Challenges<textarea maxLength={1500} rows={3} value={draft.challenges} onChange={(event) => updateDraft('challenges', event.target.value)} /></label>
        <label>Lessons learned<textarea maxLength={1500} rows={3} value={draft.lessons} onChange={(event) => updateDraft('lessons', event.target.value)} /></label>
        <label>Supporting notes<textarea maxLength={1500} rows={3} value={draft.notes} onChange={(event) => updateDraft('notes', event.target.value)} /></label>
        <label>Supporting attachment <span className="muted">(PDF, Word, JPG or PNG · max 8 MB · private)</span><input type="file" accept=".pdf,.doc,.docx,.jpg,.jpeg,.png,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,image/jpeg,image/png" onChange={(event) => setAttachmentFile(event.target.files?.[0] ?? null)} /></label>{draft.entryId && <Button type="button" size="small" variant="secondary" disabled={attachmentBusy || !attachmentFile} onClick={() => void uploadAttachment()}>{attachmentBusy ? 'Uploading…' : 'Upload private attachment'}</Button>}
        <p className="form-hint">Saving keeps this entry private as a draft. Submission requires dates, a learning focus, theory, activities, lessons, and hours. Attachment downloads are authorized server-side for the student owner, an assigned supervisor at a verified host, or an active administrator.</p>
        <div className="cluster"><Button type="button" variant="secondary" disabled={pending} onClick={() => void saveDraft()}>{pending ? 'Saving…' : 'Save draft'}</Button><Button type="submit" variant="primary" disabled={pending}>{pending ? 'Submitting…' : 'Submit for supervisor review'}</Button>{draft.entryId && <Button type="button" variant="quiet" onClick={() => setDraft({ ...blankDraft, placementId: draft.placementId })}>New entry</Button>}</div>
      </form>}</Card>}
      {isCoordinator && <Card><p className="eyebrow">Institution monitoring</p><h2 className="text-md">Coordinator access</h2><p className="muted small muted small mt-10">This view is read-only for approvals and is scoped to your institution.</p><Link className="button button--secondary button--small button button--secondary button--small mt-12" to="/coordinator">Open coordinator dashboard</Link></Card>}
    </section>

    <section className="logbook-print-area" aria-hidden="true">
      <h1>InternshipNodes · Digital Logbook</h1><p className="print-subtitle">Field attachment record · Uganda</p>
      {visibleEntries.map((entry) => { const placement = placementFor(entry.placementId); return <article id={`logbook-entry-${entry.id}`} key={entry.id} className={`logbook-print-entry${entryForPrint(entry) ? '' : ' logbook-print-hidden'}`}>
        <h2>Week {entry.week}: {entry.topic || 'Learning record'}</h2>
        <p><strong>Student:</strong> {placement?.studentName || profile.displayName || '—'} · {isStudent ? (placement?.studentEmail || profile.email || '') : ''}</p>
        <p><strong>Course / programme:</strong> {placement?.studentCourse || profile.course || '—'} · <strong>Study year:</strong> {placement?.studentStudyYear || profile.studyYear || '—'}</p>
        <p><strong>Institution:</strong> {placement?.institutionName || '—'} · {placement?.institutionTown || ''}, {placement?.institutionRegion || ''}</p>
        <p><strong>Host organisation:</strong> {placement?.hostName || '—'} · {placement?.hostTown || ''}, {placement?.hostRegion || ''} · {placement?.hostContactEmail || ''}</p>
        <p><strong>Supervisor:</strong> {placement?.supervisorName || '—'} · {placement?.supervisorEmail || ''}</p>
        <p><strong>Placement:</strong> {placement?.internshipTitle || '—'} · {dateLabel(placement?.startDate)} – {dateLabel(placement?.endDate)}</p>
        <p><strong>Week dates:</strong> {entry.dateStart || '—'} to {entry.dateEnd || '—'} · <strong>Hours:</strong> {entry.hours}</p>
        <div className="print-field"><strong>Theory / knowledge applied</strong><p>{entry.theory || '—'}</p></div>
        <div className="print-field"><strong>Activities and tasks</strong><p>{entry.tasks || '—'}</p></div>
        <div className="print-field"><strong>Results</strong><p>{entry.result || '—'}</p></div>
        <div className="print-field"><strong>Challenges</strong><p>{entry.challenges || '—'}</p></div>
        <div className="print-field"><strong>Lessons learned</strong><p>{entry.lessons || '—'}</p></div>
        {entry.notes && <div className="print-field"><strong>Supporting notes</strong><p>{entry.notes}</p></div>}
        {entry.reviewNote && <div className="print-field"><strong>Review comment</strong><p>{entry.reviewNote}{entry.reviewerName ? ` — ${entry.reviewerName}` : ''}</p></div>}
        {entry.reviewHistory.length > 0 && <div className="print-field"><strong>Previous review history</strong>{entry.reviewHistory.map((review, index) => <p key={`${entry.id}-print-review-${index}`}>{statusText(review.decision || 'reviewed')} · {review.reviewerName || 'reviewer'} · {dateLabel(review.reviewedAt ?? null)}{review.note ? ` · ${review.note}` : ''}</p>)}</div>}
        <p><strong>Recorded status:</strong> {statusText(entry.status)}{entry.reviewedAt ? ` · ${dateLabel(entry.reviewedAt)}` : ''}</p>
        {entry.status === 'signed' && <p className="print-notice">This status records an in-app supervisor review; it is not a legally certified digital signature.</p>}
        <div className="print-signatures"><div><strong>Student signature</strong><span>Name: ______________________________</span><span>Date: ______________________________</span></div><div><strong>Host supervisor signature</strong><span>Name: ______________________________</span><span>Signature: ___________________________</span><span>Date: ______________________________</span></div><div><strong>Institution / coordinator</strong><span>Comments: __________________________</span><span>Signature: ___________________________</span><span>Date: ______________________________</span></div></div>
      </article>; })}
    </section>
  </>;
}
