import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowUpRight, CalendarDays, MapPin } from 'lucide-react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { DirectoryShell } from '@/components/shared/directory-shell';
import { Eyebrow, InstitutionMark, OrgMark, StudentMark, VerifiedBadge } from '@/components/shared/marks';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { PlacementTicket, type PlacementListing } from '@/components/placements/placement-ticket';
import { callApi } from '../lib/api';

type Listing = PlacementListing;
type Organization = {
  id: string; name: string; verified?: boolean; type?: string; industry?: string; town?: string; region?: string; address?: string;
  website?: string; description?: string; officialPhone?: string; contactEmail?: string; logoUrl?: string; coverUrl?: string;
  placementCount?: number; supervision?: string; size?: string; founded?: number | string;
};
type Institution = {
  id: string; name: string; verified?: boolean; type?: string; industry?: string; town: string; region: string; address?: string;
  website?: string; description?: string; logoUrl?: string; coverUrl?: string; placementCount: number;
};
type Student = {
  id: string; name: string; displayName?: string; course?: string; town?: string; region?: string; institutionName?: string;
  biography?: string; education?: string; experience?: string; skillsAndInterests?: string; interests?: string;
  linkedinUrl?: string; portfolioUrl?: string; githubUrl?: string; profilePictureUrl?: string | null; skills: string[];
};
const regions = ['Central', 'Eastern', 'Northern', 'Western'];
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('') || 'IN';
const location = (item: { town?: string; region?: string }) => [item.town, item.region].filter(Boolean).join(' · ');

export function OrganizationsPage() {
  const [params] = useSearchParams(); const q = params.get('q') || ''; const sector = params.get('sector') || '';
  const [records, setRecords] = useState<Organization[]>([]); const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading'); const [retry, setRetry] = useState(0);
  useEffect(() => { let active = true; setState('loading'); void callApi<{ records: Organization[] }>('getPublicOrganizations', { q }).then((result) => { if (active) { setRecords(result.records); setState('ready'); } }).catch(() => { if (active) setState('error'); }); return () => { active = false; }; }, [q, retry]);
  const sectors = [...new Set(records.map((record) => record.industry || record.type).filter((value): value is string => Boolean(value)))].sort();
  const list = records.filter((item) => (!sector || (item.industry || item.type) === sector) && (!q || `${item.name} ${item.industry} ${item.type} ${item.town} ${item.region} ${item.description}`.toLowerCase().includes(q.toLowerCase()))).sort((a, b) => Number(Boolean(b.verified)) - Number(Boolean(a.verified)));
  return (
    <DirectoryShell eyebrow="Organisation directory" title="Host organisations" intro="A blue mark means our team checked the organisation's registration and spoke to a named supervisor before publishing any placement." basePath="/organizations" q={q} placeholder="Name, sector or district" chips={sectors} activeChip={sector} chipParam="sector" count={list.length} noun={['organisation', 'organisations']}>
      {state === 'loading' && <p className="text-sm text-muted-foreground" role="status">Loading verified organisations…</p>}
      {state === 'error' && <div className="rounded-xl border border-dashed p-8 text-center"><p className="font-medium">The organisation directory could not be loaded.</p><Button variant="outline" className="mt-4" onClick={() => setRetry((value) => value + 1)}>Try again</Button></div>}
      {state === 'ready' && (list.length === 0 ? (
        <Empty className="border border-dashed"><EmptyHeader><EmptyTitle>No organisations match</EmptyTitle><EmptyDescription>Try another sector or search term.</EmptyDescription></EmptyHeader></Empty>
      ) : (
        <ul className="flex flex-col divide-y rounded-xl border bg-card">
          {list.map((item) => {
            const count = item.placementCount ?? 0;
            return <li key={item.id}><Link to={`/organizations/${item.id}`} className="grid gap-4 p-5 transition-colors hover:bg-muted/50 md:grid-cols-[1fr_12rem_8rem] md:items-center">
              <div className="flex items-start gap-4"><OrgMark initials={initials(item.name)} />
                <div className="flex min-w-0 flex-col gap-1"><span className="flex flex-wrap items-center gap-1.5 font-semibold">{item.name}{item.verified ? <VerifiedBadge kind="organisation" /> : <span className="rounded-full border px-2 py-0.5 text-xs font-normal text-muted-foreground">Verification pending</span>}</span>
                  <span className="line-clamp-1 text-sm text-muted-foreground">{item.description || 'Verified host organisation on InternshipNode.'}</span></div></div>
              <span className="text-sm text-muted-foreground md:text-right">{[item.industry || item.type, item.town].filter(Boolean).join(' · ')}</span>
              <span className="text-sm font-medium md:text-right">{count} open {count === 1 ? 'placement' : 'placements'}</span>
            </Link></li>;
          })}
        </ul>
      ))}
    </DirectoryShell>
  );
}

