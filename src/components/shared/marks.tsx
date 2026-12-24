import { Link } from '@/components/shared/nav'
import { BadgeCheck, ShieldCheck } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'

export function Logo({ className, inverted }: { className?: string; inverted?: boolean }) {
  return (
    <Link href="/" className={cn('group flex items-center gap-2', className)} aria-label="InternshipNode home">
      <span
        aria-hidden
        className={cn(
          'relative flex size-7 items-center justify-center rounded-md',
          inverted ? 'bg-primary-foreground' : 'bg-primary',
        )}
      >
        <span className="size-2.5 rounded-full bg-highlight transition-transform group-hover:scale-125" />
        <span className={cn('absolute right-1 top-1 size-1 rounded-full', inverted ? 'bg-primary' : 'bg-primary-foreground')} />
        <span className={cn('absolute bottom-1 left-1 size-1 rounded-full', inverted ? 'bg-primary' : 'bg-primary-foreground')} />
      </span>
      <span className={cn('font-display text-lg font-semibold tracking-tight', inverted && 'text-primary-foreground')}>
        Internship<span className={inverted ? 'text-highlight' : 'text-muted-foreground'}>Node</span>
      </span>
    </Link>
  )
}

export function OrgMark({ initials, className }: { initials: string; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        'flex size-11 shrink-0 items-center justify-center rounded-md border bg-card font-display text-sm font-semibold text-foreground',
        className,
      )}
    >
      {initials}
    </span>
  )
}

export function InstitutionMark({ initials, className }: { initials: string; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        'flex size-11 shrink-0 items-center justify-center rounded-t-full rounded-b-md bg-primary pt-1 font-display text-sm font-semibold text-primary-foreground',
        className,
      )}
    >
      {initials}
    </span>
  )
}

export function StudentMark({ initials, className }: { initials: string; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        'flex size-11 shrink-0 items-center justify-center rounded-full bg-highlight font-display text-sm font-semibold text-highlight-foreground',
        className,
      )}
    >
      {initials}
    </span>
  )
}

export function VerifiedBadge({ kind, className }: { kind: 'organisation' | 'institution'; className?: string }) {
  const isOrg = kind === 'organisation'
  const Icon = isOrg ? BadgeCheck : ShieldCheck
  const label = isOrg ? 'Verified organisation' : 'Verified institution'
  const detail = isOrg
    ? 'Registration documents and a named supervisor were checked by the InternshipNode team.'
    : 'Accreditation and the placement office contact were confirmed by the InternshipNode team.'
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span
            tabIndex={0}
            className={cn(
              'inline-flex shrink-0 items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring',
              isOrg ? 'text-verify-org' : 'text-verify-inst',
              className,
            )}
          />
        }
      >
        <Icon className="size-4" aria-hidden />
        <span className="sr-only">{label}</span>
      </TooltipTrigger>
      <TooltipContent className="max-w-64">
        <p className="font-medium">{label}</p>
        <p className="opacity-80">{detail}</p>
      </TooltipContent>
    </Tooltip>
  )
}

export function Eyebrow({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <p className={cn('text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground', className)}>{children}</p>
  )
}
