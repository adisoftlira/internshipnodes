import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, Card, EmptyState, PageHeading, Tag, useToast } from '../components/ui';
import { placements, type Region } from '../data/content';
import { usePublishedRecords } from '../lib/usePublishedRecords';
import { useAuth } from '../lib/AuthContext';
import { callApi } from '../lib/api';

type Listing = {
  id: string;
  title?: string;
  host: string;
  role: string;
  town: string;
  region: Region;
  slots: number;
  support: string;
  description?: string;
  requirements?: string;
};
const prototypeListings: Listing[] = placements.map((placement) => ({ ...placement, id: String(placement.id), title: placement.role }));

const supportTone = (support: string): 'neutral' | 'success' | 'warning' => {
  if (support === 'Paid') return 'success';
  if (support === 'Transport') return 'warning';
  return 'neutral';
};

export function InternshipsPage() {
  const [queryText, setQueryText] = useState('');
  const [region, setRegion] = useState<Region | ''>('');
  const [applying, setApplying] = useState('');
  const [applyError, setApplyError] = useState('');
  const [reportId, setReportId] = useState('');
  const [reportReason, setReportReason] = useState('inaccurate');
  const [reportDetails, setReportDetails] = useState('');
  const [reportError, setReportError] = useState('');
  const showToast = useToast();
  const { records: listings, loading, error, isPrototype } = usePublishedRecords<Listing>('internships', prototypeListings);
  const { user, profile } = useAuth();

  const filteredPlacements = useMemo(() => {
    const normalizedQuery = queryText.trim().toLocaleLowerCase();
    return listings.filter((placement) => {
      const matchesRegion = region === '' || placement.region === region;
      const searchableText = `${placement.title ?? ''} ${placement.role} ${placement.host} ${placement.town} ${placement.region}`.toLocaleLowerCase();
      return matchesRegion && (!normalizedQuery || searchableText.includes(normalizedQuery));
    });
  }, [listings, queryText, region]);

  async function apply(listing: Listing) {
    if (!user || profile?.role !== 'student') return;
    setApplyError('');
    setApplying(listing.id);
    try {
      await callApi('submitApplication', { internshipId: listing.id });
      showToast('Application submitted. You can follow its progress from your dashboard.');
    } catch (cause) {
      setApplyError(cause instanceof Error ? cause.message : 'Your application could not be submitted. Please try again.');
    } finally {
      setApplying('');
    }
  }

  async function submitReport(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      await callApi('submitContentReport', { targetType: 'internship', targetId: reportId, reason: reportReason, details: reportDetails, email: profile?.email ?? '' });
      showToast('Report submitted for administrator review.'); setReportId(''); setReportDetails(''); setReportError('');
    } catch (cause) { setReportError(cause instanceof Error ? cause.message : 'The report could not be submitted.'); }
  }

  return (
    <>
      <PageHeading
        eyebrow="Find your next step"
        title="Open internships"
        description="Search published field attachment listings by role, host organisation, town, or region."
        action={<Tag tone="warning">Uganda</Tag>}
      />
      {isPrototype && <Card className="notice-card"><p className="muted small">These example listings are for display only and are not current opportunities.</p></Card>}
      <Card aria-label="Internship filters">
        <div className="form-row">
          <label htmlFor="internship-search">Search internships
            <input id="internship-search" type="search" value={queryText} onChange={(event) => setQueryText(event.target.value)} placeholder="Role, host, town, or region" aria-describedby="internship-search-help" />
            <span id="internship-search-help" className="form-hint">For example: finance, Kampala, or Northern.</span>
          </label>
          <label htmlFor="internship-region">Region
            <select id="internship-region" value={region} onChange={(event) => setRegion(event.target.value as Region | '')}>
              <option value="">All regions</option><option value="Central">Central</option><option value="Eastern">Eastern</option><option value="Northern">Northern</option><option value="Western">Western</option>
            </select>
          </label>
        </div>
      </Card>
      {loading && <p role="status" aria-live="polite" className="form-hint section">Loading published internships…</p>}
      {error && <p className="form-alert section" role="alert">Published internships could not be loaded: {error}</p>}
      {applyError && <p className="form-alert section" role="alert">{applyError}</p>}
      <div className="section-heading section" aria-live="polite" aria-atomic="true">
        <div><h2>Placements</h2><p className="muted small">{filteredPlacements.length} {filteredPlacements.length === 1 ? 'result' : 'results'}</p></div>
        {(queryText || region) && <Button type="button" variant="quiet" size="small" onClick={() => { setQueryText(''); setRegion(''); }}>Clear filters</Button>}
      </div>
      {filteredPlacements.length > 0 ? (
        <div className="grid">
          {filteredPlacements.map((placement) => (
            <Card key={placement.id} className="placement-card">
              <div className="cluster cluster--between"><Tag>{placement.region}</Tag><Tag tone={supportTone(placement.support)}>{placement.support} support</Tag></div>
              <h3 style={{ marginTop: 12 }}>{placement.title || placement.role}</h3>
              <p className="strong" style={{ marginTop: 7 }}>{placement.host}</p>
              <p className="muted small" style={{ marginTop: 3 }}>{placement.town}, {placement.region} region</p>
              {placement.description && <p className="muted small" style={{ marginTop: 10 }}>{placement.description}</p>}
              {placement.requirements && <details className="detail-block"><summary>Requirements</summary><p>{placement.requirements}</p></details>}
              <div className="cluster cluster--between" style={{ marginTop: 16 }}>
                <span className="small strong">{placement.slots > 0 ? `${placement.slots} ${placement.slots === 1 ? 'slot' : 'slots'} available` : 'No slots currently listed'}</span>
                {placement.slots === 0 ? <Button type="button" variant="secondary" size="small" disabled>Full</Button>
                  : !user ? <Link className="button button--primary button--small" to="/login">Sign in to apply</Link>
                    : profile?.role !== 'student' ? <Button type="button" variant="secondary" size="small" disabled>Student account required</Button>
                      : <Button type="button" variant="primary" size="small" disabled={Boolean(applying)} aria-busy={applying === placement.id} onClick={() => void apply(placement)}>{applying === placement.id ? 'Submitting…' : 'Apply'}</Button>}
              </div>
              <details className="detail-block"><summary>Report this listing</summary>{reportId === placement.id ? <form className="form-stack" onSubmit={submitReport}><label>Reason<select value={reportReason} onChange={(event) => setReportReason(event.target.value)}><option value="inaccurate">Inaccurate information</option><option value="expired">Expired or unavailable</option><option value="unsafe">Unsafe or inappropriate</option><option value="other">Other concern</option></select></label><label>Details<textarea rows={2} maxLength={2000} value={reportDetails} onChange={(event) => setReportDetails(event.target.value)} /></label>{reportError && <p role="alert" className="form-alert">{reportError}</p>}<div className="cluster"><Button type="submit" size="small">Submit report</Button><Button type="button" size="small" variant="quiet" onClick={() => setReportId('')}>Cancel</Button></div></form> : <Button type="button" size="small" variant="quiet" onClick={() => setReportId(placement.id)}>Report a concern</Button>}</details>
            </Card>
          ))}
        </div>
      ) : !loading && !error ? (
        <Card><EmptyState title={queryText || region ? 'No internships match those filters' : 'No published internships yet'}>{queryText || region ? <>Try another keyword or choose a different region. You can also <Link to="/resources">browse student resources</Link>.</> : 'Check back later for current opportunities.'}</EmptyState></Card>
      ) : null}
      {isPrototype && <p className="form-hint section">These listings are examples. You cannot apply to them.</p>}
    </>
  );
}
