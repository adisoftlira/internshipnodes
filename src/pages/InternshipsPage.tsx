import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Search, SlidersHorizontal, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Eyebrow } from '@/components/shared/marks';
import { PlacementTicket, type PlacementListing } from '@/components/placements/placement-ticket';
import { placements } from '../data/content';
import { usePublishedRecords } from '../lib/usePublishedRecords';
import { useAuth } from '../lib/AuthContext';
import { callApi } from '../lib/api';
import { applicationStatusLabel } from '../lib/applicationStatus';
import { calendarDaysUntil } from '../lib/calendarDate';
import { DataFreshness } from '../components/pwa/DataFreshness';
import { cn } from '@/lib/utils';

type Listing = PlacementListing;
type View = 'all' | 'featured' | 'closing';
type Sort = 'deadline' | 'newest' | 'places' | 'name';
type GroupBy = 'none' | 'discipline' | 'location' | 'institution';
type StudentDashboard = { applications: { internshipId: string; status: string }[] };

const prototypeListings: Listing[] = placements.map((placement) => ({ ...placement, id: String(placement.id), title: placement.role, district: placement.town, discipline: placement.role, institution: placement.host, stipend: placement.support, durationWeeks: null, applicationDeadline: null }));
const itemDiscipline = (item: Listing) => item.discipline || item.role;
const itemDistrict = (item: Listing) => item.district || item.town;
const itemInstitution = (item: Listing) => item.institution || item.host;
const itemTitle = (item: Listing) => item.title || item.role;
const isPaid = (item: Listing) => /paid|stipend/i.test(item.stipend || item.support || '');
const closingSoon = (value?: string | null) => { const days = calendarDaysUntil(value); return days !== null && days >= 0 && days <= 14; };
const toggleIn = (list: string[], set: (value: string[]) => void, value: string) => set(list.includes(value) ? list.filter((entry) => entry !== value) : [...list, value]);