export function OrganizationProfilePage() {
  const { id = '' } = useParams(); const [record, setRecord] = useState<{ organization: Organization; listings: Listing[] } | null>(null); const [error, setError] = useState('');
  useEffect(() => { let active = true; setRecord(null); setError(''); void callApi<{ organization: Organization; listings: Listing[] }>('getPublicOrganizationDetail', { id }).then((result) => { if (active) setRecord(result); }).catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : 'This organisation profile is unavailable.'); }); return () => { active = false; }; }, [id]);
  if (error) return <Unavailable eyebrow="Organisation directory" title="Organisation profile unavailable" error={error} backTo="/organizations" backLabel="Organisations" />;
  if (!record) return <Loading label="Loading organisation profile…" />;
  const { organization: org, listings } = record;
  const facts = [['Sector', org.industry || org.type || 'Not listed'], ['Location', location(org) || org.address || 'Not listed'], ['Open placements', String(listings.length)], ...(org.size ? [['Team size', org.size]] : []), ...(org.founded ? [['Founded', String(org.founded)]] : [])];
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-10 px-4 py-8 md:px-6 md:py-12">
      <Link to="/organizations" className="flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" aria-hidden />Organisations</Link>
      {org.coverUrl && <img src={org.coverUrl} alt="" className="h-44 w-full rounded-2xl object-cover md:h-64" />}
      <header className="grid gap-8 border-b pb-10 md:grid-cols-[1fr_20rem]">
        <div className="flex flex-col gap-5"><OrgMark initials={initials(org.name)} className="size-16 text-lg" />
          <div className="flex flex-col gap-2"><h1 className="flex flex-wrap items-center gap-2 text-4xl font-semibold md:text-5xl">{org.name}{org.verified && <VerifiedBadge kind="organisation" className="[&_svg]:size-7" />}</h1><p className="text-muted-foreground">{[org.industry || org.type, org.address || location(org)].filter(Boolean).join(' · ')}</p></div>
          {org.description && <p className="max-w-2xl text-lg leading-relaxed text-pretty">{org.description}</p>}
          <div className="flex flex-wrap gap-2">{org.website && <a href={org.website} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center gap-2 rounded-md border px-3 text-sm font-medium hover:bg-muted">Organisation website<ArrowUpRight className="size-4" aria-hidden /></a>}{org.contactEmail && <a href={`mailto:${org.contactEmail}`} className="inline-flex h-9 items-center rounded-md border px-3 text-sm font-medium hover:bg-muted">Contact organisation</a>}</div>
        </div>
        <dl className="flex flex-col divide-y self-start rounded-xl border bg-card text-sm">{facts.map(([label, value]) => <div key={label} className="flex justify-between gap-4 p-4"><dt className="text-muted-foreground">{label}</dt><dd className="text-right font-medium">{value}</dd></div>)}</dl>
      </header>
      {org.verified === false && <div className="rounded-xl border bg-muted/50 p-4"><p className="font-medium">Verification in progress</p><p className="mt-1 text-sm leading-relaxed text-muted-foreground">This organisation's placements will be published once our team has confirmed its registration and supervisor.</p></div>}
      {org.supervision && <section className="grid gap-6 md:grid-cols-[16rem_1fr]"><Eyebrow>How interns are supervised</Eyebrow><p className="max-w-2xl leading-relaxed">{org.supervision}</p></section>}
      <section className="flex flex-col gap-5 border-t pt-10"><h2 className="text-2xl font-semibold">Open placements</h2>{listings.length ? <div className="grid gap-4 lg:grid-cols-2">{listings.map((item) => <PlacementTicket key={item.id} placement={item} />)}</div> : <p className="text-muted-foreground">No placements are open right now.</p>}</section>
    </div>
  );
}

