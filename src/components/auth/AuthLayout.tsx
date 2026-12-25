import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import { Logo } from '../shared/marks';
import { ThemeToggle } from '../ThemeToggle';

const steps = [
  ['Students', 'Build one profile and CV, apply to verified placements and track every application in one place.'],
  ['Host organisations', 'Submit placement requests. Operations checks each one before it is published to students.'],
  ['Institutions', 'Approve offers, follow logbooks and plan supervision visits for your students.'],
];

export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-svh lg:grid-cols-[minmax(0,1fr)_minmax(0,28rem)] xl:grid-cols-[minmax(0,1fr)_minmax(0,32rem)]">
      <div className="flex flex-col">
        <header className="flex items-center justify-between gap-4 px-4 py-5 md:px-10">
          <Link to="/" aria-label="InternshipNode home">
            <Logo />
          </Link>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <Link to="/help" className="text-sm text-muted-foreground hover:text-foreground">
              Need help?
            </Link>
          </div>
        </header>
        <main id="main" className="flex flex-1 items-start justify-center px-4 pb-16 pt-6 md:items-center md:px-10">
          <div className="w-full max-w-md">{children}</div>
        </main>
      </div>
      <aside className="hidden flex-col justify-between gap-10 bg-sidebar p-10 text-sidebar-foreground lg:flex">
        <p className="text-xs uppercase tracking-[0.16em] text-sidebar-foreground/60">How InternshipNode works</p>
        <ol className="flex flex-col gap-8">
          {steps.map(([title, detail]) => (
            <li key={title} className="flex flex-col gap-1.5 border-l border-sidebar-border pl-5">
              <p className="font-medium">{title}</p>
              <p className="text-sm leading-relaxed text-sidebar-foreground/70">{detail}</p>
            </li>
          ))}
        </ol>
        <p className="flex items-start gap-2 text-sm leading-relaxed text-sidebar-foreground/70">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-highlight" aria-hidden />
          Your phone number, email and documents are never shown publicly. Hosts only see them when you apply or agree to share.
        </p>
      </aside>
    </div>
  );
}

export function AuthHeading({ eyebrow, title, description }: { eyebrow?: string; title: string; description?: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      {eyebrow && <p className="text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground">{eyebrow}</p>}
      <h1 className="text-3xl font-semibold text-balance md:text-4xl">{title}</h1>
      {description && <p className="text-sm leading-relaxed text-muted-foreground text-pretty">{description}</p>}
    </div>
  );
}

export function AuthAlert({ tone = 'error', children }: { tone?: 'error' | 'info'; children: ReactNode }) {
  return (
    <p
      role={tone === 'error' ? 'alert' : 'status'}
      className={tone === 'error'
        ? 'rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive'
        : 'rounded-lg border bg-muted/60 p-3 text-sm text-muted-foreground'}
    >
      {children}
    </p>
  );
}
