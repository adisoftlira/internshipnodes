import { AuthLink } from '../components/AuthLink';
import { ArrowLeft, Check, CircleCheck, Clock, FileText } from 'lucide-react';
import { Button as KitButton } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { SaveButton } from '@/components/placements/save-button';
import { PlacementTicket, listingWeeks, type PlacementListing } from '@/components/placements/placement-ticket';
import { Eyebrow, OrgMark, VerifiedBadge as KitVerifiedBadge } from '@/components/shared/marks';
import { cn } from '@/lib/utils';
import { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Button, Card, EmptyState, MetricCard, PageHeading, ProgressBar, Tag } from '../components/ui';
import { callApi } from '../lib/api';
import { usePublicImageAssignments, WebsiteImage } from '../components/WebsiteImage';
import { VerifiedBadge } from '../components/VerifiedBadge';
import { useAuth } from '../lib/AuthContext';
import { calendarDayOfMonth, calendarMonthKey, formatCalendarDate } from '../lib/calendarDate';
import { applicationStatusLabel } from '../lib/applicationStatus';

type Listing = { id: string; title: string; host: string; organizationId?: string; organizationVerified?: boolean; institutionVerified?: boolean; role: string; town: string; region: string; district: string; discipline: string; institution: string; slots: number; applicationDeadline?: string | null; expectedStartDate?: string | null; expectedEndDate?: string | null; durationWeeks?: number | null; stipend?: string; support?: string; featured?: boolean; publishedAt?: string | null; description?: string; requirements?: string; applicationInstructions?: string; supervisorName?: string; coordinatorVisitWeek?: string; coordinatorVisitPurpose?: string };
type DashboardApplication = { id: string; internshipId: string; status: string; internshipTitle?: string; host?: string };
const dateLabel = (value?: string | null) => formatCalendarDate(value, 'en-UG', 'full') || '';
const monthKey = (value?: string | null) => calendarMonthKey(value);