export function InstitutionsPage() {
  const [params] = useSearchParams(); const q = params.get('q') || ''; const type = params.get('type') || '';
  const [records, setRecords] = useState<Institution[]>([]); const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading'); const [retry, setRetry] = useState(0);
  useEffect(() => { let active = true; setState('loading'); void callApi<{ records: Institution[] }>('getPublicInstitutions').then((result) => { if (active) { setRecords(result.records); setState('ready'); } }).catch(() => { if (active) setState('error'); }); return () => { active = false; }; }, [retry]);
  const types = [...new Set(records.map((record) => record.type || record.industry).filter((value): value is string => Boolean(value)))].sort();
  const list = records.filter((item) => (!type || (item.type || item.industry) === type) && (!q || `${item.name} ${item.type} ${item.industry} ${item.town} ${item.region}`.toLowerCase().includes(q.toLowerCase())));
  return (
    <DirectoryShell eyebrow="Institution directory" title="Universities and institutes" intro="A green mark means our team confirmed the institution's accreditation and the contact at its placement office." basePath="/institutions" q={q} placeholder="Institution, programme or district" chips={types} activeChip={type} chipParam="type" count={list.length} noun={['institution', 'institutions']}>
      {state === 'loading' && <p className="text-sm text-muted-foreground" role="status">Loading verified institutions…</p>}
      {state === 'error' && <div className="rounded-xl border border-dashed p-8 text-center"><p className="font-medium">The institution directory could not be loaded.</p><Button variant="outline" className="mt-4" onClick={() => setRetry((value) => value + 1)}>Try again</Button></div>}
      {state === 'ready' && (list.length === 0 ? <Empty className="border border-dashed"><EmptyHeader><EmptyTitle>No institutions match</EmptyTitle><EmptyDescription>Try searching by programme or district.</EmptyDescription></EmptyHeader></Empty> : (
        <ul className="grid gap-4 md:grid-cols-2">{list.map((item) => <li key={item.id}><Link to={`/institutions/${item.id}`} className="flex h-full flex-col gap-5 rounded-xl border bg-card p-6 transition-all hover:-translate-y-0.5 hover:border-foreground/25">
          <div className="flex items-start gap-4"><InstitutionMark initials={initials(item.name)} className="size-14 text-base" /><div className="flex flex-col gap-1"><span className="flex items-center gap-1.5 text-lg font-semibold leading-snug">{item.name}{item.verified && <VerifiedBadge kind="institution" />}</span><span className="text-sm text-muted-foreground">{[item.type || item.industry, item.town].filter(Boolean).join(' · ')}</span></div></div>
          <dl className="mt-auto grid grid-cols-3 gap-4 border-t border-dashed pt-4 text-sm"><div className="flex flex-col gap-0.5"><dt className="text-xs text-muted-foreground">Published placements</dt><dd className="font-medium">{item.placementCount}</dd></div><div className="flex flex-col gap-0.5"><dt className="text-xs text-muted-foreground">Region</dt><dd className="font-medium">{item.region || 'Not listed'}</dd></div><div className="flex flex-col gap-0.5"><dt className="text-xs text-muted-foreground">Verification</dt><dd className="font-medium">{item.verified ? 'Verified' : 'In review'}</dd></div></dl>
        </Link></li>)}</ul>
      ))}
    </DirectoryShell>
  );
}

