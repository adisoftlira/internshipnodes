import type { ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import hostMentorshipPhoto from '../../assets/home/host-mentorship-960.webp';
import studentCollaborationPhoto from '../../assets/home/students-collaboration-960.webp';
import { Logo } from '../shared/marks';
import { ThemeToggle } from '../ThemeToggle';

const steps = [
  ['Students', 'Build one profile and CV, apply to verified placements and track every application in one place.'],
  ['Host organisations', 'Submit placement requests. Operations checks each one before it is published to students.'],
  ['Institutions', 'Approve offers, follow logbooks and plan supervision visits for your students.'],
];

export function AuthLayout({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const isSignup = pathname === '/signup';
  const photo = isSignup ? studentCollaborationPhoto : hostMentorshipPhoto;

  return (
    <div className="reference-auth-page reference-auth">
      <main className="flex min-w-0 flex-col bg-background">
        <header className="flex items-center justify-between gap-4 px-5 py-5 md:px-10">
          <Link to="/" aria-label="InternshipNode home">
            <Logo />
          </Link>
          <div className="flex items-center gap-3">
            <ThemeToggle />
            <Link to="/help" className="text-sm text-muted-foreground hover:text-foreground">
              Need help?
            </Link>
          </div>
        </header>
        <section className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center px-5 pb-12 pt-5 md:px-10">
          {children}
        </section>
      </main>
      <aside className="auth-visual">
        <img className="auth-visual__image" src={photo} alt="" aria-hidden="true" />
        <div className="auth-visual__scrim" aria-hidden="true" />
        <div className="auth-visual__content">
          <div>
            <h2 className="text-sm font-semibold uppercase tracking-[0.12em] text-sidebar-foreground/80">How InternshipNode works</h2>
            <ol className="mt-8 flex list-none flex-col gap-6 p-0">
              {steps.map(([title, detail]) => (
                <li key={title} className="flex flex-col gap-1.5">
                  <strong className="font-medium">{title}</strong>
                  <span className="text-sm leading-relaxed text-sidebar-foreground/75">{detail}</span>
                </li>
              ))}
            </ol>
          </div>
          <p className="auth-footnote flex items-start gap-2 text-sm leading-relaxed">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-highlight" aria-hidden />
            Your phone number, email and documents are never shown publicly. Hosts only see them when you apply or agree to share.
          </p>
        </div>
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