export function PlacementDetailPage() {
  const { id = '' } = useParams();
  const { user, profile } = useAuth();
  const [record, setRecord] = useState<Listing | null>(null);
  const [related, setRelated] = useState<Listing[]>([]);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [applyError, setApplyError] = useState('');
  const [busy, setBusy] = useState(false);
  const [withdrawBusy, setWithdrawBusy] = useState(false);
  const [application, setApplication] = useState<DashboardApplication | null>(null);
  const [applicationCheck, setApplicationCheck] = useState<'idle' | 'checking' | 'ready' | 'error'>('idle');
  const [confirmOpen, setConfirmOpen] = useState(false);

  useEffect(() => { let active = true; setRecord(null); setError(''); void callApi<{ record: Listing }>('getPublicInternshipDetail', { id }).then((result) => { if (active) setRecord(result.record); }).catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : 'Placement details could not be loaded.'); }); return () => { active = false; }; }, [id, retry]);
  useEffect(() => {
    let active = true;
    if (!record) { setRelated([]); return () => { active = false; }; }
    void callApi<{ records: Listing[] }>('getPublicInternshipListings').then((result) => {
      if (!active) return;
      const field = record.discipline || record.role;
      setRelated(result.records.filter((item) => (item.discipline || item.role) === field && item.id !== record.id).slice(0, 2));
    }).catch(() => undefined);
    return () => { active = false; };
  }, [record?.id]);
  useEffect(() => {
    let active = true;
    if (!record || !user || profile?.role !== 'student' || profile.status !== 'active') { setApplication(null); setApplicationCheck('idle'); return () => { active = false; }; }
    setApplicationCheck('checking');
    void callApi<{ applications: DashboardApplication[] }>('getMyDashboard').then((result) => { if (!active) return; setApplication(result.applications.find((item) => item.internshipId === record.id) ?? null); setApplicationCheck('ready'); }).catch(() => { if (active) setApplicationCheck('error'); });
    return () => { active = false; };
  }, [record?.id, user?.id, profile?.role, profile?.status]);
  async function apply() {
    if (!record || !user || profile?.role !== 'student' || profile.status !== 'active' || applicationCheck === 'checking' || busy) return;
    setBusy(true); setApplyError('');
    try {
      const result = await callApi<{ id: string }>('submitApplication', { internshipId: record.id });
      setApplication({ id: result.id, internshipId: record.id, status: 'applied', internshipTitle: record.title || record.role, host: record.host });
      setApplicationCheck('ready'); setConfirmOpen(false);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Application could not be submitted.';
      if (/already applied/i.test(message)) { setApplication({ id: `${user.id}_${record.id}`, internshipId: record.id, status: 'applied' }); setApplicationCheck('ready'); setConfirmOpen(false); }
      else setApplyError(message);
    } finally { setBusy(false); }
  }
  async function withdraw() {
    if (!application || application.status !== 'applied' || !window.confirm('Withdraw this application? This is only allowed before review begins.')) return;
    setWithdrawBusy(true); setApplyError('');
    try { await callApi('withdrawApplication', { applicationId: application.id }); setApplication({ ...application, status: 'withdrawn' }); }
    catch (cause) { setApplyError(cause instanceof Error ? cause.message : 'The application could not be withdrawn.'); }
    finally { setWithdrawBusy(false); }
  }
  if (error) return <div className="mx-auto max-w-7xl px-4 py-12 md:px-6"><Card className="notice-card"><PageHeading eyebrow="Placement" title="We couldn’t load this placement." description={error} /><div className="cluster"><KitButton className="button button--secondary" onClick={() => setRetry((value) => value + 1)}>Try again</KitButton><Link className="button button--secondary" to="/internships">Back to placements</Link></div></Card></div>;
  if (!record) return <p className="mx-auto max-w-7xl px-4 py-12 text-sm text-muted-foreground md:px-6" role="status">Loading placement details…</p>;

  const title = record.title || record.role;
  const orgName = record.institution || record.host || 'Host organisation';
  const initials = orgName.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('') || 'IN';
  const actualStudent = Boolean(user && profile?.role === 'student' && profile.status === 'active');
  const isApplied = Boolean(application && application.status !== 'withdrawn');
  const daysLeft = record.applicationDeadline ? Math.ceil((new Date(record.applicationDeadline).getTime() - Date.now()) / 86400000) : null;
  const closingSoon = daysLeft !== null && daysLeft >= 0 && daysLeft <= 14;
  const weeks = listingWeeks(record as PlacementListing);
  const deadline = dateLabel(record.applicationDeadline); const startDate = dateLabel(record.expectedStartDate); const endDate = dateLabel(record.expectedEndDate);
  const facts = [
    ['Location', `${record.district || record.town}${record.region ? ` · ${record.region}` : ''}`],
    ...(weeks ? [['Length', `${weeks} weeks`]] : []),
    ...(startDate ? [['Starts', startDate]] : []),
    ...(endDate ? [['Ends', endDate]] : []),
    ...(deadline ? [['Deadline', deadline]] : []),
    ...(record.stipend || record.support ? [['Stipend', record.stipend || record.support]] : []),
    ...(record.discipline ? [['Field', record.discipline]] : []),
    ['Places', record.slots > 0 ? String(record.slots) : 'Fully booked'],
  ] as [string, string][];
  const lines = (value?: string) => (value || '').split(/\r?\n|(?:^|\n)\s*[-•]\s*/).map((line) => line.trim()).filter(Boolean);
  const requirements = lines(record.requirements);

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-10 px-4 py-8 md:px-6 md:py-12">
      <Link to="/internships" className="flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" aria-hidden />All placements</Link>
      <div className="grid gap-10 lg:grid-cols-[1fr_22rem] lg:gap-14">
        <article className="flex min-w-0 flex-col gap-10">
          <header className="flex flex-col gap-5">
            {record.organizationId ? (
              <Link to={`/organizations/${record.organizationId}`} className="flex w-fit items-center gap-3">
                <OrgMark initials={initials} />
                <span className="flex flex-col">
                  <span className="flex items-center gap-1.5 font-medium">{orgName}{record.organizationVerified === true && <KitVerifiedBadge kind="organisation" />}</span>
                  <span className="text-sm text-muted-foreground">{record.discipline || record.role} · {record.district || record.town}</span>
                </span>
              </Link>
            ) : (
              <div className="flex w-fit items-center gap-3"><OrgMark initials={initials} /><span className="flex flex-col"><span className="flex items-center gap-1.5 font-medium">{orgName}{record.organizationVerified === true && <KitVerifiedBadge kind="organisation" />}</span><span className="text-sm text-muted-foreground">{record.discipline || record.role} · {record.district || record.town}</span></span></div>
            )}
            <h1 className="text-4xl font-semibold md:text-5xl text-balance">{title}</h1>
            {record.description && <p className="max-w-2xl text-lg leading-relaxed text-muted-foreground text-pretty">{record.description}</p>}
            <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border sm:grid-cols-3">
              {facts.map(([label, value]) => (
                <div key={label} className="flex flex-col gap-1 bg-card p-4"><dt className="text-xs text-muted-foreground">{label}</dt><dd className="text-sm font-medium">{value}</dd></div>
              ))}
            </dl>
          </header>

          {requirements.length > 0 && (
            <DetailSection title="What the host is looking for">
              <ul className="flex flex-col gap-3">
                {requirements.map((line) => <li key={line} className="flex gap-3 leading-relaxed"><Check className="mt-1 size-4 shrink-0 text-verify-inst" aria-hidden />{line}</li>)}
              </ul>
            </DetailSection>
          )}

          {record.applicationInstructions && (
            <DetailSection title="How to apply">
              <p className="leading-relaxed text-muted-foreground whitespace-pre-line">{record.applicationInstructions}</p>
            </DetailSection>
          )}

          {(record.supervisorName || record.coordinatorVisitWeek || record.coordinatorVisitPurpose) && (
            <DetailSection title="Supervision">
              <p className="leading-relaxed text-muted-foreground">
                {record.supervisorName ? <>Your placement supervisor at the host is <strong className="text-foreground">{record.supervisorName}</strong>. </> : null}
                {record.coordinatorVisitWeek ? `An institution coordinator visits in week ${record.coordinatorVisitWeek}${record.coordinatorVisitPurpose ? ` for ${record.coordinatorVisitPurpose.toLowerCase()}` : ''}. ` : null}
                Your institution's placement office is notified once a host makes an offer, so the attachment can be approved.
              </p>
            </DetailSection>
          )}
        </article>

        <aside className="lg:sticky lg:top-24 lg:self-start">
          <div className="flex flex-col overflow-hidden rounded-xl border bg-card">
            <div className="flex flex-col gap-1 border-b border-dashed bg-muted/60 p-5">
              <span className="text-xs text-muted-foreground">{deadline ? `Applications close ${deadline}` : 'Applications open until the placement is filled'}</span>
              <span className={cn('flex items-center gap-2 font-display text-2xl font-semibold', closingSoon && 'text-destructive')}>
                <Clock className="size-5" aria-hidden />
                {daysLeft === null ? 'Rolling' : daysLeft < 0 ? 'Closed' : `${daysLeft} days left`}
              </span>
            </div>
            <div className="flex flex-col gap-4 p-5">
              {applyError && <p className="text-sm text-destructive" role="alert">{applyError}</p>}
              {isApplied ? (
                <div className="flex items-start gap-3 rounded-lg bg-muted p-3 text-sm">
                  <CircleCheck className="mt-0.5 size-4 shrink-0 text-verify-inst" aria-hidden />
                  <p className="leading-relaxed">
                    {application?.status === 'applied' ? 'You applied to this placement.' : `Your application is ${applicationStatusLabel(application?.status).toLowerCase()}.`}{' '}
                    <Link to="/dashboard" className="font-medium underline underline-offset-4">Track it in your workspace</Link>
                  </p>
                </div>
              ) : applicationCheck === 'error' ? (
                <p className="text-sm text-muted-foreground">We couldn't check your existing applications. <button type="button" className="underline" onClick={() => setRetry((value) => value + 1)}>Try again</button>.</p>
              ) : !user ? (
                <Link to="/login?modal=1" className="inline-flex h-11 w-full items-center justify-center rounded-md bg-primary text-sm font-medium text-primary-foreground hover:bg-primary/90">Sign in to apply</Link>
              ) : !actualStudent ? (
                <KitButton size="lg" className="h-11 w-full" disabled>Student account required</KitButton>
              ) : record.slots < 1 ? (
                <KitButton size="lg" className="h-11 w-full" disabled>No places available</KitButton>
              ) : (
                <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
                  <DialogTrigger render={<KitButton size="lg" className="h-11 w-full" disabled={applicationCheck === 'checking'} />}>
                    {applicationCheck === 'checking' ? 'Checking your application…' : application?.status === 'withdrawn' ? 'Apply again' : 'Apply with your profile'}
                  </DialogTrigger>
                  <DialogContent>
                    <DialogHeader>
                      <DialogTitle>Apply to {title}</DialogTitle>
                      <DialogDescription>{orgName} will see your student profile and CV. Nothing else is shared.</DialogDescription>
                    </DialogHeader>
                    <div className="flex items-center gap-3 rounded-lg border p-3">
                      <FileText className="size-5 text-muted-foreground" aria-hidden />
                      <div className="flex flex-1 flex-col"><span className="text-sm font-medium">{profile?.displayName || profile?.email || 'Your profile'} — CV</span><span className="text-xs text-muted-foreground">Your latest CV Builder version</span></div>
                      <Link to="/cv" className="text-sm underline underline-offset-4">Edit</Link>
                    </div>
                    <DialogFooter>
                      <KitButton variant="outline" onClick={() => setConfirmOpen(false)}>Cancel</KitButton>
                      <KitButton disabled={busy} onClick={() => void apply()}>{busy ? 'Sending…' : 'Send application'}</KitButton>
                    </DialogFooter>
                  </DialogContent>
                </Dialog>
              )}
              {actualStudent && <SaveButton id={record.id} title={title} withLabel className="h-11 w-full" />}
              {application?.status === 'applied' && actualStudent && (
                <KitButton variant="ghost" size="sm" disabled={withdrawBusy} onClick={() => void withdraw()}>{withdrawBusy ? 'Withdrawing…' : 'Withdraw application'}</KitButton>
              )}
              <p className="text-xs leading-relaxed text-muted-foreground">Your institution's placement office is notified once a host makes an offer, so the attachment can be approved.</p>
            </div>
          </div>
        </aside>
      </div>

      {related.length > 0 && (
        <section className="flex flex-col gap-5 border-t pt-10">
          <Eyebrow>More in {record.discipline || record.role}</Eyebrow>
          <div className="grid gap-4 lg:grid-cols-2">
            {related.map((item) => <PlacementTicket key={item.id} placement={item as PlacementListing} />)}
          </div>
        </section>
      )}
    </div>
  );
}

