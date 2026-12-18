import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Button, Card, EmptyState, PageHeading, Tag } from '../components/ui';
import { useAuth } from '../lib/AuthContext';
import {
  createMyCvDocument,
  deleteMyCvDocument,
  duplicateMyCvDocument,
  getMyCvDocument,
  listMyCvDocuments,
  renameMyCvDocument,
  type CvDocument,
  type CvDocumentStatus,
  type CvDocumentSummary,
} from '../lib/cvDocuments';
import '../cv-builder.css';

function formattedDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Recently' : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

function statusLabel(status: CvDocumentStatus) {
  return status === 'ready' ? 'Ready' : status === 'archived' ? 'Archived' : 'Draft';
}

function statusTone(status: CvDocumentStatus): 'neutral' | 'success' | 'warning' {
  return status === 'ready' ? 'success' : status === 'archived' ? 'warning' : 'neutral';
}

function actionError(fallback: string) {
  return (cause: unknown) => cause instanceof Error ? cause.message : fallback;
}

export function CvPage() {
  const { profile, loading: authLoading } = useAuth();
  const { cvId } = useParams<{ cvId: string }>();
  const navigate = useNavigate();
  const [documents, setDocuments] = useState<CvDocumentSummary[]>([]);
  const [document, setDocument] = useState<CvDocument | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [title, setTitle] = useState('My CV');
  const [renamingId, setRenamingId] = useState('');
  const [renameTitle, setRenameTitle] = useState('');

  const isStudent = profile?.role === 'student';
  const isActiveStudent = isStudent && profile?.status === 'active';

  useEffect(() => {
    if (!isActiveStudent) {
      setDocuments([]);
      return;
    }
    let current = true;
    setLoading(true);
    setError('');
    void listMyCvDocuments().then((result) => {
      if (current) setDocuments(result.documents);
    }).catch((cause: unknown) => {
      if (current) setError(actionError('Your CV documents could not be loaded.')(cause));
    }).finally(() => {
      if (current) setLoading(false);
    });
    return () => { current = false; };
  }, [isActiveStudent, profile?.uid]);

  useEffect(() => {
    if (!isActiveStudent || !cvId) {
      setDocument(null);
      return;
    }
    let current = true;
    setLoading(true);
    setError('');
    void getMyCvDocument(cvId).then((result) => {
      if (current) setDocument(result.document);
    }).catch((cause: unknown) => {
      if (current) {
        setDocument(null);
        setError(actionError('This CV could not be opened.')(cause));
      }
    }).finally(() => {
      if (current) setLoading(false);
    });
    return () => { current = false; };
  }, [cvId, isActiveStudent, profile?.uid]);

  async function createDocument(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await createMyCvDocument(title.trim());
      setDocuments((current) => [result.document, ...current]);
      setShowCreate(false);
      setTitle('My CV');
      navigate(`/cv/${result.document.id}`);
    } catch (cause) {
      setError(actionError('Your CV could not be created.')(cause));
    } finally {
      setBusy(false);
    }
  }

  async function renameDocument(event: FormEvent<HTMLFormElement>, cvIdToRename: string) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await renameMyCvDocument(cvIdToRename, renameTitle.trim());
      setDocuments((current) => current.map((item) => item.id === cvIdToRename ? result.document : item));
      setRenamingId('');
      setRenameTitle('');
      setNotice('CV name updated.');
    } catch (cause) {
      setError(actionError('The CV name could not be updated.')(cause));
    } finally {
      setBusy(false);
    }
  }

  async function duplicateDocument(cvIdToDuplicate: string) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await duplicateMyCvDocument(cvIdToDuplicate);
      setDocuments((current) => [result.document, ...current]);
      setNotice('CV duplicated.');
    } catch (cause) {
      setError(actionError('The CV could not be duplicated.')(cause));
    } finally {
      setBusy(false);
    }
  }

  async function deleteDocument(item: CvDocumentSummary) {
    const confirmed = window.confirm(`Delete “${item.title}”? This CV will be permanently removed.`);
    if (!confirmed) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await deleteMyCvDocument(item.id);
      setDocuments((current) => current.filter((documentItem) => documentItem.id !== item.id));
      if (cvId === item.id) navigate('/cv');
      setNotice('CV deleted.');
    } catch (cause) {
      setError(actionError('The CV could not be deleted.')(cause));
    } finally {
      setBusy(false);
    }
  }

  if (authLoading) return <Card><p className="form-hint" role="status">Checking your account…</p></Card>;

  if (!profile) return <>
    <PageHeading eyebrow="Student workspace" title="CV Builder" description="Create private CV drafts from your profile, then organise several versions for different opportunities." />
    <Card className="stack">
      <EmptyState title="Sign in to manage your CVs">Your saved CV documents are private to your student account.</EmptyState>
      <div className="cluster"><Link className="button button--primary" to="/login?modal=1">Sign in</Link><Link className="button button--secondary" to="/signup?role=student">Create a student account</Link></div>
    </Card>
  </>;

  if (!isStudent) return <>
    <PageHeading eyebrow="Student workspace" title="CV Builder" description="This workspace is available to active student accounts." />
    <Card><EmptyState title="Student access required">Sign in with an active student account to create and manage CV documents.</EmptyState></Card>
  </>;

  if (!isActiveStudent) return <>
    <PageHeading eyebrow="Student workspace" title="CV Builder" description="Your account must be active to manage private CV documents." />
    <Card><EmptyState title="CV workspace unavailable">Once your student account is active, you can create and manage your CVs here.</EmptyState></Card>
  </>;

  if (cvId) return <>
    <PageHeading
      eyebrow="CV workspace"
      title={document?.title ?? 'Your CV'}
      description="Your saved draft is private to your account. Full section editing and export tools are planned for a later phase."
      action={<Link className="button button--secondary" to="/cv">My CVs</Link>}
    />
    {error && <p className="form-alert" role="alert">{error}</p>}
    {loading && <Card><p className="form-hint" role="status">Loading your CV…</p></Card>}
    {!loading && document && <>
      <Card className="stack">
        <div className="cluster cluster--between">
          <div className="cluster"><Tag tone={statusTone(document.status)}>{statusLabel(document.status)}</Tag><span className="muted small">Last updated {formattedDate(document.updatedAt)}</span></div>
          <Link className="button button--quiet button--small" to="/cv">Back to your CVs</Link>
        </div>
        <p className="muted">Profile details are copied into this CV when it is created. Changes here do not update your profile.</p>
      </Card>
      <section className="section stack" aria-labelledby="cv-sections-heading">
        <div className="section-heading"><div><h2 id="cv-sections-heading">Saved CV information</h2><p className="muted small">Your document structure is ready for the next editing phase.</p></div></div>
        <div className="grid cv-section-grid">
          <Card className="stack"><h3>Personal details</h3><p>{document.content.personalDetails.fullName || 'Name not added'}</p><p className="muted small">{[document.content.personalDetails.email, document.content.personalDetails.phone, document.content.personalDetails.town, document.content.personalDetails.region].filter(Boolean).join(' · ') || 'No contact details yet'}</p></Card>
          <Card className="stack"><h3>Professional profile</h3><p className="muted small">{document.content.professionalProfile.summary || 'A short professional summary can be added in a later phase.'}</p></Card>
          <Card className="stack"><h3>Education</h3><p className="muted small">{document.content.education.length ? `${document.content.education.length} profile item${document.content.education.length === 1 ? '' : 's'} copied` : 'No education items yet'}</p></Card>
          <Card className="stack"><h3>Work experience</h3><p className="muted small">{document.content.workExperience.length ? `${document.content.workExperience.length} profile item${document.content.workExperience.length === 1 ? '' : 's'} copied` : 'No experience items yet'}</p></Card>
          <Card className="stack"><h3>Skills</h3><p className="muted small">{document.content.skills.length ? `${document.content.skills.length} skill${document.content.skills.length === 1 ? '' : 's'} copied` : 'No skills yet'}</p></Card>
          <Card className="stack"><h3>Projects</h3><p className="muted small">{document.content.projects.length} saved</p></Card>
          <Card className="stack"><h3>Certifications</h3><p className="muted small">{document.content.certifications.length} saved</p></Card>
          <Card className="stack"><h3>References</h3><p className="muted small">{document.content.references.length} saved</p></Card>
        </div>
      </section>
    </>}
  </>;

  return <>
    <PageHeading
      eyebrow="Student workspace"
      title="CV Builder"
      description="Create private CV drafts from your profile, then organise several versions for different opportunities."
      action={<Button variant="primary" onClick={() => { setShowCreate((current) => !current); setError(''); }}>Create a CV</Button>}
    />
    {error && <p className="form-alert" role="alert">{error}</p>}
    {notice && <p className="form-success" role="status">{notice}</p>}
    {showCreate && <Card className="stack section" aria-label="Create a CV">
      <div><p className="eyebrow">New document</p><h2>Name your CV</h2><p className="muted small">A private starter document will be created using the profile information already on your account.</p></div>
      <form className="form-stack" onSubmit={createDocument}>
        <label htmlFor="new-cv-title">CV name</label>
        <input id="new-cv-title" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={120} required autoFocus />
        <div className="cluster"><Button variant="primary" type="submit" disabled={busy || !title.trim()}>{busy ? 'Creating…' : 'Save and open CV'}</Button><Button type="button" onClick={() => setShowCreate(false)}>Cancel</Button></div>
      </form>
    </Card>}

    <section className="section stack" aria-labelledby="my-cvs-heading">
      <div className="section-heading"><div><h2 id="my-cvs-heading">Your CVs</h2><p className="muted small">Only you can view or manage these documents.</p></div>{documents.length > 0 && <Tag>{documents.length} saved</Tag>}</div>
      {loading && <Card><p className="form-hint" role="status">Loading your CVs…</p></Card>}
      {!loading && documents.length === 0 && <Card className="stack"><EmptyState title="Start with your first CV">Your profile details can seed a private draft. You can keep separate versions for different roles.</EmptyState><div className="cluster"><Button variant="primary" onClick={() => setShowCreate(true)}>Create your first CV</Button><Link className="button button--secondary" to="/profile">Review profile details</Link></div></Card>}
      {!loading && documents.length > 0 && <div className="grid cv-document-grid">{documents.map((item) => <Card className="stack cv-document-card" key={item.id}>
        {renamingId === item.id ? <form className="stack" onSubmit={(event) => void renameDocument(event, item.id)}>
          <label htmlFor={`rename-cv-${item.id}`}>CV name</label>
          <input id={`rename-cv-${item.id}`} value={renameTitle} onChange={(event) => setRenameTitle(event.target.value)} maxLength={120} required autoFocus />
          <div className="cluster"><Button variant="primary" size="small" type="submit" disabled={busy || !renameTitle.trim()}>Save name</Button><Button size="small" type="button" onClick={() => setRenamingId('')}>Cancel</Button></div>
        </form> : <>
          <div className="cluster cluster--between cv-document-card__heading"><h3>{item.title}</h3><Tag tone={statusTone(item.status)}>{statusLabel(item.status)}</Tag></div>
          <p className="muted small">Last updated {formattedDate(item.updatedAt)}</p>
          <div className="cluster cv-document-card__actions">
            <Link className="button button--primary button--small" to={`/cv/${item.id}`}>Open CV</Link>
            <Button size="small" disabled={busy} onClick={() => { setRenamingId(item.id); setRenameTitle(item.title); setError(''); }}>Rename</Button>
            <Button size="small" disabled={busy} onClick={() => void duplicateDocument(item.id)}>Duplicate</Button>
            <Button variant="danger" size="small" disabled={busy} onClick={() => void deleteDocument(item)}>Delete</Button>
          </div>
        </>}
      </Card>)}</div>}
    </section>
  </>;
}
