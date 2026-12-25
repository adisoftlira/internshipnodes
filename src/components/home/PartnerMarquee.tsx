import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, BadgeCheck, Building2, Landmark, Pause, Play, ShieldCheck } from 'lucide-react';
import { Link } from '../shared/nav';
import { Button, buttonVariants } from '../ui/button';
import { callApi } from '../../lib/api';
import { cn } from '../../lib/utils';

type DirectoryRecord = {
  id: string;
  name: string;
  verified?: boolean;
  type?: string;
  industry?: string;
  town?: string;
  region?: string;
  logoUrl?: string | null;
  placementCount?: number;
};

type Partner = {
  key: string;
  kind: 'organisation' | 'institution';
  record: DirectoryRecord;
};

const MAX_PARTNERS = 48;

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('') || 'IN';
}

function eligible(record: DirectoryRecord) {
  return Boolean(record?.id && record.name?.trim()) && record.verified === true;
}

function interleave(organisations: DirectoryRecord[], institutions: DirectoryRecord[]): Partner[] {
  const orgs = organisations.filter(eligible).map((record) => ({ key: `organisation:${record.id}`, kind: 'organisation' as const, record }));
  const insts = institutions.filter(eligible).map((record) => ({ key: `institution:${record.id}`, kind: 'institution' as const, record }));
  const seenNames = new Set<string>();
  const combined: Partner[] = [];
  const max = Math.max(orgs.length, insts.length);
  for (let index = 0; index < max; index += 1) {
    for (const item of [orgs[index], insts[index]]) {
      if (!item) continue;
      const nameKey = `${item.kind}:${item.record.name.trim().toLocaleLowerCase()}`;
      if (seenNames.has(nameKey)) continue;
      seenNames.add(nameKey);
      combined.push(item);
    }
  }
  return combined.sort((left, right) => (right.record.placementCount ?? 0) - (left.record.placementCount ?? 0) || left.record.name.localeCompare(right.record.name)).slice(0, MAX_PARTNERS);
}

function PartnerLogo({ partner }: { partner: Partner }) {
  const [failed, setFailed] = useState(false);
  const isOrganisation = partner.kind === 'organisation';
  if (partner.record.logoUrl && !failed) {
    return <img src={partner.record.logoUrl} alt="" width={40} height={40} loading="lazy" decoding="async" className="size-10 shrink-0 rounded-md border bg-background object-contain p-1" onError={() => setFailed(true)} />;
  }
  return (
    <span aria-hidden className={cn('flex size-10 shrink-0 items-center justify-center rounded-md border bg-background font-display text-xs font-semibold', isOrganisation ? 'text-verify-org' : 'rounded-t-full rounded-b-md bg-primary text-primary-foreground')}>
      {initials(partner.record.name)}
    </span>
  );
}

function PartnerCard({ partner }: { partner: Partner }) {
  const { record, kind } = partner;
  const isOrganisation = kind === 'organisation';
  const descriptor = [record.industry || record.type, record.town || record.region].filter(Boolean).join(' · ');
  return (
    <Link
      href={`/${isOrganisation ? 'organizations' : 'institutions'}/${record.id}`}
      className="group flex min-w-[16rem] max-w-[20rem] items-center gap-3 rounded-xl border bg-card px-4 py-3 shadow-sm transition-all hover:-translate-y-0.5 hover:border-foreground/25 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <PartnerLogo partner={partner} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex items-center gap-1.5 truncate text-sm font-semibold">
          {record.name}
          {isOrganisation ? <BadgeCheck className="size-3.5 shrink-0 text-verify-org" aria-label="Verified organisation" /> : <ShieldCheck className="size-3.5 shrink-0 text-verify-inst" aria-label="Verified institution" />}
        </span>
        <span className="truncate text-xs text-muted-foreground">{descriptor || (isOrganisation ? 'Verified host organisation' : 'Verified educational institution')}</span>
      </span>
      <span className={cn('hidden shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium sm:inline', isOrganisation ? 'bg-verify-org/10 text-verify-org' : 'bg-verify-inst/10 text-verify-inst')}>
        {isOrganisation ? 'Host' : 'Institution'}
      </span>
    </Link>
  );
}

function MarqueeGroup({ partners, hidden = false }: { partners: Partner[]; hidden?: boolean }) {
  return (
    <ul className="flex shrink-0 items-stretch gap-4 pr-4" aria-hidden={hidden || undefined} aria-label={hidden ? undefined : 'Verified partner organisations and institutions'} inert={hidden || undefined}>
      {partners.map((partner) => <li key={`${hidden ? 'clone-' : ''}${partner.key}`}><PartnerCard partner={partner} /></li>)}
    </ul>
  );
}