function DetailSection({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="flex flex-col gap-4 border-t pt-8"><h2 className="text-2xl font-semibold">{title}</h2>{children}</section>;
}

export function DeadlineCalendarPage() {
  const [searchParams, setSearchParams] = useSearchParams(); const [records, setRecords] = useState<Listing[]>([]); const [month, setMonth] = useState(() => new Date()); const [error, setError] = useState(''); const [loading, setLoading] = useState(true); const [retry, setRetry] = useState(0); const selectedDistrict = searchParams.get('district') || '';
  useEffect(() => { let active = true; setLoading(true); setError(''); void callApi<{ records: Listing[] }>('getPublicInternshipListings').then((result) => { if (active) setRecords(result.records); }).catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : 'Placement deadlines could not be loaded.'); }).finally(() => { if (active) setLoading(false); }); return () => { active = false; }; }, [retry]);
  const districts = useMemo(() => [...new Set(records.map((item) => item.district || item.town).filter(Boolean))].sort(), [records]); const visible = records.filter((item) => !selectedDistrict || (item.district || item.town) === selectedDistrict); const monthRecords = visible.filter((item) => monthKey(item.applicationDeadline) === `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, '0')}`); const first = new Date(month.getFullYear(), month.getMonth(), 1); const start = new Date(month.getFullYear(), month.getMonth(), 1 - first.getDay()); const days = Array.from({ length: 42 }, (_, index) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + index)); const deadlineDays = new Set(monthRecords.map((item) => calendarDayOfMonth(item.applicationDeadline)).filter((day): day is number => day !== null));
  return <><PageHeading eyebrow="Placement planning" title="Deadline calendar and district map" description="Track application deadlines and select a district to narrow the live placement list." action={<Link className="button button--secondary button--small" to="/internships">Browse placements</Link>} />{error && <p className="form-alert" role="alert">{error} <Button size="small" onClick={() => setRetry((value) => value + 1)}>Try again</Button></p>}<div className="grid grid--wide"><Card className="stack"><div className="cluster cluster--between"><div><p className="eyebrow">Deadline calendar</p><h2>{new Intl.DateTimeFormat('en-UG', { month: 'long', year: 'numeric' }).format(month)}</h2></div><div className="cluster"><Button size="small" variant="secondary" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}>←</Button><Button size="small" variant="secondary" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}>→</Button></div></div><div className="calendar-grid"><div className="contents">{['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => <div className="calendar-grid__weekday" key={day}>{day}</div>)}</div>{days.map((day) => <div key={day.toISOString()}><div className={`calendar-day calendar-day--centered ${day.getMonth() === month.getMonth() ? '' : 'calendar-day--outside'} ${deadlineDays.has(day.getDate()) && day.getMonth() === month.getMonth() ? 'calendar-day--event' : ''}`}>{day.getDate()}</div></div>)}</div><p className="form-hint">Red dots mark days with live placement deadlines.</p>{loading ? <p className="form-hint" role="status">Loading published placement deadlines…</p> : monthRecords.length ? <div className="stack">{monthRecords.map((item) => <Link className="detail-block" key={item.id} to={`/internships/${item.id}`}><strong>{item.title || item.role}</strong><p className="muted small">{dateLabel(item.applicationDeadline)} · {item.district || item.town}</p></Link>)}</div> : !error && <EmptyState title="No deadlines in this month">Move to another month or choose another district.</EmptyState>}</Card><Card className="stack"><div><p className="eyebrow">Uganda opportunity map</p><h2>Select a district</h2><p className="muted small">District counts come from current published placements. Selecting a district filters the calendar.</p></div><div className="district-map" aria-label="Selectable districts">{districts.length ? districts.map((district) => <button key={district} type="button" className={`district-map__district ${selectedDistrict === district ? 'district-map__district--selected' : ''}`} onClick={() => setSearchParams(selectedDistrict === district ? {} : { district })}>{district}<span>{records.filter((item) => (item.district || item.town) === district).length}</span></button>) : <p className="muted small">No district data is available yet.</p>}</div>{selectedDistrict && <Button variant="quiet" size="small" onClick={() => setSearchParams({})}>Clear district filter</Button>}</Card></div></>;
}

type Institution = { id: string; name: string; verified?: boolean; type?: string; industry?: string; town: string; region: string; address?: string; website?: string; description?: string; logoUrl?: string; coverUrl?: string; placementCount: number };
export function InstitutionsPage() {
  const [records, setRecords] = useState<Institution[]>([]);
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [retry, setRetry] = useState(0);
  const imageAssignments = usePublicImageAssignments(records.map((item) => `institution:${item.id}`));
  useEffect(() => {
    let active = true;
    setState('loading'); setError('');
    void callApi<{ records: Institution[] }>('getPublicInstitutions')
      .then((result) => { if (active) { setRecords(result.records); setState('ready'); } })
      .catch((cause) => { if (active) { setError(cause instanceof Error ? cause.message : 'Institutions could not be loaded.'); setState('error'); } });
    return () => { active = false; };
  }, [retry]);
  const filtered = records.filter((item) => `${item.name} ${item.town} ${item.region}`.toLocaleLowerCase().includes(query.toLocaleLowerCase()));
  return <><PageHeading eyebrow="Verified network" title="Institution directory" description="Search verified institutions and see the number of live placements connected to each profile." />{state === 'loading' && <p className="form-hint" role="status">Loading verified institutions…</p>}{state === 'error' && <p className="form-alert" role="alert">{error} <Button size="small" onClick={() => setRetry((value) => value + 1)}>Try again</Button></p>}<Card><label>Search institutions<input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Institution, town, or region" /></label></Card><section className="section"><div className="grid">{state === 'ready' && filtered.map((item) => <Card key={item.id} className="stack">{item.logoUrl ? <img className="public-content-image" src={item.logoUrl} alt="" /> : <WebsiteImage assignment={imageAssignments[`institution:${item.id}`]} className="public-content-image" fallbackLabel={`Verified institution: ${item.name}`} />}<div className="cluster cluster--between"><Tag>{item.placementCount} placements</Tag></div><h3><VerifiedBadge kind="institution" verified={item.verified === true} />{item.name}</h3><p className="muted small">{item.town} · {item.region}</p>{item.description && <p className="muted small">{item.description}</p>}<Link className="button button--secondary button--small" to={`/institutions/${item.id}`}>View institution</Link>{item.website && <a className="button button--secondary button--small" href={item.website} target="_blank" rel="noreferrer">Institution website</a>}</Card>)}{state === 'ready' && !filtered.length && <Card><EmptyState title="No institutions match your search">Try a different institution, town, or region.</EmptyState></Card>}</div></section></>;
}
export function InstitutionProfilePage() {
  const { id = '' } = useParams(); const [record, setRecord] = useState<{ institution: Institution; listings: Listing[] } | null>(null); const [error, setError] = useState('');
  useEffect(() => { let active = true; void callApi<{ institution: Institution; listings: Listing[] }>('getPublicInstitutionDetail', { id }).then((result) => { if (active) setRecord(result); }).catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : 'This institution profile is unavailable.'); }); return () => { active = false; }; }, [id]);
  if (error) return <Card className="notice-card"><PageHeading eyebrow="Institution network" title="Profile unavailable" description={error} /><Link className="button button--secondary" to="/institutions">Back to institutions</Link></Card>;
  if (!record) return <p className="form-hint" role="status">Loading institution profile…</p>;
  const { institution, listings } = record; return <div className="institution-public-page"><p><Link className="muted" to="/institutions">← Institution directory</Link></p>{institution.coverUrl && <img className="institution-public-cover" src={institution.coverUrl} alt="" />}<Card className="institution-public-header"><div className="institution-public-header__identity">{institution.logoUrl ? <img src={institution.logoUrl} alt={`Logo of ${institution.name}`} /> : <span>{institution.name.slice(0, 1).toUpperCase()}</span>}<div><h1><VerifiedBadge kind="institution" verified={institution.verified === true} />{institution.name}</h1><p className="muted">{[institution.type || institution.industry, institution.town, institution.region].filter(Boolean).join(' · ')}</p></div></div>{institution.description && <p>{institution.description}</p>}<p className="muted small">{[institution.address, institution.website].filter(Boolean).join(' · ')}</p>{institution.website && <a className="button button--secondary button--small" href={institution.website} target="_blank" rel="noreferrer">Institution website</a>}</Card><section className="section"><div className="section-heading"><div><h2>Published internships</h2><p className="muted small">Live opportunities associated with this verified institution.</p></div></div>{listings.length ? <div className="grid">{listings.map((listing) => <Card key={listing.id} className="stack"><Tag tone="success">Published placement</Tag><h3>{listing.title || listing.role}</h3><p className="muted small">{[listing.town, listing.region, listing.durationWeeks ? `${listing.durationWeeks} weeks` : ''].filter(Boolean).join(' · ')}</p><Link className="button button--secondary button--small" to={`/internships/${listing.id}`}>View internship</Link></Card>)}</div> : <Card><EmptyState title="No published internships yet">This institution has no live opportunities at the moment.</EmptyState></Card>}</section></div>;
}

