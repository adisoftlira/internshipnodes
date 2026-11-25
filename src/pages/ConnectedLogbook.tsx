import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { httpsCallable } from 'firebase/functions';
import { Button, Card, EmptyState, PageHeading, Tag, useToast } from '../components/ui';
import { useAuth } from '../lib/AuthContext';
import { functions } from '../lib/firebase';

type Placement = { id: string; studentUid: string; supervisorUid: string; status: string; internshipTitle: string };
type Entry = { id: string; placementId: string; studentUid: string; week: number; topic: string; tasks: string; result: string; hours: number; status: string; reviewNote: string; createdAt: string | null };
type Workspace = { role: string; placements: Placement[]; entries: Entry[] };
type Draft = { placementId: string; week: string; hours: string; topic: string; tasks: string; result: string };
const blankDraft: Draft = { placementId: '', week: '', hours: '', topic: '', tasks: '', result: '' };

export function ConnectedLogbook() {
  const { user, profile } = useAuth();
  const toast = useToast();
  const [workspace, setWorkspace] = useState<Workspace>({ role: '', placements: [], entries: [] });
  const [draft, setDraft] = useState<Draft>(blankDraft);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [formError, setFormError] = useState('');

  const load = useCallback(async () => {
    if (!user || !functions) return;
    setLoading(true);
    setError('');
    try {
      const getWorkspace = httpsCallable<undefined, Workspace>(functions, 'getMyLogbookWorkspace');
      const result = await getWorkspace(undefined);
      setWorkspace(result.data);
      setDraft((current) => ({ ...current, placementId: current.placementId || result.data.placements.find((item) => item.status === 'active')?.id || '' }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Logbook records could not be loaded.');
    } finally { setLoading(false); }
  }, [user]);

  useEffect(() => { void load(); }, [load]);

  async function submitEntry(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!functions) return;
    setFormError('');
    setPending(true);
    try {
      const create = httpsCallable(functions, 'createLogbookEntry');
      await create({ ...draft, week: Number(draft.week), hours: Number(draft.hours) });
      setDraft((current) => ({ ...blankDraft, placementId: current.placementId }));
      toast('Logbook entry submitted for supervisor review.');
      await load();
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : 'The entry could not be submitted.');
    } finally { setPending(false); }
  }

  async function reviewEntry(entry: Entry, decision: 'signed' | 'returned') {
    if (!functions) return;
    const note = (notes[entry.id] ?? '').trim();
    if (!note) { setFormError('Add a review note before signing or returning an entry.'); return; }
    if (decision === 'signed' && !window.confirm('Sign this entry as the assigned host supervisor?')) return;
    setFormError('');
    setPending(true);
    try {
      const review = httpsCallable(functions, 'reviewLogbookEntry');
      await review({ entryId: entry.id, decision, note });
      setNotes((current) => ({ ...current, [entry.id]: '' }));
      toast(decision === 'signed' ? 'Entry signed and recorded.' : 'Entry returned for correction.');
      await load();
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : 'The review could not be saved.');
    } finally { setPending(false); }
  }

  if (!user) return <Card className="notice-card"><PageHeading eyebrow="Digital logbook" title="Sign in to use your logbook" description="Student entries and supervisor sign-offs are saved to your account when Firebase is connected." /><Link className="button button--primary" to="/login">Sign in</Link></Card>;
  if (!profile || profile.status !== 'active') return <Card role="status"><p>Your logbook is unavailable until your account is active.</p></Card>;
  if (!['student', 'hostSupervisor', 'universityCoordinator'].includes(profile.role)) return <Card><EmptyState title="No logbook workspace for this role">Use the admin dashboard to review records assigned for administrative follow-up.</EmptyState></Card>;

  const isStudent = profile.role === 'student';
  const isSupervisor = profile.role === 'hostSupervisor';
  const myPlacements = workspace.placements.filter((item) => isStudent ? item.studentUid === user.uid : item.status !== 'archived');
  const visibleEntries = workspace.entries.filter((item) => isStudent ? item.studentUid === user.uid : true).slice().sort((a, b) => a.week - b.week);
  const placementTitle = (placementId: string) => workspace.placements.find((item) => item.id === placementId)?.internshipTitle || placementId;

  return <>
    <PageHeading eyebrow="Practical learning · Uganda" title="Weekly logbook" description={isStudent ? 'Record your weekly learning and submit entries for review by your assigned host supervisor.' : 'Review logbook entries only for placements assigned to your authenticated role and scope.'} action={<Tag>{isStudent ? 'Student workspace' : isSupervisor ? 'Supervisor workspace' : 'Coordinator view'}</Tag>} />
    {loading && <p className="form-hint" role="status" aria-live="polite">Loading scoped logbook records…</p>}{error && <p className="form-alert" role="alert">{error} <Button size="small" onClick={() => void load()}>Try again</Button></p>}{formError && <p className="form-alert" role="alert">{formError}</p>}
    <Card className="notice-card"><p className="strong">Connected account workspace</p><p className="muted small">Entries and sign-offs are server-backed and linked to a placement. Students cannot sign their own entries; only the assigned supervisor can sign.</p></Card>
    <section className="section grid grid--wide" aria-label="Logbook entries and submission form">
      <div className="stack"><div className="section-heading"><div><h2>{isStudent ? 'Your weekly entries' : 'Entries in your assigned scope'}</h2><p className="muted small">{visibleEntries.length} {visibleEntries.length === 1 ? 'entry' : 'entries'}</p></div></div>
        {visibleEntries.length ? visibleEntries.map((entry) => <Card key={entry.id}><div className="cluster cluster--between"><div><p className="eyebrow">Week {entry.week} · {entry.hours} hours</p><h3>{entry.topic}</h3><p className="muted small">{placementTitle(entry.placementId)}</p></div><Tag tone={entry.status === 'signed' ? 'success' : entry.status === 'pending' ? 'warning' : 'accent'}>{entry.status === 'signed' ? 'Signed' : entry.status === 'pending' ? 'Awaiting review' : 'Returned'}</Tag></div><div className="detail-block"><strong>Tasks completed</strong><p>{entry.tasks}</p></div><div className="detail-block"><strong>Result or lesson</strong><p>{entry.result}</p></div>{entry.reviewNote && <div className="form-alert"><strong>Supervisor review note</strong><p>{entry.reviewNote}</p></div>}{isSupervisor && entry.status === 'pending' && <div className="form-stack section"><label htmlFor={`review-${entry.id}`}>Review note<textarea id={`review-${entry.id}`} maxLength={1000} rows={3} value={notes[entry.id] ?? ''} onChange={(event) => setNotes({ ...notes, [entry.id]: event.target.value })} /></label><div className="cluster"><Button variant="primary" disabled={pending} onClick={() => void reviewEntry(entry, 'signed')}>Sign entry</Button><Button variant="secondary" disabled={pending} onClick={() => void reviewEntry(entry, 'returned')}>Return for correction</Button></div></div>}</Card>) : <Card><EmptyState title={isStudent ? 'No logbook entries yet' : 'No entries in this scope'}>{isStudent ? 'Submit an entry for one of your active placements.' : 'Entries will appear here when a student submits one for a placement in your scope.'}</EmptyState></Card>}
      </div>
      {isStudent && <Card><p className="eyebrow">Student self-service</p><h2 style={{ fontSize: '1.35rem' }}>Add a weekly entry</h2>{myPlacements.filter((item) => item.status === 'active').length === 0 ? <p className="muted small" style={{ marginTop: 10 }}>You need an active placement before you can submit a logbook entry.</p> : <form className="form-stack" style={{ marginTop: 14 }} onSubmit={submitEntry}><label>Placement<select required value={draft.placementId} onChange={(event) => setDraft({ ...draft, placementId: event.target.value })}>{myPlacements.filter((item) => item.status === 'active').map((item) => <option key={item.id} value={item.id}>{item.internshipTitle}</option>)}</select></label><div className="form-row"><label>Week number<input required type="number" min="1" max="52" step="1" value={draft.week} onChange={(event) => setDraft({ ...draft, week: event.target.value })} /></label><label>Hours worked<input required type="number" min="1" max="168" step="0.5" value={draft.hours} onChange={(event) => setDraft({ ...draft, hours: event.target.value })} /></label></div><label>Theory applied<input required maxLength={120} value={draft.topic} onChange={(event) => setDraft({ ...draft, topic: event.target.value })} /></label><label>Tasks completed<textarea required maxLength={1000} value={draft.tasks} onChange={(event) => setDraft({ ...draft, tasks: event.target.value })} /></label><label>Result or lesson<textarea required maxLength={1000} value={draft.result} onChange={(event) => setDraft({ ...draft, result: event.target.value })} /></label><p className="form-hint">Entries are submitted as pending. Only a supervisor assigned to the selected placement can sign them.</p><Button type="submit" variant="primary" disabled={pending} aria-busy={pending}>{pending ? 'Submitting…' : 'Submit entry for review'}</Button></form>}</Card>}
      {profile.role === 'universityCoordinator' && <Card><h3>Coordinator access</h3><p className="muted small">This view is read-only. Placement visibility is limited to the institution assigned to your profile.</p></Card>}
    </section>
  </>;
}