export function PartnerMarquee() {
  const [organisations, setOrganisations] = useState<DirectoryRecord[]>([]);
  const [institutions, setInstitutions] = useState<DirectoryRecord[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [partial, setPartial] = useState(false);
  const [retry, setRetry] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    let active = true;
    setState('loading');
    setPartial(false);
    void Promise.allSettled([
      callApi<{ records: DirectoryRecord[] }>('getPublicOrganizations'),
      callApi<{ records: DirectoryRecord[] }>('getPublicInstitutions'),
    ]).then(([orgResult, instResult]) => {
      if (!active) return;
      const orgRecords = orgResult.status === 'fulfilled' ? orgResult.value.records ?? [] : [];
      const instRecords = instResult.status === 'fulfilled' ? instResult.value.records ?? [] : [];
      setOrganisations(orgRecords);
      setInstitutions(instRecords);
      if (orgResult.status === 'rejected' && instResult.status === 'rejected') setState('error');
      else {
        setPartial(orgResult.status === 'rejected' || instResult.status === 'rejected');
        setState('ready');
      }
    });
    return () => { active = false; };
  }, [retry]);

  const partners = useMemo(() => interleave(organisations, institutions), [organisations, institutions]);
  const organisationCount = partners.filter((partner) => partner.kind === 'organisation').length;
  const institutionCount = partners.filter((partner) => partner.kind === 'institution').length;
  const pace = partners.length <= 12 ? 'partner-marquee--compact' : partners.length <= 24 ? 'partner-marquee--standard' : 'partner-marquee--dense';

  return (
    <section className="border-y bg-muted/30 py-12 md:py-16" aria-labelledby="partners-title">
      <div className="mx-auto flex max-w-7xl flex-col gap-7 px-4 md:px-6">
        <div className="flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
          <div className="flex max-w-2xl flex-col gap-3">
            <p className="text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground">Verified network</p>
            <h2 id="partners-title" className="text-3xl font-semibold md:text-4xl">Organisations and institutions behind the placements</h2>
            <p className="text-sm leading-relaxed text-muted-foreground text-pretty">
              Every partner below appears in the public directories with a current verification status. Blue marks are verified host organisations; green marks are verified educational institutions.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link href="/organizations" className={cn(buttonVariants({ variant: 'outline', size: 'lg' }), 'w-fit')}><Building2 data-icon="inline-start" aria-hidden />Organisations</Link>
            <Link href="/institutions" className={cn(buttonVariants({ variant: 'outline', size: 'lg' }), 'w-fit')}><Landmark data-icon="inline-start" aria-hidden />Institutions</Link>
          </div>
        </div>

        {state === 'loading' && (
          <div className="flex gap-4 overflow-hidden" role="status" aria-label="Loading verified partners">
            {[0, 1, 2, 3].map((item) => <div key={item} className="h-[4.5rem] min-w-[16rem] animate-pulse rounded-xl border bg-card" />)}
          </div>
        )}

        {state === 'error' && (
          <div className="flex flex-col items-start gap-3 rounded-xl border border-dashed bg-card p-5 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm leading-relaxed text-muted-foreground">Verified partner records could not be loaded right now. The directories remain available.</p>
            <Button type="button" variant="outline" onClick={() => setRetry((value) => value + 1)}>Try again</Button>
          </div>
        )}

        {state === 'ready' && partners.length === 0 && (
          <div className="rounded-xl border border-dashed bg-card p-6">
            <p className="font-medium">Verified partners will appear here as they join.</p>
            <p className="mt-1 text-sm leading-relaxed text-muted-foreground">Browse the organisation and institution directories for the current public records.</p>
          </div>
        )}

        {state === 'ready' && partners.length > 0 && (
          <div className="relative">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-muted-foreground">
                {organisationCount} verified organisation{organisationCount === 1 ? '' : 's'} · {institutionCount} verified institution{institutionCount === 1 ? '' : 's'}
                {partners.length < organisations.length + institutions.length ? ` · showing ${partners.length} in the marquee` : ''}
                {partial ? ' · one directory is temporarily unavailable' : ''}
              </p>
              <button
                type="button"
                className="inline-flex items-center gap-1.5 rounded-full border bg-card px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                aria-pressed={paused}
                onClick={() => setPaused((value) => !value)}
              >
                {paused ? <Play className="size-3" aria-hidden /> : <Pause className="size-3" aria-hidden />}
                {paused ? 'Play partner marquee' : 'Pause partner marquee'}
              </button>
            </div>
            <div className={cn('partner-marquee', pace)} data-paused={paused ? 'true' : 'false'}>
              <div className="partner-marquee__track">
                <MarqueeGroup partners={partners} />
                <MarqueeGroup partners={partners} hidden />
              </div>
            </div>
            <div className="mt-3 flex justify-end">
              <Link href="/organizations" className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground">Explore the full network<ArrowRight className="size-3" aria-hidden /></Link>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