type Student = { id: string; name: string; displayName?: string; course?: string; town?: string; region?: string; institutionName?: string; biography?: string; education?: string; experience?: string; skillsAndInterests?: string; interests?: string; linkedinUrl?: string; portfolioUrl?: string; githubUrl?: string; profilePictureUrl?: string | null; skills: string[] };
export function StudentDirectoryPage() {
  const [records, setRecords] = useState<Student[]>([]); const [query, setQuery] = useState(''); const [region, setRegion] = useState(''); const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading'); const [retry, setRetry] = useState(0);
  useEffect(() => { let active = true; setState('loading'); void callApi<{ records: Student[] }>('getPublicStudentDirectory', { q: query, region }).then((result) => { if (active) { setRecords(result.records); setState('ready'); } }).catch(() => { if (active) setState('error'); }); return () => { active = false; }; }, [query, region, retry]);
  return <><PageHeading eyebrow="Student network" title="Searchable student directory" description="Students appear only after explicit consent. Contact details and private placement records are never public." /><Card><div className="form-row"><label>Search students<input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Name, programme, institution, or skill" /></label><label>Region<select value={region} onChange={(event) => setRegion(event.target.value)}><option value="">All regions</option>{['Central', 'Eastern', 'Northern', 'Western'].map((item) => <option key={item}>{item}</option>)}</select></label></div></Card><section className="section">{state === 'loading' && <p className="form-hint" role="status">Loading visible student profiles…</p>}{state === 'error' && <p className="form-alert" role="alert">The student directory could not be loaded. <Button size="small" onClick={() => setRetry((value) => value + 1)}>Try again</Button></p>}{state === 'ready' && <div className="grid">{records.map((item) => <Card key={item.id} className="stack student-directory-card"><div className="student-directory-card__top">{item.profilePictureUrl ? <img src={item.profilePictureUrl} alt="" /> : <span>{String(item.name || '?').slice(0, 1).toUpperCase()}</span>}<div><Tag>{item.region || 'Student'}</Tag><h3>{item.name || 'Student profile'}</h3><p className="muted small">{item.course || 'Programme not listed'}{item.institutionName ? ` · ${item.institutionName}` : ''}</p></div></div>{item.biography && <p>{item.biography}</p>}{item.skills.length > 0 && <div>{item.skills.map((skill) => <Tag key={skill}>{skill}</Tag>)}</div>}<Link className="button button--secondary button--small" to={`/students/${item.id}`}>View public profile</Link></Card>)}{records.length === 0 && <Card><EmptyState title="No visible students match your search">Students control whether their profile appears in this directory.</EmptyState></Card>}</div>}</section></>;
}