export function InstitutionProfilePage() {
  const { id = '' } = useParams(); const [record, setRecord] = useState<{ institution: Institution; listings: Listing[] } | null>(null); const [error, setError] = useState('');
  useEffect(() => { let active = true; setRecord(null); setError(''); void callApi<{ institution: Institution; listings: Listing[] }>('getPublicInstitutionDetail', { id }).then((result) => { if (active) setRecord(result); }).catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : 'This institution profile is unavailable.'); }); return () => { active = false; }; }, [id]);
  if (error) return <Unavailable eyebrow="Institution directory" title="Institution profile unavailable" error={error} backTo="/institutions" backLabel="Institutions" />;
  if (!record) return <Loading label="Loading institution profile…" />;
  const { institution: inst, listings } = record;
  return (
    <div className="flex flex-col">
      {inst.coverUrl ? <img src={inst.coverUrl} alt="" className="h-56 w-full object-cover md:h-72" /> : <div className="h-40 border-b bg-muted/50 md:h-56" />}
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-10 px-4 pb-12 md:px-6">
        <header className="relative -mt-12 flex flex-col gap-5 rounded-2xl border bg-card p-6 md:-mt-16 md:p-8">
          <Link to="/institutions" className="flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" aria-hidden />Institutions</Link>
          <div className="flex flex-col gap-5 md:flex-row md:items-center"><InstitutionMark initials={initials(inst.name)} className="size-20 text-xl" /><div className="flex flex-col gap-1.5"><h1 className="flex flex-wrap items-center gap-2 text-3xl font-semibold md:text-4xl">{inst.name}{inst.verified && <VerifiedBadge kind="institution" className="[&_svg]:size-6" />}</h1><p className="text-muted-foreground">{[inst.type || inst.industry, inst.town, inst.region].filter(Boolean).join(' · ')}</p></div></div>
          {inst.description && <p className="max-w-3xl leading-relaxed text-pretty">{inst.description}</p>}
          <dl className="grid gap-4 border-t border-dashed pt-5 text-sm sm:grid-cols-2"><div className="flex flex-col gap-0.5"><dt className="text-xs text-muted-foreground">Published placements</dt><dd className="font-medium">{listings.length}</dd></div><div className="flex flex-col gap-0.5"><dt className="text-xs text-muted-foreground">Placement office</dt><dd className="font-medium">Contact information is shared by the institution</dd></div></dl>
          {inst.website && <a href={inst.website} target="_blank" rel="noreferrer" className="inline-flex w-fit h-9 items-center gap-2 rounded-md border px-3 text-sm font-medium hover:bg-muted">Institution website<ArrowUpRight className="size-4" aria-hidden /></a>}
        </header>
        <section className="flex flex-col gap-4"><Eyebrow>Published placement opportunities</Eyebrow><h2 className="text-2xl font-semibold">Open placements</h2>{listings.length ? <div className="grid gap-4 lg:grid-cols-2">{listings.map((item) => <PlacementTicket key={item.id} placement={item} />)}</div> : <p className="text-sm text-muted-foreground">No live opportunities are connected to this institution yet.</p>}</section>
      </div>
    </div>
  );
}

