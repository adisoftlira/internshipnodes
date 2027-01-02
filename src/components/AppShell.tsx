import { useEffect, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { Link } from './shared/nav';
import { ChevronDown, LogOut, Menu, Settings, UserRound } from 'lucide-react';
import { useAuth } from '../lib/AuthContext';
import { usePublishedSiteSettings } from '../lib/usePublishedSiteSettings';
import { isSupportedSocialPlatform, isValidSocialUrl, isSiteFeatureEnabled, socialPlatformLabels, whatsappChatUrl } from '../lib/siteSettings';
import { Logo } from './shared/marks';
import { buttonVariants } from './ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './ui/dropdown-menu';
import { Sheet, SheetClose, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from './ui/sheet';
import { Separator } from './ui/separator';
import { cn } from '../lib/utils';
import { WorkspaceLayout } from './WorkspaceLayout';
import { ThemeToggle } from './ThemeToggle';
import { InstallAppButton } from './pwa/InstallAppButton';
import { NotificationBell } from './NotificationBell';

function SocialMark({ platform }: { platform: string }) {
  const paths: Record<string, string> = {
    facebook: 'M18 3h3V0h-3c-3.31 0-6 2.69-6 6v3H9v4h3v11h4V13h4l1-4h-5V6c0-1.1.9-2 2-2Z',
    instagram: 'M7 2h10a5 5 0 0 1 5 5v10a5 5 0 0 1-5 5H7a5 5 0 0 1-5-5V7a5 5 0 0 1 5-5Zm0 2a3 3 0 0 0-3 3v10a3 3 0 0 0 3 3h10a3 3 0 0 0 3-3V7a3 3 0 0 0-3-3H7Zm5 3.5A4.5 4.5 0 1 1 7.5 12 4.5 4.5 0 0 1 12 7.5Zm0 2A2.5 2.5 0 1 0 14.5 12 2.5 2.5 0 0 0 12 9.5ZM17.5 6a1 1 0 1 1-1 1 1 1 0 0 1 1-1Z',
    linkedin: 'M4.98 3.5A2.5 2.5 0 1 1 0 3.5a2.5 2.5 0 0 1 4.98 0ZM.5 8h4V24h-4V8Zm6.5 0h3.83v2.19h.05A4.2 4.2 0 0 1 14.66 8c4 0 4.84 2.63 4.84 6.05V24h-4v-8.83c0-2.1-.04-4.8-2.93-4.8-2.93 0-3.38 2.29-3.38 4.65V24H7V8Z',
    x: 'M18.9 2h3.68l-8.04 9.18L24 22h-7.41l-5.8-7.58L4.15 22H.47l8.6-9.83L0 2h7.59l5.24 6.93L18.9 2Zm-1.29 17.83h2.04L6.48 4.06H4.29L17.61 19.83Z',
    youtube: 'M23.5 6.2a3 3 0 0 0-2.1-2.1C19.55 3.5 12 3.5 12 3.5s-7.55 0-9.4.6A3 3 0 0 0 .5 6.2 31 31 0 0 0 0 12a31 31 0 0 0 .5 5.8 3 3 0 0 0 2.1 2.1c1.85.6 9.4.6 9.4.6s7.55 0 9.4-.6a3 3 0 0 0 2.1-2.1A31 31 0 0 0 24 12a31 31 0 0 0-.5-5.8ZM9.6 15.6V8.4l6.3 3.6-6.3 3.6Z',
    tiktok: 'M15 2h3.1c.3 1.8 1.4 3.3 3 4.2v3.2a8.4 8.4 0 0 1-3-.9v6.8a6.7 6.7 0 1 1-5.8-6.6v3.4a3.3 3.3 0 1 0 2.5 3.2V2Z',
    whatsapp: 'M20.5 3.5A11.9 11.9 0 0 0 12 0 12 12 0 0 0 1.7 17.8L0 24l6.4-1.7A12 12 0 1 0 20.5 3.5ZM12 21.8a9.8 9.8 0 0 1-5-1.4l-.4-.2-3.8 1 1-3.7-.2-.4a9.8 9.8 0 1 1 8.4 4.7Zm5.4-7.3c-.3-.2-1.8-.9-2-.9-.3-.1-.5-.2-.7.2l-1 1.2c-.2.2-.4.3-.7.1-1.8-.9-3-1.6-4.1-3.6-.3-.5.3-.5.8-1.6.1-.2 0-.4 0-.6l-.9-2.1c-.2-.6-.5-.5-.7-.5h-.6c-.2 0-.6.1-.9.4-.3.3-1.1 1.1-1.1 2.7s1.1 3.1 1.3 3.3c.2.2 2.2 3.4 5.4 4.7 2 .9 2 .6 2.4.6.4 0 1.3-.5 1.5-1 .2-.5.2-.9.1-1-.1-.2-.3-.3-.6-.4Z',
    telegram: 'M21.6 2.4 2.8 9.7c-1.3.5-1.3 1.3-.2 1.6l4.8 1.5 1.8 5.5c.2.6.1.9.7.9.5 0 .7-.2 1-.4l2.3-2.2 4.8 3.5c.9.5 1.5.3 1.7-.8l3.1-14.8c.3-1.3-.5-1.9-1.2-1.5Zm-2.4 3.4-7.6 6.8-.3 3.7-1.5-4.7 9.4-5.8Z',
    github: 'M12 2a10 10 0 0 0-3.16 19.49c.5.09.68-.22.68-.48v-1.7c-2.78.6-3.37-1.18-3.37-1.18-.45-1.15-1.1-1.45-1.1-1.45-.9-.62.07-.61.07-.61 1 .07 1.53 1.03 1.53 1.03.9 1.53 2.36 1.09 2.94.83.09-.65.35-1.09.64-1.34-2.22-.25-4.56-1.11-4.56-4.94 0-1.09.39-1.98 1.03-2.68-.1-.25-.45-1.27.1-2.65 0 0 .84-.27 2.75 1.02A9.58 9.58 0 0 1 12 7.99c.85 0 1.71.11 2.51.34 1.91-1.29 2.75-1.02 2.75-1.02.55 1.38.2 2.4.1 2.65.64.7 1.03 1.59 1.03 2.68 0 3.84-2.34 4.69-4.57 4.94.36.31.68.92.68 1.85V21c0 .27.18.58.69.48A10 10 0 0 0 12 2Z',
    website: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm7.9 9h-3.1a15.7 15.7 0 0 0-1.2-5 8.1 8.1 0 0 1 4.3 5ZM12 4c.8 1.1 1.7 3.6 1.9 7h-3.8c.2-3.4 1.1-5.9 1.9-7ZM8.4 6a15.7 15.7 0 0 0-1.2 5H4.1a8.1 8.1 0 0 1 4.3-5ZM4.1 13h3.1a15.7 15.7 0 0 0 1.2 5 8.1 8.1 0 0 1-4.3-5Zm7.9 7c-.8-1.1-1.7-3.6-1.9-7h3.8c-.2 3.4-1.1 5.9-1.9 7Zm3.6-2a15.7 15.7 0 0 0 1.2-5h3.1a8.1 8.1 0 0 1-4.3 5Z',
  };
  const icon = platform === 'whatsappChannel' ? paths.whatsapp : platform === 'telegramChannel' || platform === 'telegramContact' ? paths.telegram : paths[platform] || paths.website;
  return <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" className="size-4"><path fill="currentColor" d={icon} /></svg>;
}

const primary = [
  { href: '/', label: 'Home' },
  { href: '/internships', label: 'Find Placements' },
  { href: '/cv', label: 'CV Builder' },
];

const careerSupport = [
  { href: '/career-support', label: 'Career Support Desk', detail: 'CV reviews and interview guidance' },
  { href: '/help', label: 'Help centre', detail: 'Account and placement questions' },
  { href: '/events', label: 'Events and workshops', detail: 'Explore upcoming events' },
  { href: '/contact', label: 'Contact the team', detail: 'Send us a message' },
];

const academicSupport = [
  { href: '/help', label: 'Academic Support Desk', detail: 'All academic support services' },
  { href: '/support/coursework', label: 'Coursework support', detail: 'Scope, feedback and delivery' },
  { href: '/support/research-proposal', label: 'Research proposal support', detail: 'Proposal planning and feedback' },
  { href: '/support/dissertation', label: 'Dissertation support', detail: 'Planning, structure and feedback' },
  { href: '/support/internship-report', label: 'Internship report support', detail: 'Report planning and feedback' },
];

const organizationLinks = [
  { href: '/organizations', label: 'Organisation directory', detail: 'Browse verified host organisations' },
  { href: '/signup?role=hostSupervisor', label: 'Register an organisation', detail: 'Create a host organisation account' },
  { href: '/organization/requests/new', label: 'Request a placement', detail: 'Submit a supervised opportunity' },
  { href: '/contact', label: 'Discuss a partnership', detail: 'Talk with the InternshipNode team' },
];

const institutionLinks = [
  { href: '/institutions', label: 'Institution directory', detail: 'Browse participating institutions' },
  { href: '/signup?role=universityCoordinator', label: 'Register an institution', detail: 'Create an institution account' },
  { href: '/contact', label: 'Discuss a partnership', detail: 'Coordinate placements with us' },
];

function workspaceLinks(role?: string | null, active?: boolean): { href: string; label: string }[] {
  if (!active || !role) return [{ href: '/dashboard', label: 'Account status' }];
  if (role === 'hostSupervisor') return [{ href: '/organization', label: 'Host organisation workspace' }, { href: '/logbook', label: 'Interns & logbooks' }];
  if (role === 'universityCoordinator' || role === 'institutionAdmin') return [{ href: '/institution', label: 'Institution workspace' }, { href: '/coordinator', label: 'Placement coordination' }, { href: '/institution-admin', label: 'Configuration & analytics' }];
  if (role === 'platformAdmin') return [{ href: '/admin', label: 'Administration' }];
  return [
    { href: '/dashboard', label: 'Student workspace' },
    { href: '/cv', label: 'CV Builder' },
    { href: '/applications', label: 'My applications' },
  ];
}

function isActivePath(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

function PublicDropdown({ label, links, active }: { label: string; links: { href: string; label: string; detail: string }[]; active?: boolean }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        openOnHover
        closeDelay={150}
        className={cn(
          'flex items-center gap-1 whitespace-nowrap rounded-md px-2.5 py-2 text-xs text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring',
          active && 'font-medium text-foreground',
        )}
      >
        {label}
        <ChevronDown className="size-3.5" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72">
        <DropdownMenuGroup>
          {links.map((item) => (
            <DropdownMenuItem key={`${item.href}-${item.label}`} render={<Link href={item.href} />} className="flex-col items-start gap-0.5 py-2">
              <span className="font-medium">{item.label}</span>
              <span className="text-xs text-muted-foreground">{item.detail}</span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function SiteHeader() {
  const location = useLocation();
  const { pathname, key: locationKey } = location;
  const { user, profile, signOut } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const [signOutPending, setSignOutPending] = useState(false);
  const [signOutError, setSignOutError] = useState('');
  const authNavigationState = { backgroundLocation: location, from: pathname, modalHistoryEntry: true };
  const workspaces = workspaceLinks(profile?.role, profile?.status === 'active');
  const mobileWorkspaces = workspaces.filter((item) => item.href !== '/cv');
  const displayName = profile?.displayName || user?.email || '';
  const initials = displayName.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('') || 'IN';

  useEffect(() => { setMenuOpen(false); }, [locationKey, pathname]);

  async function handleSignOut() {
    if (signOutPending) return;
    setSignOutError('');
    setSignOutPending(true);
    try { await signOut(); } catch { setSignOutError('Sign out failed. Please try again.'); }
    finally { setSignOutPending(false); }
  }

  return (
    <header className="sticky top-0 z-40 border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-6 px-4 md:px-6">
        <Logo />
        <div className="ml-auto flex items-center gap-2">
          <InstallAppButton />
          <ThemeToggle />
          <NotificationBell />

          {user ? (
            <DropdownMenu>
              <DropdownMenuTrigger openOnHover closeDelay={150} className={cn(buttonVariants({ variant: 'outline' }), 'h-9 gap-2 px-2')} aria-label="Account menu">
                <span className="flex size-6 items-center justify-center rounded-full bg-highlight text-[11px] font-semibold text-highlight-foreground">{initials}</span>
                <span className="hidden max-w-28 truncate sm:inline">{displayName.split(' ')[0] || 'Account'}</span>
                <ChevronDown data-icon="inline-end" aria-hidden />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuGroup>
                  <DropdownMenuLabel className="flex flex-col gap-0.5">
                    <span className="truncate">{displayName}</span>
                    <span className="text-xs font-normal text-muted-foreground">{profile?.role === 'hostSupervisor' ? 'Host supervisor' : profile?.role === 'universityCoordinator' ? 'University coordinator' : profile?.role === 'institutionAdmin' ? 'Institution administrator' : profile?.role === 'platformAdmin' ? 'Platform administrator' : 'Student'}</span>
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem render={<Link href="/profile" />}><UserRound aria-hidden /> Profile</DropdownMenuItem>
                  <DropdownMenuItem render={<Link href="/account/settings" />}><Settings aria-hidden /> Account settings</DropdownMenuItem>
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
                <DropdownMenuItem disabled={signOutPending} onClick={() => void handleSignOut()}><LogOut aria-hidden /> {signOutPending ? 'Signing out…' : 'Sign out'}</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <>
              <Link href="/login?modal=1" state={authNavigationState} className={cn(buttonVariants({ variant: 'ghost' }), 'h-9')}>Sign in</Link>
              <Link href="/signup?modal=1" state={authNavigationState} className={cn(buttonVariants({ size: 'lg' }), 'hidden h-9 sm:inline-flex')}>Join</Link>
            </>
          )}

          <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
            <SheetTrigger className={cn(buttonVariants({ variant: 'outline', size: 'icon-lg' }), 'xl:hidden')}>
              <Menu aria-hidden />
              <span className="sr-only">Open menu</span>
            </SheetTrigger>
            <SheetContent side="right" className="w-80 overflow-y-auto">
              <SheetHeader>
                <SheetTitle>Menu</SheetTitle>
              </SheetHeader>
              <nav aria-label="Mobile navigation" className="flex flex-col gap-1 px-4 pb-6">
                {primary.map((item) => (
                  <SheetClose key={item.href} render={<Link href={item.href} className={cn('rounded-md px-3 py-2.5 text-sm hover:bg-muted', isActivePath(pathname, item.href) && 'bg-muted font-medium')} />}>
                    {item.label}
                  </SheetClose>
                ))}
                <Separator className="my-2" />
                <p className="px-3 py-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Career support</p>
                {careerSupport.map((item) => (
                  <SheetClose key={`${item.href}-${item.label}`} render={<Link href={item.href} className="rounded-md px-3 py-2 text-sm hover:bg-muted" />}>{item.label}</SheetClose>
                ))}
                <p className="px-3 pt-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Academic support</p>
                {academicSupport.map((item) => (
                  <SheetClose key={`${item.href}-${item.label}`} render={<Link href={item.href} className="rounded-md px-3 py-2 text-sm hover:bg-muted" />}>{item.label}</SheetClose>
                ))}
                <p className="px-3 pt-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">For organisations</p>
                {organizationLinks.map((item) => (
                  <SheetClose key={`${item.href}-${item.label}`} render={<Link href={item.href} className="rounded-md px-3 py-2 text-sm hover:bg-muted" />}>{item.label}</SheetClose>
                ))}
                <p className="px-3 pt-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">For institutions</p>
                {institutionLinks.map((item) => (
                  <SheetClose key={`${item.href}-${item.label}`} render={<Link href={item.href} className="rounded-md px-3 py-2 text-sm hover:bg-muted" />}>{item.label}</SheetClose>
                ))}
                <Separator className="my-2" />
                <p className="px-3 py-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Student account</p>
                {user ? mobileWorkspaces.map((item) => (
                  <SheetClose key={item.href} render={<Link href={item.href} className="rounded-md px-3 py-2 text-sm hover:bg-muted" />}>{item.label}</SheetClose>
                )) : <>
                  <SheetClose render={<Link href="/login?modal=1" state={authNavigationState} className="rounded-md px-3 py-2 text-sm hover:bg-muted" />}>Sign in to Student Account</SheetClose>
                  <SheetClose render={<Link href="/signup?role=student&modal=1" state={authNavigationState} className="rounded-md px-3 py-2 text-sm hover:bg-muted" />}>Create a student account</SheetClose>
                </>}
                {!user && (
                  <div className="mt-2 flex gap-2">
                    <SheetClose render={<Link href="/login?modal=1" state={authNavigationState} className={cn(buttonVariants({ variant: 'outline' }), 'flex-1')} />}>Sign in</SheetClose>
                    <SheetClose render={<Link href="/signup?modal=1" state={authNavigationState} className={cn(buttonVariants(), 'flex-1')} />}>Join</SheetClose>
                  </div>
                )}
              </nav>
            </SheetContent>
          </Sheet>
        </div>
      </div>
      <div className="hidden border-t xl:block">
        <nav aria-label="Main navigation" className="mx-auto flex h-11 max-w-7xl items-center justify-between gap-1 px-4 md:px-6">
          {primary.map((item) => (
            <Link key={item.href} href={item.href} aria-current={isActivePath(pathname, item.href) ? 'page' : undefined} className={cn('whitespace-nowrap rounded-md px-2.5 py-2 text-xs text-muted-foreground transition-colors hover:text-foreground', isActivePath(pathname, item.href) && 'font-medium text-foreground')}>
              {item.label}
            </Link>
          ))}
          <PublicDropdown label="Career support" links={careerSupport} active={pathname === '/career-support' || pathname === '/events' || pathname === '/contact'} />
          <PublicDropdown label="Academic support" links={academicSupport} active={pathname.startsWith('/support') || pathname === '/help'} />
          <PublicDropdown label="For Organisations" links={organizationLinks} active={pathname === '/organizations' || pathname.startsWith('/organization')} />
          <PublicDropdown label="For Institutions" links={institutionLinks} active={pathname === '/institutions' || pathname.startsWith('/institution') || pathname === '/coordinator'} />
          <DropdownMenu>
            <DropdownMenuTrigger openOnHover closeDelay={150} aria-label="Workspaces" className="flex items-center gap-1 whitespace-nowrap rounded-md px-2.5 py-2 text-xs text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
              Student Account
              <ChevronDown className="size-3.5" aria-hidden />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              <DropdownMenuGroup>
                {user ? <>
                  <DropdownMenuLabel>Signed-in areas</DropdownMenuLabel>
                  {workspaces.map((item) => <DropdownMenuItem key={item.href} render={<Link href={item.href} />}>{item.label}</DropdownMenuItem>)}
                </> : <>
                  <DropdownMenuItem render={<Link href="/login?modal=1" state={authNavigationState} />}>Sign in to Student Account</DropdownMenuItem>
                  <DropdownMenuItem render={<Link href="/signup?role=student&modal=1" state={authNavigationState} />}>Create a student account</DropdownMenuItem>
                </>}
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </nav>
      </div>
      {signOutError && <p className="mx-auto max-w-7xl px-4 pb-2 text-sm text-destructive" role="alert">{signOutError}</p>}
    </header>
  );
}

const footerColumns = [
  {
    title: 'Students',
    links: [
      { href: '/internships', label: 'Browse placements' },
      { href: '/dashboard', label: 'Your workspace' },
      { href: '/cv', label: 'CV Builder' },
      { href: '/career-support', label: 'Career Support Desk' },
    ],
  },
  {
    title: 'Organisations',
    links: [
      { href: '/organization/requests/new', label: 'Request a placement' },
      { href: '/students', label: 'Discover students' },
      { href: '/organization', label: 'Host workspace' },
    ],
  },
  {
    title: 'Institutions',
    links: [
      { href: '/institutions', label: 'Institution directory' },
      { href: '/institution', label: 'Institution workspace' },
      { href: '/help', label: 'Academic Support Desk' },
    ],
  },
];

function SiteFooter({ socialLinks, whatsappUrl }: { socialLinks: { platform: string; url: string }[]; whatsappUrl: string | null }) {
  return (
    <footer className="mt-24 bg-primary text-primary-foreground">
      <div className="mx-auto grid max-w-7xl gap-12 px-4 py-14 md:grid-cols-[1.3fr_repeat(3,1fr)] md:px-6">
        <div className="flex flex-col gap-4">
          <Logo inverted />
          <p className="max-w-xs text-sm leading-relaxed text-primary-foreground/70">
            Placements, industrial training and career support for students in Uganda, with the organisations and
            institutions that host and supervise them.
          </p>
          {socialLinks.length > 0 && (
            <nav aria-label="Social media links" className="flex flex-wrap gap-3">
              {socialLinks.map((item) => (
                <a key={`${item.platform}-${item.url}`} href={item.url} target="_blank" rel="noopener noreferrer" aria-label={socialPlatformLabels[item.platform as keyof typeof socialPlatformLabels]} className="flex size-8 items-center justify-center rounded-md border border-primary-foreground/20 text-primary-foreground/80 transition-colors hover:bg-primary-foreground/10 hover:text-primary-foreground">
                  <SocialMark platform={item.platform} />
                </a>
              ))}
            </nav>
          )}
        </div>
        {footerColumns.map((col) => (
          <div key={col.title} className="flex flex-col gap-3">
            <h2 className="font-sans text-sm font-medium text-primary-foreground">{col.title}</h2>
            <ul className="flex flex-col gap-2">
              {col.links.map((l) => (
                <li key={l.href}>
                  <Link href={l.href} className="text-sm text-primary-foreground/70 transition-colors hover:text-primary-foreground">
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="border-t border-primary-foreground/10">
        <div className="mx-auto flex max-w-7xl flex-col gap-2 px-4 py-6 text-xs text-primary-foreground/60 md:flex-row md:justify-between md:px-6">
          <p>© 2026 InternshipNode. Student contact details and CVs are only shared with a student’s consent.</p>
          <p className="flex gap-2">
            <Link href="/privacy" className="hover:text-primary-foreground">Privacy</Link>·
            <Link href="/terms" className="hover:text-primary-foreground">Terms</Link>·
            <Link href="/policies" className="hover:text-primary-foreground">Data protection (DPPA 2019)</Link>
          </p>
        </div>
      </div>
      {whatsappUrl && (
        <a className="fixed bottom-5 right-5 z-50 flex size-12 items-center justify-center rounded-full bg-highlight text-highlight-foreground shadow-lg transition-transform hover:-translate-y-0.5" href={whatsappUrl} target="_blank" rel="noopener noreferrer" aria-label="Chat with InternshipNode on WhatsApp" title="Chat with us on WhatsApp">
          <SocialMark platform="whatsapp" />
        </a>
      )}
    </footer>
  );
}

const workspacePrefixes = ['/dashboard', '/applications', '/saved-placements', '/academic-services', '/account', '/notifications', '/organization', '/coordinator', '/institution', '/supervision', '/institution-admin', '/assessments', '/logbook', '/skills', '/cv', '/report', '/profile', '/documents'];

export function AppShell({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const { user } = useAuth();
  const { settings } = usePublishedSiteSettings();
  const isWorkspaceRoute = Boolean(user) && workspacePrefixes.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
  const whatsappUrl = isSiteFeatureEnabled(settings, 'whatsappContact') ? whatsappChatUrl(settings.whatsappNumber, settings.whatsappMessage) : null;
  const footerSocialLinks = isSiteFeatureEnabled(settings, 'publicSocialLinks') ? settings.socialLinks.filter((item) => item.enabled !== false && (item.placements ?? ['footer']).includes('footer') && isSupportedSocialPlatform(item.platform) && isValidSocialUrl(item.url)).sort((a, b) => (a.order ?? 0) - (b.order ?? 0)) : [];

  // The administration dashboard is a full-screen application shell of its own.
  // Checked before the workspace layout so it is never nested inside the
  // workspace sidebar/topbar and its centred content column.
  if (pathname === '/admin' || pathname.startsWith('/admin/') || pathname.startsWith('/admin-preview')) {
    return <>{children}</>;
  }

  if (isWorkspaceRoute) {
    return <WorkspaceLayout>{children}</WorkspaceLayout>;
  }

  return (
    <div className="flex min-h-svh flex-col">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-primary-foreground"
      >
        Skip to content
      </a>
      <SiteHeader />
      <main id="main" className="flex-1">
        {children}
      </main>
      <SiteFooter socialLinks={footerSocialLinks} whatsappUrl={whatsappUrl} />
    </div>
  );
}