export function StudentProfilePage() {
  const { id = '' } = useParams(); const [record, setRecord] = useState<Student | null>(null); const [error, setError] = useState('');
  useEffect(() => { let active = true; void callApi<{ profile: Student }>('getPublicStudentProfile', { id }).then((result) => { if (active) setRecord(result.profile); }).catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : 'This public profile is unavailable.'); }); return () => { active = false; }; }, [id]);
  if (error) return <Card className="notice-card"><PageHeading eyebrow="Student network" title="Profile unavailable" description={error} /><Link className="button button--secondary" to="/students">Back to directory</Link></Card>;
  if (!record) return <p className="form-hint" role="status">Loading public profile…</p>;
  return <><p><Link className="muted" to="/students">← Back to student directory</Link></p><Card className="public-student-profile stack"><div className="public-student-profile__header">{record.profilePictureUrl ? <img src={record.profilePictureUrl} alt={`Portrait of ${record.name}`} /> : <span>{String(record.name || '?').slice(0, 1).toUpperCase()}</span>}<div><p className="eyebrow">Public student profile</p><h1>{record.name || 'Student profile'}</h1><p className="muted">{[record.course, record.institutionName, record.town && record.region ? `${record.town}, ${record.region}` : record.region].filter(Boolean).join(' · ')}</p></div></div>{record.biography && <section><h2>About</h2><p>{record.biography}</p></section>}{record.education && <section><h2>Education</h2><p>{record.education}</p></section>}{record.experience && <section><h2>Experience</h2><p>{record.experience}</p></section>}{(record.skillsAndInterests || record.skills?.length) && <section><h2>Skills and interests</h2><p>{record.skillsAndInterests}</p>{record.skills?.map((skill) => <Tag key={skill}>{skill}</Tag>)}</section>}{(record.linkedinUrl || record.portfolioUrl || record.githubUrl) && <section><h2>Professional links</h2><div className="cluster">{record.linkedinUrl && <a className="button button--secondary button--small" href={record.linkedinUrl} target="_blank" rel="noreferrer">LinkedIn</a>}{record.portfolioUrl && <a className="button button--secondary button--small" href={record.portfolioUrl} target="_blank" rel="noreferrer">Portfolio</a>}{record.githubUrl && <a className="button button--secondary button--small" href={record.githubUrl} target="_blank" rel="noreferrer">GitHub</a>}</div></section>}</Card></>;
}