export function StudentDirectoryPage() {
  const [params] = useSearchParams(); const initialQ = params.get('q') || ''; const initialRegion = params.get('region') || '';
  const query = initialQ; const region = initialRegion; const [records, setRecords] = useState<Student[]>([]); const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading'); const [retry, setRetry] = useState(0);
  useEffect(() => { let active = true; setState('loading'); void callApi<{ records: Student[] }>('getPublicStudentDirectory', { q: query, region }).then((result) => { if (active) { setRecords(result.records); setState('ready'); } }).catch(() => { if (active) setState('error'); }); return () => { active = false; }; }, [query, region, retry]);
  const list = records.filter((item) => !region || item.region === region);
  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-8 px-4 py-10 md:px-6 md:py-14">
      <header className="flex flex-col gap-3"><Eyebrow>Student directory</Eyebrow><h1 className="text-4xl font-semibold md:text-5xl">Students looking for placements</h1><p className="max-w-2xl leading-relaxed text-muted-foreground text-pretty">Students choose to list their profile here. Hosts can view public profiles; CVs are only shared when a student applies.</p></header>
      <form action="/students" className="flex flex-col gap-3 border-b pb-4 sm:flex-row sm:items-center"><label className="relative min-w-0 flex-1"><span className="sr-only">Search students</span><input name="q" defaultValue={initialQ} placeholder="Programme, skill or institution" className="h-10 w-full rounded-md border bg-card px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" /></label><select name="region" defaultValue={initialRegion} aria-label="Region" className="h-10 w-auto shrink-0 rounded-md border bg-card px-3 text-sm"><option value="">All regions</option>{regions.map((value) => <option key={value}>{value}</option>)}</select><Button type="submit" variant="outline" className="h-10 shrink-0">Search</Button></form>
      {state === 'loading' && <p className="text-sm text-muted-foreground" role="status">Loading visible student profiles…</p>}
      {state === 'error' && <div className="rounded-xl border border-dashed p-8 text-center"><p className="font-medium">The student directory could not be loaded.</p><Button variant="outline" className="mt-4" onClick={() => setRetry((value) => value + 1)}>Try again</Button></div>}
      {state === 'ready' && <><p className="border-b pb-3 text-sm text-muted-foreground"><span className="font-medium text-foreground">{list.length}</span> {list.length === 1 ? 'student' : 'students'}</p>{list.length === 0 ? <Empty className="border border-dashed"><EmptyHeader><EmptyTitle>No students match</EmptyTitle><EmptyDescription>Students control whether their profile appears in this directory. Try a broader skill or another field.</EmptyDescription></EmptyHeader></Empty> : (
        <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{list.map((student) => <li key={student.id}><Link to={`/students/${student.id}`} className="flex h-full flex-col gap-4 rounded-xl border bg-card p-5 transition-all hover:-translate-y-0.5 hover:border-foreground/25">
          <div className="flex items-center gap-3"><StudentMark initials={initials(student.name)} /><div className="flex min-w-0 flex-col"><span className="font-semibold">{student.name}</span><span className="truncate text-sm text-muted-foreground">{student.course || 'Programme not listed'}{student.institutionName ? ` · ${student.institutionName}` : ''}</span></div></div>
          {student.biography && <p className="line-clamp-2 text-sm leading-relaxed text-muted-foreground">{student.biography}</p>}
          <ul className="mt-auto flex flex-wrap gap-1.5" aria-label="Skills">{(student.skills || []).slice(0, 4).map((skill) => <li key={skill} className="rounded-full bg-muted px-2.5 py-0.5 text-xs">{skill}</li>)}</ul>
          <p className="flex items-center gap-1.5 border-t border-dashed pt-3 text-xs text-muted-foreground"><MapPin className="size-3.5" aria-hidden />{location(student) || 'Location not listed'}<span className="ml-auto flex items-center gap-1"><CalendarDays className="size-3.5" aria-hidden />Open to public opportunities</span></p>
        </Link></li>)}</ul>
      )}</>}
    </div>
  );
}

