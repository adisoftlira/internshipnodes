import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Clock, MapPin } from 'lucide-react';
import { OrgMark, VerifiedBadge } from '@/components/shared/marks';
import { SaveButton } from '@/components/placements/save-button';
import { cn } from '@/lib/utils';

export type PlacementListing = {
  id: string; title?: string; host: string; organizationId?: string; organizationVerified?: boolean; institutionVerified?: boolean; role: string; town: string;
  region: string; district?: string; discipline?: string; institution?: string; slots: number; support: string; stipend?: string; durationWeeks?: number | null;
  applicationDeadline?: string | null; expectedStartDate?: string | null; expectedEndDate?: string | null; publishedAt?: string | null; featured?: boolean;
  description?: string; requirements?: string; applicationInstructions?: string; supervisorName?: string; coordinatorVisitWeek?: string; coordinatorVisitPurpose?: string;
};

export const listingOrg = (item: PlacementListing) => item.institution || item.host || 'Host organisation';
export const listingInitials = (item: PlacementListing) => listingOrg(item).split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('') || 'IN';

export function listingWeeks(item: PlacementListing): number | null {
  if (item.durationWeeks && item.durationWeeks > 0) return item.durationWeeks;
  if (!item.expectedStartDate || !item.expectedEndDate) return null;
  const days = Math.round((new Date(item.expectedEndDate).getTime() - new Date(item.expectedStartDate).getTime()) / 86400000);
  return Number.isFinite(days) && days > 0 ? Math.max(1, Math.round(days / 7)) : null;
}

/** Prototype ticket. `panelAction` keeps the real apply/report controls inside the ticket stub. */
export function PlacementTicket({ placement, className, panelAction }: { placement: PlacementListing; className?: string; panelAction?: ReactNode }) {
  const title = placement.title || placement.role;
  const summary = placement.description || `${placement.discipline || placement.role} placement with ${listingOrg(placement)} in ${placement.district || placement.town}.`;
  const weeks = listingWeeks(placement);
  const daysLeft = placement.applicationDeadline ? Math.ceil((new Date(placement.applicationDeadline).getTime() - Date.now()) / 86400000) : null;
  const closingSoon = daysLeft !== null && daysLeft >= 0 && daysLeft <= 14;

  return (
    <article className={cn('group relative flex flex-col overflow-hidden rounded-xl border bg-card transition-all hover:-translate-y-0.5 hover:border-foreground/25 hover:shadow-[0_8px_24px_-12px_oklch(0.24_0.02_260/0.25)] sm:flex-row', className)}>
      <div className="flex flex-1 flex-col gap-4 p-5">
        <div className="flex items-start gap-3">
          <OrgMark initials={listingInitials(placement)} className="size-10" />
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="flex items-center gap-1.5">
              <span className="truncate text-sm text-muted-foreground">{listingOrg(placement)}</span>
              {placement.organizationVerified === true && <VerifiedBadge kind="organisation" />}
            </div>
            <h3 className="text-lg font-semibold leading-snug">
              <Link to={`/internships/${placement.id}`} className="outline-none after:absolute after:inset-0 focus-visible:underline">{title}</Link>
            </h3>
          </div>
          {placement.featured && <span className="rounded-full border px-2 py-0.5 text-xs text-muted-foreground">Featured</span>}
          <SaveButton id={placement.id} title={title} className="relative z-10 -mr-2 -mt-1" />
        </div>
        <p className="line-clamp-2 text-sm leading-relaxed text-muted-foreground">{summary}</p>
        <ul className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground" aria-label="Placement details">
          <li className="flex items-center gap-1.5"><MapPin className="size-3.5" aria-hidden />{placement.district || placement.town}</li>
          {placement.region && <li>{placement.region}</li>}
          {placement.discipline && <li>{placement.discipline}</li>}
          {weeks && <li>{weeks} weeks</li>}
        </ul>
      </div>

      <div className="relative flex shrink-0 flex-row items-center justify-between gap-4 border-t border-dashed bg-muted/60 px-5 py-4 sm:w-52 sm:flex-col sm:items-start sm:justify-center sm:border-l sm:border-t-0">
        <span aria-hidden className="absolute -top-2 -left-2 size-4 rounded-full border bg-background sm:-top-2 sm:-left-2" />
        <span aria-hidden className="absolute -top-2 -right-2 size-4 rounded-full border bg-background sm:top-auto sm:-bottom-2 sm:-left-2 sm:right-auto" />
        <div className="flex flex-col">
          <span className="text-xs text-muted-foreground">{placement.applicationDeadline ? `Closes ${new Date(placement.applicationDeadline).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}` : 'Open until filled'}</span>
          <span className={cn('flex items-center gap-1.5 font-display text-base font-semibold', closingSoon && 'text-destructive')}>
            <Clock className="size-3.5" aria-hidden />
            {daysLeft === null ? 'Rolling' : daysLeft < 0 ? 'Closed' : `${daysLeft} days left`}
          </span>
        </div>
        <div className="flex flex-col text-right sm:text-left">
          <span className="text-xs text-muted-foreground">{placement.slots > 0 ? `${placement.slots} ${placement.slots === 1 ? 'place' : 'places'}` : 'Fully booked'}</span>
          <span className="text-sm font-medium leading-snug">{(placement.stipend || placement.support || 'Support details').split(' · ')[0]}</span>
        </div>
        {panelAction && <div className="relative z-10 flex flex-col gap-2 sm:w-full">{panelAction}</div>}
      </div>
    </article>
  );
}