type Organization = { id: string; name: string; verified?: boolean; type?: string; industry?: string; town?: string; region?: string; address?: string; website?: string; description?: string; officialPhone?: string; contactEmail?: string; logoUrl?: string; coverUrl?: string; placementCount?: number };
export function OrganizationsPage() {
  const [records, setRecords] = useState<Organization[]>([]); const [query, setQuery] = useState(''); const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading'); const [retry, setRetry] = useState(0);
  useEffect(() => { let active = true; setState('loading'); void callApi<{ records: Organization[] }>('getPublicOrganizations', { q: query }).then((result) => { if (active) { setRecords(result.records); setState('ready'); } }).catch(() => { if (active) setState('error'); }); return () => { active = false; }; }, [query, retry]);
  return <><PageHeading eyebrow="Verified network" title="Organisation directory" description="Explore verified host organisations and the published internships connected to their public profiles." /><Card><label>Search organisations<input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Name, industry, town, or region" /></label></Card>{state === 'loading' && <p className="form-hint section" role="status">Loading verified organisations…</p>}{state === 'error' && <p className="form-alert section" role="alert">The organisation directory could not be loaded. <Button size="small" onClick={() => setRetry((value) => value + 1)}>Try again</Button></p>}<section className="section"><div className="grid">{state === 'ready' && records.map((item) => <Card key={item.id} className="stack"><div className="organization-directory-card__top">{item.logoUrl ? <img src={item.logoUrl} alt="" /> : <span>{item.name.slice(0, 1).toUpperCase()}</span>}<div><h3><VerifiedBadge kind="organization" verified={item.verified === true} />{item.name}</h3><p className="muted small">{[item.industry || item.type, item.town, item.region].filter(Boolean).join(' · ')}</p></div></div>{item.description && <p className="muted small">{item.description}</p>}<p className="small">{item.placementCount ?? 0} published {(item.placementCount ?? 0) === 1 ? 'internship' : 'internships'}</p><Link className="button button--secondary button--small" to={`/organizations/${item.id}`}>View organisation</Link></Card>)}{state === 'ready' && !records.length && <Card><EmptyState title="No organisations match your search">Verified public profiles will appear here when available.</EmptyState></Card>}</div></section></>;
}
export function OrganizationProfilePage() {
  const { id = '' } = useParams(); const [record, setRecord] = useState<{ organization: Organization; listings: Listing[] } | null>(null); const [error, setError] = useState('');
  useEffect(() => { let active = true; void callApi<{ organization: Organization; listings: Listing[] }>('getPublicOrganizationDetail', { id }).then((result) => { if (active) setRecord(result); }).catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : 'This organisation profile is unavailable.'); }); return () => { active = false; }; }, [id]);
  if (error) return <Card className="notice-card"><PageHeading eyebrow="Organisation network" title="Profile unavailable" description={error} /><Link className="button button--secondary" to="/organizations">Back to organisations</Link></Card>;
  if (!record) return <p className="form-hint" role="status">Loading organisation profile…</p>;
  const { organization, listings } = record; return <div className="organization-public-page"><p><Link className="muted" to="/organizations">← Organisation directory</Link></p>{organization.coverUrl && <img className="organization-public-cover" src={organization.coverUrl} alt="" />}<Card className="organization-public-header"><div className="organization-public-header__identity">{organization.logoUrl ? <img src={organization.logoUrl} alt={`Logo of ${organization.name}`} /> : <span>{organization.name.slice(0, 1).toUpperCase()}</span>}<div><h1><VerifiedBadge kind="organization" verified={organization.verified === true} />{organization.name}</h1><p className="muted">{[organization.industry || organization.type, organization.town, organization.region].filter(Boolean).join(' · ')}</p></div></div>{organization.description && <p>{organization.description}</p>}<div className="cluster">{organization.website && <a className="button button--secondary button--small" href={organization.website} target="_blank" rel="noreferrer">Organisation website</a>}{organization.contactEmail && <a className="button button--secondary button--small" href={`mailto:${organization.contactEmail}`}>Contact organisation</a>}</div></Card><section className="section"><div className="section-heading"><div><h2>Published internships</h2><p className="muted small">Only live, administrator-published opportunities are shown.</p></div></div>{listings.length ? <div className="grid">{listings.map((listing) => <Card key={listing.id} className="stack"><Tag tone="success">Published placement</Tag><h3>{listing.title || listing.role}</h3><p className="muted small">{[listing.town, listing.region, listing.durationWeeks ? `${listing.durationWeeks} weeks` : ''].filter(Boolean).join(' · ')}</p>{listing.description && <p className="muted small">{listing.description}</p>}<Link className="button button--secondary button--small" to={`/internships/${listing.id}`}>View internship</Link></Card>)}</div> : <Card><EmptyState title="No published internships yet">This organisation has no current openings. Check back later or browse all placements.</EmptyState></Card>}</section></div>;
}