export function StudentProfilePage() {
  const { id = '' } = useParams(); const [student, setStudent] = useState<Student | null>(null); const [error, setError] = useState('');
  useEffect(() => { let active = true; setStudent(null); setError(''); void callApi<{ profile: Student }>('getPublicStudentProfile', { id }).then((result) => { if (active) setStudent(result.profile); }).catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : 'This public profile is unavailable.'); }); return () => { active = false; }; }, [id]);
  if (error) return <Unavailable eyebrow="Student directory" title="Student profile unavailable" error={error} backTo="/students" backLabel="Student directory" />;
  if (!student) return <Loading label="Loading public student profile…" />;
  const links = [['LinkedIn', student.linkedinUrl], ['Portfolio', student.portfolioUrl], ['GitHub', student.githubUrl]].filter((item): item is [string, string] => Boolean(item[1]));
  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-8 px-4 py-8 md:px-6 md:py-12">
      <Link to="/students" className="flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" aria-hidden />Student directory</Link>
      <header className="flex flex-col gap-6 rounded-2xl border bg-card p-6 md:flex-row md:items-start md:p-8"><StudentMark initials={initials(student.name)} className="size-20 text-2xl" />
        <div className="flex flex-1 flex-col gap-3"><Eyebrow>Public student profile</Eyebrow><h1 className="text-3xl font-semibold md:text-4xl">{student.name}</h1>{student.biography && <p className="text-lg leading-relaxed text-pretty">{student.biography}</p>}
          <ul className="flex flex-wrap gap-x-5 gap-y-1.5 text-sm text-muted-foreground">{(student.town || student.region) && <li className="flex items-center gap-1.5"><MapPin className="size-3.5" aria-hidden />{location(student)}</li>}{student.course && <li>{student.course}</li>}{student.institutionName && <li>{student.institutionName}</li>}</ul>
        </div>
        <div className="flex flex-col gap-2 md:w-52"><Link to="/organization/requests/new" className="inline-flex h-10 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90">Invite to apply</Link>{links.map(([label, href]) => <a key={label} href={href} target="_blank" rel="noreferrer" className="inline-flex h-10 items-center justify-center gap-2 rounded-md border px-4 text-sm font-medium hover:bg-muted">{label}<ArrowUpRight className="size-4" aria-hidden /></a>)}</div>
      </header>
      <div className="grid gap-8 md:grid-cols-[1fr_18rem]">
        <div className="flex flex-col gap-8">
          {student.education && <ProfileBlock title="Education"><p className="text-sm leading-relaxed text-muted-foreground whitespace-pre-line">{student.education}</p></ProfileBlock>}
          {student.experience && <ProfileBlock title="Experience"><p className="text-sm leading-relaxed text-muted-foreground whitespace-pre-line">{student.experience}</p></ProfileBlock>}
          {student.skillsAndInterests && <ProfileBlock title="About and interests"><p className="text-sm leading-relaxed text-muted-foreground whitespace-pre-line">{student.skillsAndInterests}</p></ProfileBlock>}
        </div>
        <aside className="flex flex-col gap-8"><ProfileBlock title="Studying"><div className="flex items-start gap-3 rounded-xl border bg-card p-4"><InstitutionMark initials={initials(student.institutionName || 'Institution')} className="size-9 text-xs" /><span className="flex flex-col gap-0.5"><span className="text-sm font-medium">{student.institutionName || 'Institution not listed'}</span><span className="text-sm text-muted-foreground">{student.course || 'Programme not listed'}</span></span></div></ProfileBlock>
          <ProfileBlock title="Skills"><div className="flex flex-wrap gap-2">{(student.skills || []).map((skill) => <Badge key={skill} variant="secondary">{skill}</Badge>)}</div></ProfileBlock>
          {student.interests && <ProfileBlock title="Interests"><p className="text-sm leading-relaxed text-muted-foreground">{student.interests}</p></ProfileBlock>}
          <ProfileBlock title="Open to"><p className="text-sm leading-relaxed text-muted-foreground">Internships and industrial training</p></ProfileBlock>
        </aside>
      </div>
      <p className="text-xs leading-relaxed text-muted-foreground">Only details the student has chosen to make public appear here. CVs and contact details are not displayed; a CV is shared only when the student applies.</p>
    </div>
  );
}

function ProfileBlock({ title, children }: { title: string; children: React.ReactNode }) { return <section className="flex flex-col gap-3"><h2 className="text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground">{title}</h2>{children}</section>; }
function Loading({ label }: { label: string }) { return <p className="mx-auto max-w-7xl px-4 py-12 text-sm text-muted-foreground md:px-6" role="status">{label}</p>; }
function Unavailable({ eyebrow, title, error, backTo, backLabel }: { eyebrow: string; title: string; error: string; backTo: string; backLabel: string }) { return <div className="mx-auto max-w-7xl px-4 py-12 md:px-6"><div className="rounded-xl border bg-card p-6"><Eyebrow>{eyebrow}</Eyebrow><h1 className="mt-2 text-3xl font-semibold">{title}</h1><p className="mt-3 text-muted-foreground">{error}</p><Link to={backTo} className="mt-5 inline-flex h-9 items-center rounded-md border px-3 text-sm font-medium hover:bg-muted">Back to {backLabel}</Link></div></div>; }
