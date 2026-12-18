import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Button, Card, EmptyState, PageHeading, Tag } from '../components/ui';
import { CvDocumentEditor } from '../components/CvDocumentEditor';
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
  const [listLoading, setListLoading] = useState(false);
  const [documentLoading, setDocumentLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [title, setTitle] = useState('My CV');
  const [includeProfileDetails, setIncludeProfileDetails] = useState(true);
  const [renamingId, setRenamingId] = useState('');
  const [renameTitle, setRenameTitle] = useState('');

  const isStudent = profile?.role === 'student';
  const isActiveStudent = isStudent && profile?.status === 'active';

  useEffect(() => {
    if (!isActiveStudent || cvId) {
      if (!isActiveStudent) setDocuments([]);
      return;
    }
    let current = true;
    setListLoading(true);
    setError('');
    void listMyCvDocuments().then((result) => {
      if (current) setDocuments(result.documents);
    }).catch((cause: unknown) => {
      if (current) setError(actionError('Your CV documents could not be loaded.')(cause));
    }).finally(() => {
      if (current) setListLoading(false);
    });
    return () => { current = false; };
  }, [cvId, isActiveStudent, profile?.uid]);

  useEffect(() => {
    if (!isActiveStudent || !cvId) {
      setDocument(null);
      return;
    }
    let current = true;
    setDocument(null);
    setDocumentLoading(true);
    setError('');
    void getMyCvDocument(cvId).then((result) => {
      if (current) setDocument(result.document);
    }).catch((cause: unknown) => {
      if (current) {
        setDocument(null);
        setError(actionError('This CV could not be opened.')(cause));
      }
    }).finally(() => {
      if (current) setDocumentLoading(false);
    });
    return () => { current = false; };
  }, [cvId, isActiveStudent, profile?.uid]);

  async function createDocument(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await createMyCvDocument(title.trim(), includeProfileDetails);
      setDocuments((current) => [result.document, ...current]);
      setShowCreate(false);
      setTitle('My CV');
      setIncludeProfileDetails(true);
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

  function documentUpdated(updated: CvDocument) {
    setDocument(updated);
    setDocuments((current) => current.map((item) => item.id === updated.id ? { ...item, updatedAt: updated.updatedAt } : item));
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
      description="Build a private, editable draft. Your changes are saved automatically and never change your profile."
      action={<Link className="button button--secondary" to="/cv">My CVs</Link>}
    />
    {error && <p className="form-alert" role="alert">{error}</p>}
    {documentLoading && <Card><p className="form-hint" role="status">Loading your CV…</p></Card>}
    {!documentLoading && document && <CvDocumentEditor key={document.id} document={document} onDocumentUpdated={documentUpdated} />}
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
      <div><p className="eyebrow">New document</p><h2>Name your CV</h2><p className="muted small">Your profile is only copied if you choose it below. Future edits to this CV will never change your profile.</p></div>
      <form className="form-stack" onSubmit={createDocument}>
        <label htmlFor="new-cv-title">CV name<input id="new-cv-title" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={120} required /></label>
        <label className="checkbox-row cv-profile-copy-option"><input type="checkbox" checked={includeProfileDetails} onChange={(event) => setIncludeProfileDetails(event.target.checked)} /><span><strong>Copy available details from my profile</strong><small>Name, contact details, education, skills and biography will be copied into this CV. Nothing is changed on your profile.</small></span></label>
        <div className="cluster"><Button variant="primary" type="submit" disabled={busy || !title.trim()}>{busy ? 'Creating…' : 'Save and open CV'}</Button><Button type="button" onClick={() => setShowCreate(false)}>Cancel</Button></div>
      </form>
    </Card>}

    <section className="section stack" aria-labelledby="my-cvs-heading">
      <div className="section-heading"><div><h2 id="my-cvs-heading">Your CVs</h2><p className="muted small">Only you can view or manage these documents.</p></div>{documents.length > 0 && <Tag>{documents.length} saved</Tag>}</div>
      {listLoading && <Card><p className="form-hint" role="status">Loading your CVs…</p></Card>}
      {!listLoading && documents.length === 0 && <Card className="stack"><EmptyState title="Start with your first CV">Your profile details can seed a private draft, if you choose. You can keep separate versions for different roles.</EmptyState><div className="cluster"><Button variant="primary" onClick={() => setShowCreate(true)}>Create your first CV</Button><Link className="button button--secondary" to="/profile">Review profile details</Link></div></Card>}
      {!listLoading && documents.length > 0 && <div className="grid cv-document-grid">{documents.map((item) => <Card className="stack cv-document-card" key={item.id}>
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