export function InsightsPage() {
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setState('loading'); setError('');
    void callApi<any>('getPublicInsights')
      .then((result) => { if (active) { setData(result); setState('ready'); } })
      .catch((cause) => { if (active) { setError(cause instanceof Error ? cause.message : 'Insights could not be loaded.'); setState('error'); } });
    return () => { active = false; };
  }, [retry]);
  const breakdown = (title: string, rows: { label: string; count: number }[]) => <Card className="stack"><div><p className="eyebrow">Live distribution</p><h2>{title}</h2></div>{rows?.length ? rows.slice(0, 8).map((row) => <div className="insight-row" key={row.label}><div className="cluster cluster--between"><strong>{row.label}</strong><span className="muted small">{row.count}</span></div><ProgressBar value={row.count} max={Math.max(...rows.map((item) => item.count), 1)} label={`${row.count} published placements`} /></div>) : <EmptyState title="No live data yet">Published placements will appear here.</EmptyState>}</Card>;
  return <><PageHeading eyebrow="Placement intelligence" title="Insights" description="A live view of published placement coverage, available slots, locations, disciplines, institutions, and upcoming deadlines." />{state === 'loading' && <p className="form-hint" role="status">Loading placement insights…</p>}{state === 'error' && <p className="form-alert" role="alert">{error} <Button size="small" onClick={() => setRetry((value) => value + 1)}>Try again</Button></p>}{state === 'ready' && data && <><section className="grid section"><MetricCard label="Published placements" value={data.totals.placements} note="Current public listings" /><MetricCard label="Available slots" value={data.totals.slots} note="Across live listings" /><MetricCard label="Regions represented" value={data.totals.regions} note="Central, Eastern, Northern, and Western" /></section><section className="grid grid--two section">{breakdown('By region', data.byRegion)}{breakdown('By district', data.byDistrict)}{breakdown('By discipline', data.byDiscipline)}{breakdown('By institution', data.byInstitution)}{breakdown('Published by month', data.trends)}</section></>}</>;
}

