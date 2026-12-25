import { Link } from '@/components/shared/nav'
import { FlaskConical, Lock, SearchX, TriangleAlert, type LucideIcon } from 'lucide-react'
import { buttonVariants } from '@/components/ui/button'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { cn } from '@/lib/utils'

export function SampleDataNote({ className, children }: { className?: string; children?: React.ReactNode }) {
  return (
    <p className={cn('inline-flex w-fit items-center gap-1.5 rounded-full border border-dashed px-2.5 py-1 text-xs text-muted-foreground', className)}>
      <FlaskConical className="size-3.5" aria-hidden />
      {children ?? 'Sample data — records shown are fictional'}
    </p>
  )
}

export function EmptyState({
  icon: Icon = SearchX,
  title,
  description,
  action,
  className,
}: {
  icon?: LucideIcon
  title: string
  description: string
  action?: React.ReactNode
  className?: string
}) {
  return (
    <Empty className={cn('border bg-card py-12', className)}>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <Icon aria-hidden />
        </EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{description}</EmptyDescription>
      </EmptyHeader>
      {action && <EmptyContent>{action}</EmptyContent>}
    </Empty>
  )
}

export function StatePage({
  icon: Icon,
  code,
  title,
  description,
  primary,
  secondary,
  tone = 'neutral',
}: {
  icon: LucideIcon
  code?: string
  title: string
  description: string
  primary: { href: string; label: string }
  secondary?: { href: string; label: string }
  tone?: 'neutral' | 'danger'
}) {
  return (
    <div className="mx-auto flex min-h-[60svh] max-w-lg flex-col items-center justify-center gap-6 px-4 py-16 text-center">
      <span
        className={cn(
          'flex size-14 items-center justify-center rounded-2xl border',
          tone === 'danger' ? 'border-destructive/30 bg-destructive/10 text-destructive' : 'bg-card',
        )}
      >
        <Icon className="size-6" aria-hidden />
      </span>
      <div className="flex flex-col gap-2">
        {code && <p className="font-mono text-xs uppercase tracking-[0.16em] text-muted-foreground">{code}</p>}
        <h1 className="text-3xl font-semibold text-balance md:text-4xl">{title}</h1>
        <p className="leading-relaxed text-muted-foreground text-pretty">{description}</p>
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        <Link href={primary.href} className={buttonVariants({ size: 'lg' })}>
          {primary.label}
        </Link>
        {secondary && (
          <Link href={secondary.href} className={buttonVariants({ size: 'lg', variant: 'outline' })}>
            {secondary.label}
          </Link>
        )}
      </div>
    </div>
  )
}

export function AccessDenied({ title = 'You don’t have access to this area', description, backHref = '/', backLabel = 'Go back' }: { title?: string; description: string; backHref?: string; backLabel?: string }) {
  return <StatePage icon={Lock} code="Access restricted" title={title} description={description} primary={{ href: backHref, label: backLabel }} secondary={{ href: '/help', label: 'Contact support' }} />
}

export function InlineError({ title, description, action }: { title: string; description: string; action?: React.ReactNode }) {
  return (
    <div role="alert" className="flex flex-col gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-5 sm:flex-row sm:items-center">
      <TriangleAlert className="size-5 shrink-0 text-destructive" aria-hidden />
      <div className="flex flex-1 flex-col gap-0.5">
        <p className="font-medium">{title}</p>
        <p className="text-sm leading-relaxed text-muted-foreground">{description}</p>
      </div>
      {action}
    </div>
  )
}