export function InternshipsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const region = searchParams.get('region') || '';
  const [queryText, setQueryText] = useState('');
  const [fields, setFields] = useState<string[]>([]);
  const [districts, setDistricts] = useState<string[]>([]);
  const [hosts, setHosts] = useState<string[]>([]);
  const [paidOnly, setPaidOnly] = useState(false);
  const [view, setView] = useState<View>('all');
  const [groupBy, setGroupBy] = useState<GroupBy>('none');
  const [sort, setSort] = useState<Sort>('deadline');
  const [applying, setApplying] = useState('');
  const [appliedIds, setAppliedIds] = useState<Set<string>>(() => new Set());
  const [applicationStatuses, setApplicationStatuses] = useState<Map<string, string>>(() => new Map());
  const [applyError, setApplyError] = useState('');
  const [reportId, setReportId] = useState('');
  const [reportReason, setReportReason] = useState('inaccurate');
  const [reportDetails, setReportDetails] = useState('');
  const [reportError, setReportError] = useState('');
  const [reportPending, setReportPending] = useState(false);
  const { records: listings, loading, error, isPrototype, reload } = usePublishedRecords<Listing>('internships', prototypeListings);
  const { user, profile } = useAuth();

  useEffect(() => {
    if (!user || profile?.role !== 'student' || profile?.status !== 'active') return;
    let active = true;
    void callApi<StudentDashboard>('getMyDashboard')
      .then((result) => {
        if (!active) return;
        setAppliedIds(new Set((result.applications ?? []).map((item) => item.internshipId)));
        setApplicationStatuses(new Map((result.applications ?? []).map((item) => [item.internshipId, item.status])));
      })
      .catch(() => undefined);
    return () => { active = false; };
  }, [user, profile?.role, profile?.status]);

  const options = useMemo(() => ({
    disciplines: [...new Set(listings.map(itemDiscipline).filter(Boolean))].sort(),
    districts: [...new Set(listings.map(itemDistrict).filter(Boolean))].sort(),
    hosts: [...new Set(listings.map(itemInstitution).filter(Boolean))].sort(),
  }), [listings]);

  const results = useMemo(() => {
    const term = queryText.trim().toLocaleLowerCase();
    const list = listings.filter((item) => {
      const haystack = `${itemTitle(item)} ${item.description || ''} ${item.host || ''} ${item.town || ''} ${item.region || ''} ${itemDiscipline(item)} ${itemInstitution(item)}`.toLocaleLowerCase();
      const matchesView = view === 'featured' ? item.featured === true : view === 'closing' ? closingSoon(item.applicationDeadline) : true;
      return matchesView && (!term || haystack.includes(term)) && (!region || item.region === region)
        && (fields.length === 0 || fields.includes(itemDiscipline(item)))
        && (districts.length === 0 || districts.includes(itemDistrict(item)))
        && (hosts.length === 0 || hosts.includes(itemInstitution(item)))
        && (!paidOnly || isPaid(item));
    });
    return [...list].sort((a, b) => {
      if (sort === 'newest') return new Date(b.publishedAt || 0).getTime() - new Date(a.publishedAt || 0).getTime();
      if (sort === 'places') return b.slots - a.slots;
      if (sort === 'name') return itemTitle(a).localeCompare(itemTitle(b));
      const da = a.applicationDeadline ? new Date(a.applicationDeadline).getTime() : Number.MAX_SAFE_INTEGER;
      const db = b.applicationDeadline ? new Date(b.applicationDeadline).getTime() : Number.MAX_SAFE_INTEGER;
      return da - db;
    });
  }, [listings, queryText, region, fields, districts, hosts, paidOnly, view, sort]);

  const groups = useMemo(() => {
    if (groupBy === 'none') return [['', results] as const];
    const map = new Map<string, Listing[]>();
    results.forEach((item) => {
      const key = groupBy === 'discipline' ? itemDiscipline(item) : groupBy === 'institution' ? itemInstitution(item) : `${itemDistrict(item)}, ${item.region}`;
      map.set(key, [...(map.get(key) || []), item]);
    });
    return [...map.entries()];
  }, [results, groupBy]);

  const setRegionFilter = (value: string) => setSearchParams((current) => { const next = new URLSearchParams(current); if (value) next.set('region', value); else next.delete('region'); return next; });
  const clear = () => { setFields([]); setDistricts([]); setHosts([]); setPaidOnly(false); setQueryText(''); setRegionFilter(''); setView('all'); };
  const activeCount = fields.length + districts.length + hosts.length + (paidOnly ? 1 : 0) + (region ? 1 : 0) + (view !== 'all' ? 1 : 0);

  async function apply(listing: Listing) {
    if (!user || profile?.role !== 'student' || appliedIds.has(listing.id)) return;
    setApplyError(''); setApplying(listing.id);
    try {
      await callApi('submitApplication', { internshipId: listing.id });
      setAppliedIds((current) => new Set(current).add(listing.id));
      setApplicationStatuses((current) => new Map(current).set(listing.id, 'applied'));
    } catch (cause) { setApplyError(cause instanceof Error ? cause.message : 'Your application could not be submitted.'); }
    finally { setApplying(''); }
  }

  async function submitReport(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (reportPending) return;
    setReportPending(true); setReportError('');
    try {
      await callApi('submitContentReport', { targetType: 'internship', targetId: reportId, reason: reportReason, details: reportDetails, email: profile?.email || '' });
      setReportId(''); setReportDetails('');
    } catch (cause) { setReportError(cause instanceof Error ? cause.message : 'The report could not be submitted.'); }
    finally { setReportPending(false); }
  }

  const applyControl = (item: Listing) => {
    const applicationStatus = applicationStatuses.get(item.id);
    if (applicationStatus) return <Button size="sm" variant="outline" disabled>{applicationStatus === 'applied' ? 'Applied' : applicationStatusLabel(applicationStatus)}</Button>;
    if (item.slots === 0) return <Button size="sm" variant="outline" disabled>Full</Button>;
    if (!user) return <Link to="/login?modal=1" className="inline-flex h-8 items-center justify-center rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary/90">Sign in to apply</Link>;
    if (profile?.role !== 'student') return <Button size="sm" variant="outline" disabled>Student account required</Button>;
    return <Button size="sm" disabled={Boolean(applying)} onClick={() => void apply(item)}>{applying === item.id ? 'Submitting…' : 'Apply'}</Button>;
  };

  const reportDialog = (item: Listing) => (
    <Dialog open={reportId === item.id} onOpenChange={(open) => setReportId(open ? item.id : '')}>
      <DialogTrigger render={<Button type="button" variant="ghost" size="sm" className="h-8 justify-start px-2 text-muted-foreground" />}>Report</DialogTrigger>
      <DialogContent>
        <form className="flex flex-col gap-4" onSubmit={submitReport}>
          <DialogHeader>
            <DialogTitle>Report a concern</DialogTitle>
            <DialogDescription>Report inaccurate or unsafe listing information. An administrator reviews every report.</DialogDescription>
          </DialogHeader>
          <label className="flex flex-col gap-1.5 text-sm">
            Reason
            <select className="h-9 rounded-md border bg-card px-2 text-sm" value={reportReason} onChange={(event) => setReportReason(event.target.value)}>
              <option value="inaccurate">Inaccurate information</option>
              <option value="expired">Expired or unavailable</option>
              <option value="unsafe">Unsafe or inappropriate</option>
              <option value="other">Other concern</option>
            </select>
          </label>
          <label className="flex flex-col gap-1.5 text-sm">
            Details
            <textarea className="min-h-20 rounded-md border bg-card p-2 text-sm" rows={3} maxLength={2000} value={reportDetails} onChange={(event) => setReportDetails(event.target.value)} />
          </label>
          {reportError && <p className="text-sm text-destructive" role="alert">{reportError}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={reportPending} onClick={() => setReportId('')}>Cancel</Button>
            <Button type="submit" disabled={reportPending}>{reportPending ? 'Submitting…' : 'Submit report'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );

  const filters = (
    <div className="flex flex-col gap-7">
      <FilterGroup legend="Field">
        {options.disciplines.map((value) => <CheckRow key={value} id={`field-${value}`} label={value} count={listings.filter((item) => itemDiscipline(item) === value).length} checked={fields.includes(value)} onChange={() => toggleIn(fields, setFields, value)} />)}
      </FilterGroup>
      <FilterGroup legend="District">
        {options.districts.map((value) => <CheckRow key={value} id={`district-${value}`} label={value} count={listings.filter((item) => itemDistrict(item) === value).length} checked={districts.includes(value)} onChange={() => toggleIn(districts, setDistricts, value)} />)}
      </FilterGroup>
      <FilterGroup legend="Region">
        {['Central', 'Eastern', 'Northern', 'Western'].map((value) => <CheckRow key={value} id={`region-${value}`} label={value} checked={region === value} onChange={() => setRegionFilter(region === value ? '' : value)} />)}
      </FilterGroup>
      <FilterGroup legend="Host organisation">
        {options.hosts.map((value) => <CheckRow key={value} id={`host-${value}`} label={value} checked={hosts.includes(value)} onChange={() => toggleIn(hosts, setHosts, value)} />)}
      </FilterGroup>
      <FilterGroup legend="Stipend">
        <CheckRow id="paid-only" label="Paid placements only" checked={paidOnly} onChange={() => setPaidOnly(!paidOnly)} />
      </FilterGroup>
    </div>
  );

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-8 px-4 py-10 md:px-6 md:py-14">
      <header className="flex flex-col gap-3">
        <Eyebrow>Placement marketplace</Eyebrow>
        <h1 className="text-4xl font-semibold md:text-5xl">Open placements</h1>
        <p className="max-w-2xl leading-relaxed text-muted-foreground text-pretty">Every placement here was requested by a host organisation and reviewed by our team before it was published.</p>
        {isPrototype && <p className="text-sm text-muted-foreground">These example listings are for display only and are not current opportunities.</p>}
      </header>
      <DataFreshness action="getPublicInternshipListings" />
      <div className="grid gap-8 lg:grid-cols-[15rem_1fr]">
        <aside aria-label="Filters" className="hidden lg:block"><div className="sticky top-24">{filters}</div></aside>
        <div className="flex min-w-0 flex-col gap-5">
          <div className="flex flex-col gap-3 md:flex-row md:items-center">
            <label className="relative flex-1">
              <span className="sr-only">Search placements</span>
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input value={queryText} onChange={(event) => setQueryText(event.target.value)} placeholder="Role, host, town or region" className="h-10 pl-9" type="search" />
            </label>
            <div className="flex items-center gap-2">
              <ToggleGroup value={[view]} onValueChange={(value) => { const next = value[0] as View | undefined; if (next) setView(next); }} variant="outline" aria-label="Placement view" className="h-10">
                <ToggleGroupItem value="all" className="h-10 px-3">All</ToggleGroupItem>
                <ToggleGroupItem value="featured" className="h-10 px-3">Featured</ToggleGroupItem>
                <ToggleGroupItem value="closing" className="h-10 px-3">Closing soon</ToggleGroupItem>
              </ToggleGroup>
              <Sheet>
                <SheetTrigger render={<Button variant="outline" className="h-10 lg:hidden" />}>
                  <SlidersHorizontal data-icon="inline-start" aria-hidden />
                  Filters
                  {activeCount > 0 && <span className="rounded-full bg-primary px-1.5 text-xs text-primary-foreground">{activeCount}</span>}
                </SheetTrigger>
                <SheetContent side="left" className="w-80 overflow-y-auto">
                  <SheetHeader><SheetTitle>Filters</SheetTitle></SheetHeader>
                  <div className="px-4 pb-8">{filters}</div>
                </SheetContent>
              </Sheet>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-3">
            <p className="text-sm text-muted-foreground" aria-live="polite" role="status">
              {loading ? 'Loading published internships…' : <><span className="font-medium text-foreground">{results.length}</span> {results.length === 1 ? 'placement' : 'placements'}</>}
              {activeCount > 0 && (
                <Button variant="link" size="sm" onClick={clear} className="ml-1 h-auto px-1"><X data-icon="inline-start" aria-hidden />Clear filters</Button>
              )}
            </p>
            <div className="flex flex-wrap items-center gap-4 text-sm">
              <label className="flex shrink-0 items-center gap-2">
                <span className="whitespace-nowrap text-muted-foreground">Group by</span>
                <select value={groupBy} onChange={(event) => setGroupBy(event.target.value as GroupBy)} className="h-8 rounded-md border bg-card px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <option value="none">None</option>
                  <option value="discipline">Field</option>
                  <option value="location">Location</option>
                  <option value="institution">Host organisation</option>
                </select>
              </label>
              <label className="flex shrink-0 items-center gap-2">
                <span className="whitespace-nowrap text-muted-foreground">Sort by</span>
                <select value={sort} onChange={(event) => setSort(event.target.value as Sort)} className="h-8 rounded-md border bg-card px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <option value="deadline">Closing soonest</option>
                  <option value="newest">Newest first</option>
                  <option value="places">Most places</option>
                  <option value="name">Title A–Z</option>
                </select>
              </label>
            </div>
          </div>
          {error && <p className="text-sm text-destructive" role="alert">Published internships could not be loaded: {error} <Button variant="link" size="sm" onClick={reload}>Try again</Button></p>}
          {applyError && <p className="text-sm text-destructive" role="alert">{applyError}</p>}
          {!loading && !error && results.length === 0 && (
            <Empty className="border border-dashed">
              <EmptyHeader>
                <EmptyTitle>No placements match those filters</EmptyTitle>
                <EmptyDescription>Try another keyword or district, or remove the stipend filter.</EmptyDescription>
              </EmptyHeader>
              <Button variant="outline" onClick={clear}>Clear all filters</Button>
            </Empty>
          )}
          {results.length > 0 && groups.map(([label, items]) => (
            <section className="flex flex-col gap-3" key={label || 'all'}>
              {label && <div className="flex items-baseline justify-between pt-2"><h2 className="text-lg font-semibold">{label}</h2><span className="text-xs text-muted-foreground">{items.length} placements</span></div>}
              <ul className="flex flex-col gap-3">
                {items.map((item) => (
                  <li key={item.id}>
                    <PlacementTicket placement={item} panelAction={<>{applyControl(item)}{reportDialog(item)}</>} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
          <p className="pt-4 text-sm text-muted-foreground">Looking ahead? <Link to="/deadlines" className="underline underline-offset-4">Check the deadline calendar</Link>.</p>
        </div>
      </div>
    </div>
  );
}

function FilterGroup({ legend, children }: { legend: string; children: React.ReactNode }) {
  return (
    <fieldset className="flex flex-col gap-2.5">
      <legend className="mb-2.5 text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground">{legend}</legend>
      {children}
    </fieldset>
  );
}

function CheckRow({ id, label, count, checked, onChange }: { id: string; label: string; count?: number; checked: boolean; onChange: () => void }) {
  return (
    <div className={cn('flex items-center gap-2.5', count === 0 && 'opacity-50')}>
      <Checkbox id={id} checked={checked} onCheckedChange={onChange} />
      <Label htmlFor={id} className="flex-1 font-normal">{label}</Label>
      {count !== undefined && <span className="text-xs tabular-nums text-muted-foreground">{count}</span>}
    </div>
  );
}