export function AssessmentsPage() {
  const { user, profile, loading: authLoading } = useAuth();
  const [records, setRecords] = useState<any[]>([]);
  const [error, setError] = useState('');
  const [state, setState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    if (!user) { setRecords([]); setState('idle'); return () => { active = false; }; }
    setState('loading'); setError('');
    void callApi<{ records: any[] }>('getMyAssessments')
      .then((result) => { if (active) { setRecords(result.records); setState('ready'); } })
      .catch((cause) => { if (active) { setError(cause instanceof Error ? cause.message : 'Assessments could not be loaded.'); setState('error'); } });
    return () => { active = false; };
  }, [user?.id, retry]);
  if (authLoading) return <Card role="status"><p>Checking your account…</p></Card>;
  if (!user) return <Card className="notice-card"><PageHeading eyebrow="Assessment progress" title="Sign in to view assessments" description="Assessment records are private to the student, assigned supervisor, institution coordinator, and authorized administrators." /><AuthLink className="button button--primary" to="/login">Sign in</AuthLink></Card>;
  const pending = records.filter((item) => !['completed', 'submitted', 'signed'].includes(item.status));
  const overdue = records.filter((item) => item.overdue);
  return <><PageHeading eyebrow="Assessment progress" title="Assessments" description={`Track ${profile?.role === 'student' ? 'your student and supervisor assessments' : 'assessment progress in your authorized workspace'}, including pending and overdue items.`} />{state === 'loading' && <p className="form-hint" role="status">Loading authorized assessment records…</p>}{state === 'error' && <p className="form-alert" role="alert">{error} <Button size="small" onClick={() => setRetry((value) => value + 1)}>Try again</Button></p>}{state === 'ready' && <><section className="grid"><MetricCard label="Total assessments" value={records.length} note="Authorized records only" /><MetricCard label="Pending" value={pending.length} note="Still requiring action" /><MetricCard label="Overdue" value={overdue.length} note="Past due and incomplete" /></section><section className="section"><Card>{records.length ? <div className="table-wrap"><table><thead><tr><th>Assessment</th><th>Role</th><th>Due</th><th>Status</th></tr></thead><tbody>{records.map((item) => <tr key={item.id}><td><strong>{item.title || item.assessmentType || 'Placement assessment'}</strong><br /><span className="muted small">{item.placementTitle || item.studentName || 'Placement record'}</span></td><td>{item.assessorRole || item.role || 'Supervisor'}</td><td>{item.dueDate ? dateLabel(item.dueDate) : 'Not listed'}</td><td><Tag tone={item.overdue ? 'accent' : item.status === 'completed' ? 'success' : 'warning'}>{item.overdue ? 'Overdue' : item.status || 'Pending'}</Tag></td></tr>)}</tbody></table></div> : <EmptyState title="No assessments assigned">Assessment records will appear after a placement workflow creates them.</EmptyState>}</Card></section></>}</>;
}
