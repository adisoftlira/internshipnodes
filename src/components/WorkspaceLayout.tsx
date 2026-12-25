import { Fragment, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Bell, Menu, Search } from 'lucide-react';
import { useAuth } from '../lib/AuthContext';
import { Logo } from './shared/marks';
import { buttonVariants } from './ui/button';
import { Sheet, SheetClose, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from './ui/sheet';
import { cn } from '../lib/utils';
import { ThemeToggle } from './ThemeToggle';
import { InstallAppButton } from './pwa/InstallAppButton';

type WorkspaceRole = 'student' | 'host' | 'institution';
type WorkspaceLink = { href: string; label: string };
type WorkspaceGroup = { label?: string; links: WorkspaceLink[] };

const groups: Record<WorkspaceRole, WorkspaceGroup[]> = {
  student: [
    { links: [
      { href: '/dashboard', label: 'Overview' },
      { href: '/applications', label: 'Applications' },
      { href: '/saved-placements', label: 'Saved placements' },
      { href: '/internships', label: 'Find placements' },
    ] },
    { label: 'Your profile', links: [
      { href: '/profile', label: 'Profile' },
      { href: '/cv', label: 'CV Builder' },
      { href: '/documents', label: 'Documents' },
      { href: '/report', label: 'Report planner' },
      { href: '/logbook', label: 'Digital logbook' },
      { href: '/skills', label: 'Skills & assessments' },
    ] },
    { label: 'Support & account', links: [
      { href: '/academic-services', label: 'Academic Services' },
      { href: '/notifications', label: 'Notifications' },
      { href: '/account/settings', label: 'Account settings' },
    ] },
  ],
  host: [
    { links: [
      { href: '/organization', label: 'Overview' },
      { href: '/organization#host-placement-request-form', label: 'Placement requests' },
      { href: '/organization/requests/new', label: 'New request' },
      { href: '/logbook', label: 'Assigned interns & logbooks' },
      { href: '/skills', label: 'Skills & endorsements' },
    ] },
    { label: 'Organisation', links: [
      { href: '/profile', label: 'Organisation profile' },
      { href: '/organizations', label: 'Public directory' },
      { href: '/notifications', label: 'Notifications' },
      { href: '/account/settings', label: 'Account settings' },
    ] },
  ],
  institution: [
    { links: [
      { href: '/institution', label: 'Overview' },
      { href: '/coordinator', label: 'Placement coordination' },
      { href: '/assessments', label: 'Visits & assessments' },
      { href: '/supervision', label: 'Supervision' },
    ] },
    { label: 'Institution', links: [
      { href: '/institution-admin', label: 'Configuration & analytics' },
      { href: '/profile', label: 'Institution profile' },
      { href: '/institutions', label: 'Public directory' },
      { href: '/notifications', label: 'Notifications' },
      { href: '/account/settings', label: 'Account settings' },
    ] },
  ],
};

function roleForPath(pathname: string, profileRole?: string | null): WorkspaceRole | null {
  if (pathname.startsWith('/admin') || profileRole === 'platformAdmin') return null;
  if (profileRole === 'student' || profileRole === 'hostSupervisor' || profileRole === 'universityCoordinator' || profileRole === 'institutionAdmin') {
    if (pathname.startsWith('/dashboard') || pathname.startsWith('/applications') || pathname.startsWith('/saved-placements') || pathname.startsWith('/cv') || pathname.startsWith('/documents') || pathname.startsWith('/academic-services') || pathname === '/report') return profileRole === 'student' ? 'student' : null;
    if (pathname === '/organization' || pathname.startsWith('/organization/')) return profileRole === 'hostSupervisor' ? 'host' : null;
    if (pathname === '/logbook' || pathname === '/skills') return profileRole === 'hostSupervisor' ? 'host' : profileRole === 'student' ? 'student' : null;
    if (pathname === '/institution' || pathname.startsWith('/institution/') || pathname === '/coordinator' || pathname.startsWith('/coordinator/') || pathname === '/institution-admin' || pathname === '/assessments' || pathname === '/supervision') return profileRole === 'institutionAdmin' || profileRole === 'universityCoordinator' ? 'institution' : null;
    if (pathname === '/profile' || pathname.startsWith('/profile/') || pathname === '/notifications' || pathname === '/account/settings') return profileRole === 'student' ? 'student' : profileRole === 'hostSupervisor' ? 'host' : 'institution';
    return null;
  }
  if (pathname.startsWith('/dashboard') || pathname.startsWith('/applications') || pathname.startsWith('/saved-placements') || pathname.startsWith('/cv') || pathname.startsWith('/documents') || pathname.startsWith('/academic-services') || pathname === '/report') return 'student';
  if (pathname === '/organization' || pathname.startsWith('/organization/')) return 'host';
  if (pathname === '/institution' || pathname.startsWith('/institution/') || pathname === '/coordinator' || pathname.startsWith('/coordinator/') || pathname === '/institution-admin' || pathname === '/assessments' || pathname === '/supervision') return 'institution';
  return null;
}

function isCurrent(pathname: string, hash: string, href: string, role: WorkspaceRole) {
  const path = href.split('#')[0];
  if (href.includes('#')) return pathname === path && hash === `#${href.split('#')[1]}`;
  if (path === '/dashboard' || path === '/organization' || path === '/institution') return pathname === path && !hash;
  if (path === '/profile') return pathname === '/profile' || pathname === '/profile/edit';
  if (path === '/cv') return pathname === '/cv' || pathname.startsWith('/cv/');
  if (path === '/documents') return pathname === '/documents';
  if (path === '/logbook') return pathname === '/logbook' && (role === 'student' || role === 'host');
  if (path === '/skills') return pathname === '/skills' && (role === 'student' || role === 'host');
  return pathname === path || pathname.startsWith(`${path}/`);
}


export function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  const { pathname, hash, key: locationKey } = useLocation();
  const { profile, user, signOut } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const [signOutError, setSignOutError] = useState('');
  const role = profile && profile.status !== 'active' ? null : roleForPath(pathname, profile?.role);
  if (!role) return <main id="main" className="mx-auto w-full max-w-7xl px-4 py-10 md:px-6">{children}</main>;
  const roleLabel = role === 'student' ? 'Student workspace' : role === 'host' ? 'Host workspace' : 'Institution workspace';
  const displayName = profile?.displayName || user?.email || '';
  const initials = displayName.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('') || 'IN';

  async function handleSignOut() {
    try { setSignOutError(''); await signOut(); } catch { setSignOutError('Sign out failed. Please try again.'); }
  }

  const nav = (closeOnNavigate: boolean) => (
    <nav aria-label={roleLabel} className="flex flex-col gap-5">
      {groups[role].map((group, index) => (
        <div className="flex flex-col gap-0.5" key={group.label ?? `primary-${index}`}>
          {group.label && <p className="px-3 pb-1 text-[11px] font-medium uppercase tracking-[0.14em] text-sidebar-foreground/45">{group.label}</p>}
          {group.links.map((link) => {
            const active = isCurrent(pathname, hash, link.href, role);
            const item = <Link to={link.href} aria-current={active ? 'page' : undefined} className={cn('flex items-center gap-3 rounded-md px-3 py-2 text-sm text-sidebar-foreground/70 transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground', active && 'bg-sidebar-accent font-medium text-sidebar-foreground')}>
              <span className="size-1.5 shrink-0 rounded-full bg-current opacity-60" aria-hidden />
              {link.label}
            </Link>;
            return closeOnNavigate
              ? <SheetClose key={`${link.href}-${link.label}`} render={item} />
              : <Fragment key={`${link.href}-${link.label}`}>{item}</Fragment>;
          })}
        </div>
      ))}
    </nav>
  );

  const footer = (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1 px-3 text-xs">
        <Link to="/" className="text-sidebar-foreground/60 hover:text-sidebar-foreground">Back to public site</Link>
        <button type="button" onClick={() => void handleSignOut()} className="text-left text-sidebar-foreground/60 hover:text-sidebar-foreground">Sign out</button>
      </div>
      <div className="flex items-center gap-3 rounded-lg border border-sidebar-border p-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-highlight text-xs font-semibold text-highlight-foreground">{initials}</span>
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-sm font-medium text-sidebar-foreground">{displayName}</span>
          <span className="text-xs text-sidebar-foreground/60">{roleLabel}</span>
        </span>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-svh bg-background">
      <aside className="sticky top-0 hidden h-svh w-64 shrink-0 flex-col gap-8 overflow-y-auto border-r border-sidebar-border bg-sidebar p-4 lg:flex">
        <Logo className="px-2 pt-1" inverted />
        {nav(false)}
        <div className="mt-auto">{footer}</div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-2 border-b bg-background/95 px-4 backdrop-blur md:px-8">
          <div className="lg:hidden"><Logo /></div>
          <p className="hidden text-sm text-muted-foreground lg:block">Workspace / {roleLabel}</p>
          <div className="flex items-center gap-2">
            <InstallAppButton />
            <ThemeToggle />
            <Link to="/internships" className={cn(buttonVariants({ variant: 'outline', size: 'icon' }))}>
              <Search aria-hidden />
              <span className="sr-only">Search InternshipNode</span>
            </Link>
            <Link to="/notifications" className={cn(buttonVariants({ variant: 'outline', size: 'icon' }))} aria-label="Open notifications">
              <Bell aria-hidden />
            </Link>
            <Sheet open={menuOpen} onOpenChange={setMenuOpen} key={locationKey}>
              <SheetTrigger className={cn(buttonVariants({ variant: 'outline', size: 'icon' }), 'lg:hidden')}>
                <Menu aria-hidden />
                <span className="sr-only">Open workspace menu</span>
              </SheetTrigger>
              <SheetContent side="left" className="w-72 overflow-y-auto bg-sidebar text-sidebar-foreground">
                <SheetHeader>
                  <SheetTitle className="text-sidebar-foreground">{roleLabel}</SheetTitle>
                </SheetHeader>
                <div className="flex flex-1 flex-col gap-6 px-4 pb-6">
                  {nav(true)}
                  <div className="mt-auto">{footer}</div>
                </div>
              </SheetContent>
            </Sheet>
          </div>
        </header>
        {signOutError && <p className="px-4 pt-2 text-sm text-destructive md:px-8" role="alert">{signOutError}</p>}
        <main id="main" className="workspace-content flex-1">{children}</main>
      </div>
    </div>
  );
}

export function WorkspaceHeader({ eyebrow, title, description, children }: { eyebrow: string; title: string; description?: string; children?: React.ReactNode }) {
  return (
    <header className="workspace-page-header flex flex-col gap-4 border-b px-4 py-8 md:flex-row md:items-end md:justify-between md:px-8">
      <div className="flex flex-col gap-1.5">
        <p className="text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground">{eyebrow}</p>
        <h1 className="text-3xl font-semibold text-balance">{title}</h1>
        {description && <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground text-pretty">{description}</p>}
      </div>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </header>
  );
}
