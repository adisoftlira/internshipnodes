import { useEffect, useRef, useState, type ReactNode } from 'react';
import { NavLink, Link, useLocation } from 'react-router-dom';
import { useAuth } from '../lib/AuthContext';
import { ProfileAvatar } from './ProfileAvatar';
import { workspacePathForRole } from '../lib/navigation';
import { usePublishedSiteSettings } from '../lib/usePublishedSiteSettings';
import { isSupportedSocialPlatform, isValidSocialUrl, isSiteFeatureEnabled, socialPlatformLabels, whatsappChatUrl } from '../lib/siteSettings';

type Theme = 'light' | 'dark';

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
  return <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d={icon} /></svg>;
}

function getInitialTheme(): Theme {
  if (typeof window === 'undefined') return 'light';
  const stored = window.localStorage.getItem('internshipnodes:theme');
  if (stored === 'light' || stored === 'dark') return stored;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

const footerRoutes = [
  ['/internships', 'Internships'], ['/deadlines', 'Deadlines'], ['/institutions', 'Institutions'], ['/students', 'Student directory'], ['/insights', 'Insights'],
  ['/events', 'Events'], ['/resources', 'Resources'], ['/skills', 'Skills'], ['/cv', 'CV Builder'], ['/report', 'Report guidance'], ['/logbook', 'Logbook'],
  ['/about', 'About'], ['/contact', 'Contact'], ['/policies', 'Legal & Policies'], ['/privacy', 'Privacy'], ['/terms', 'Terms'],
] as const;

const navigationGroups = [
  {
    label: 'Students',
    href: '/students',
    items: [
      ['/internships', 'Find internships', 'Search approved placements'],
      ['/deadlines', 'Application deadlines', 'Browse closing dates'],
      ['/skills', 'Skills & assessments', 'Build evidence of growth'],
      ['/cv', 'CV Builder', 'Create and organise private CV drafts'],
      ['/events', 'Events calendar', 'Workshops and orientation'],
    ],
  },
  {
    label: 'Hosts',
    href: '/signup?role=hostSupervisor',
    items: [
      ['/about', 'Why host interns', 'Benefits and expectations'],
      ['/signup?role=hostSupervisor', 'Register your organisation', 'Start verification'],
      ['/resources', 'Supervision guide', 'Practical host resources'],
      ['/organization', 'Host workspace', 'Sign-in required'],
    ],
  },
  {
    label: 'Universities',
    href: '/signup?role=universityCoordinator',
    items: [
      ['/signup?role=universityCoordinator', 'Partner with us', 'Coordinate placements'],
      ['/signup?role=universityCoordinator', 'Register your institution', 'Start verification'],
      ['/coordinator', 'Coordinator tools', 'Monitoring and visits'],
      ['/institutions', 'Participating institutions', 'Verified directory'],
    ],
  },
  {
    label: 'About',
    href: '/about',
    items: [
      ['/about', 'About InternshipNode', 'How the platform works'],
      ['/insights', 'Insights', 'Placement trends'],
      ['/resources', 'Resources', 'FAQs and guides'],
      ['/contact', 'Contact', 'Support and partnerships'],
    ],
  },
] as const;

const accountLinks = {
  student: [['/dashboard', 'My workspace'], ['/internships', 'Find internships'], ['/logbook', 'Digital logbook'], ['/skills', 'Skills & assessments'], ['/cv', 'CV Builder'], ['/notifications', 'Notifications'], ['/profile', 'My profile']],
  hostSupervisor: [['/organization', 'Host workspace'], ['/logbook', 'Interns & logbooks'], ['/skills', 'Skills & endorsements'], ['/profile', 'Organisation profile'], ['/notifications', 'Notifications']],
  universityCoordinator: [['/coordinator', 'Coordinator dashboard'], ['/coordinator#student-progress', 'Students on placement'], ['/institution-admin', 'Configuration & analytics'], ['/assessments', 'Visits & assessments'], ['/profile', 'Institution profile'], ['/notifications', 'Notifications']],
  institutionAdmin: [['/institution-admin', 'Configuration & analytics'], ['/coordinator', 'Placement monitoring'], ['/profile', 'Institution profile'], ['/notifications', 'Notifications']],
  platformAdmin: [['/admin', 'Admin dashboard'], ['/admin?section=placementRequests', 'Placement approvals'], ['/admin?section=users', 'Users & verification'], ['/admin?section=siteSettings', 'Site settings'], ['/admin?section=audit', 'Audit log']],
} as const;

export function AppShell({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>(getInitialTheme);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [showBrandIntro, setShowBrandIntro] = useState(true);
  const [routeTransition, setRouteTransition] = useState(false);
  const [signOutError, setSignOutError] = useState('');
  const [signOutPending, setSignOutPending] = useState(false);
  const { user, profile, signOut } = useAuth();
  const { settings } = usePublishedSiteSettings();
  const location = useLocation();
  const currentRoute = `${location.pathname}${location.search}${location.hash}`;
  const previousRoute = useRef(currentRoute);
  const authNavigationState = { backgroundLocation: location, from: currentRoute, modalHistoryEntry: true };
  const whatsappUrl = isSiteFeatureEnabled(settings, 'whatsappContact') ? whatsappChatUrl(settings.whatsappNumber, settings.whatsappMessage) : null;
  const footerSocialLinks = isSiteFeatureEnabled(settings, 'publicSocialLinks') ? settings.socialLinks.filter((item) => item.enabled !== false && (item.placements ?? ['footer']).includes('footer') && isSupportedSocialPlatform(item.platform) && isValidSocialUrl(item.url)).sort((a, b) => (a.order ?? 0) - (b.order ?? 0)) : [];

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try { window.localStorage.setItem('internshipnodes:theme', theme); } catch { /* Keep this page's selected theme. */ }
  }, [theme]);

  useEffect(() => {
    const elements = [...document.querySelectorAll<HTMLElement>('.site-main section')];
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || !('IntersectionObserver' in window)) {
      elements.forEach((element) => element.classList.add('reveal-visible'));
      return;
    }
    elements.forEach((element) => element.classList.add('reveal-ready'));
    const observer = new IntersectionObserver((entries) => entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add('reveal-visible');
        observer.unobserve(entry.target);
      }
    }), { threshold: 0.08, rootMargin: '0px 0px -7% 0px' });
    elements.forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, [location.pathname]);

  useEffect(() => { setMobileOpen(false); setOpenMenu(null); }, [location.pathname, location.search]);

  useEffect(() => {
    if (previousRoute.current === currentRoute) return;
    previousRoute.current = currentRoute;
    setRouteTransition(true);
    const timer = window.setTimeout(() => setRouteTransition(false), 360);
    return () => window.clearTimeout(timer);
  }, [currentRoute]);

  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const timer = window.setTimeout(() => setShowBrandIntro(false), reduced ? 120 : 4600);
    return () => window.clearTimeout(timer);
  }, []);

  const toggleTheme = () => setTheme((current) => current === 'dark' ? 'light' : 'dark');
  async function handleSignOut() {
    if (signOutPending) return;
    setSignOutError('');
    setSignOutPending(true);
    try { await signOut(); } catch { setSignOutError('Sign out failed. Please try again.'); }
    finally { setSignOutPending(false); }
  }

  return (
    <>
      {showBrandIntro && <div className="brand-intro" role="status" aria-label="Loading InternshipNode" aria-live="polite">
        <div className="brand-intro__assembly" aria-hidden="true">
          <span className="brand-intro__piece brand-intro__piece--top" />
          <span className="brand-intro__piece brand-intro__piece--left" />
          <span className="brand-intro__piece brand-intro__piece--right" />
          <span className="brand-intro__piece brand-intro__piece--bottom" />
          <img className="brand-intro__logo" src="/PolishedInternshipNodeMonogramLogo.png" alt="" />
        </div>
        <p>Connecting practical learning</p>
      </div>}
      {routeTransition && <div className="route-transition route-transition--visible" role="status" aria-live="polite" aria-label="Loading next page">
        <span className="route-transition__bar" aria-hidden="true" />
        <span className="route-transition__label">Loading next page…</span>
      </div>}
      <div className="flag-strip" aria-hidden="true" />
      <header className="site-header reference-header">
        <div className="header-inner">
          <Link className="brand" to="/" aria-label={`${settings.brandName} home`}>
            <img className="site-logo-image" src="/PolishedInternshipNodeMonogramLogo.png" alt="" />
            <span className="brand-text">{settings.brandName}<small>{settings.brandSubtitle}</small></span>
          </Link>
          <button className="mobile-menu-button" type="button" aria-expanded={mobileOpen} aria-controls="primary-navigation" onClick={() => setMobileOpen((open) => !open)}><span aria-hidden="true">{mobileOpen ? '×' : '☰'}</span><span className="sr-only">{mobileOpen ? 'Close menu' : 'Open menu'}</span></button>
          <nav id="primary-navigation" className={`primary-nav${mobileOpen ? ' primary-nav--open' : ''}`} aria-label="Main navigation">
            {navigationGroups.map((group) => <div className={`nav-menu${openMenu === group.label ? ' nav-menu--open' : ''}`} key={group.label}>
              <div className="nav-menu__trigger"><Link className="nav-menu__overview" to={group.href} onClick={() => setOpenMenu(null)}>{group.label}</Link><button className="nav-menu__toggle" type="button" aria-label={`Open ${group.label} menu`} aria-expanded={openMenu === group.label} onClick={() => setOpenMenu((current) => current === group.label ? null : group.label)}>▾</button></div>
              {openMenu === group.label && <div className="nav-menu__panel">
                {group.items.map(([href, label, description]) => <NavLink key={`${href}-${label}`} to={href} onClick={() => setOpenMenu(null)} className={({ isActive }) => isActive ? 'nav-menu__link nav-menu__link--active' : 'nav-menu__link'}><strong>{label}</strong><small>{description}</small></NavLink>)}
              </div>}
            </div>)}
          </nav>
          <div className="header-actions">
            <button className="icon-button" onClick={toggleTheme} type="button" aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`} title="Switch theme"><span aria-hidden="true">◐</span></button>
            {profile?.role === 'platformAdmin' && profile.status === 'active' && <Link className="button button--secondary button--small" to="/admin">Admin</Link>}
            {user
              ? <details className="account-menu">
                <summary className="account-menu__trigger"><ProfileAvatar userId={profile?.uid} name={profile?.displayName || user.email} className="account-avatar" alt="Your profile picture" /><span className="account-menu__name">{profile?.displayName?.split(' ')[0] || 'Account'}</span><span aria-hidden="true">▾</span></summary>
                <div className="account-menu__panel">
                  <p className="account-menu__identity">{profile?.displayName || user.email}<small>{profile?.role === 'hostSupervisor' ? 'Host supervisor' : profile?.role === 'universityCoordinator' ? 'University coordinator' : profile?.role === 'institutionAdmin' ? 'Institution administrator' : profile?.role === 'platformAdmin' ? 'Platform administrator' : 'Student'}</small></p>
                  {profile ? (accountLinks[profile.role] || accountLinks.student).map(([href, label]) => <Link key={`${href}-${label}`} to={href}>{label}</Link>) : <Link to="/dashboard">Account status</Link>}
                  <button type="button" disabled={signOutPending} onClick={() => void handleSignOut()}>{signOutPending ? 'Signing out…' : 'Sign out'}</button>
                </div>
              </details>
              : <><Link className="button button--secondary button--small header-signin" to="/login?modal=1" state={authNavigationState}>Sign in</Link><Link className="button button--primary button--small header-signin" to="/signup?modal=1" state={authNavigationState}>Join</Link></>}
          </div>
        </div>
      </header>
      {signOutError && <p className="form-alert" role="alert">{signOutError}</p>}
      <main className="site-main"><div className="container">{children}</div></main>
      <footer className="site-footer">
        <div className="site-footer__inner">
          <div className="site-footer__identity"><img className="site-footer__logo" src="/PolishedInternshipNodeMonogramLogo.png" alt="" /><div><p className="site-footer__brand">Real work. Real record.</p><p className="site-footer__subtitle">{settings.brandName} · {settings.brandSubtitle}</p></div><p className="site-footer__description">Connecting students, institutions and host organisations through structured practical learning.</p></div>
          <div className="site-footer__column"><p className="site-footer__eyebrow">Explore</p><nav className="site-footer__links" aria-label="Footer navigation">{footerRoutes.map(([href, label]) => <Link key={href} to={href}>{label}</Link>)}{user && <><Link to="/dashboard">Dashboard</Link><Link to="/profile">Profile</Link><Link to="/notifications">Notifications</Link></>}{profile?.role === 'hostSupervisor' && profile.status === 'active' && <Link to="/organization">Host workspace</Link>}{profile?.role === 'universityCoordinator' && profile.status === 'active' && <><Link to="/coordinator">Coordinator workspace</Link><Link to="/institution-admin">Configuration & analytics</Link></>}{profile?.role === 'institutionAdmin' && profile.status === 'active' && <Link to="/institution-admin">Configuration & analytics</Link>}{profile?.role === 'platformAdmin' && profile.status === 'active' && <Link to="/admin">Administration</Link>}</nav></div>
          <div className="site-footer__column site-footer__connect"><p className="site-footer__eyebrow">Stay connected</p><p className="site-footer__description">Follow the InternshipNode network for new placements, programme updates, and opportunities.</p>{footerSocialLinks.length > 0 ? <nav className="site-footer__social" aria-label="Social media links">{footerSocialLinks.map((item) => <a key={`${item.platform}-${item.url}`} href={item.url} target="_blank" rel="noopener noreferrer" aria-label={socialPlatformLabels[item.platform]}><SocialMark platform={item.platform} /></a>)}</nav> : <p className="site-footer__empty">Social links will appear here when published by an administrator.</p>}</div>
        </div>
      <nav className="reference-dock" aria-label="Quick navigation">
        <Link to="/">Home</Link><Link to="/internships">Internships</Link><Link to={user ? workspacePathForRole(profile?.role) : '/login?modal=1'} state={!user ? authNavigationState : undefined}>{user ? 'Workspace' : 'Sign in'}</Link><Link to="/resources">Resources</Link><Link to={profile?.role === 'student' ? '/dashboard' : '/students'}>Student</Link><Link to={profile?.role === 'hostSupervisor' ? '/organization' : '/signup?role=hostSupervisor&modal=1'} state={!user ? authNavigationState : undefined}>Host</Link><Link to={profile?.role === 'universityCoordinator' ? '/coordinator' : '/signup?role=universityCoordinator&modal=1'} state={!user ? authNavigationState : undefined}>University</Link>{profile?.role === 'platformAdmin' && profile.status === 'active' && <Link to="/admin">Admin</Link>}
      </nav>
        <div className="site-footer__bottom"><span>{settings.footerCopyright}</span><span>Built for Uganda’s next generation of professionals.</span></div>
      </footer>
      {whatsappUrl && <a className="whatsapp-float" href={whatsappUrl} target="_blank" rel="noopener noreferrer" aria-label="Chat with InternshipNode on WhatsApp" title="Open WhatsApp chat">
        <svg viewBox="0 0 32 32" aria-hidden="true" focusable="false"><path fill="currentColor" d="M16.02 3.2a12.6 12.6 0 0 0-10.8 19.1L3.5 28.8l6.7-1.75A12.7 12.7 0 1 0 16.02 3.2Zm0 22.9c-1.9 0-3.76-.5-5.38-1.45l-.39-.23-3.98 1.04 1.06-3.87-.25-.4a10.5 10.5 0 1 1 8.94 4.91Zm5.76-7.87c-.32-.16-1.9-.94-2.2-1.04-.3-.11-.52-.16-.74.16-.22.32-.84 1.04-1.03 1.26-.19.21-.38.24-.7.08-.32-.16-1.35-.5-2.57-1.6-.95-.85-1.6-1.9-1.79-2.22-.19-.32-.02-.49.14-.65.14-.14.32-.38.49-.57.16-.19.21-.32.32-.54.1-.21.05-.4-.03-.56-.08-.16-.73-1.76-1-2.4-.27-.63-.53-.54-.73-.55l-.62-.01c-.22 0-.57.08-.87.4-.3.32-1.14 1.1-1.14 2.7 0 1.58 1.17 3.12 1.33 3.34.16.21 2.3 3.5 5.56 4.9.78.33 1.39.53 1.86.68.78.25 1.49.21 2.05.13.63-.1 1.9-.78 2.17-1.53.27-.75.27-1.4.19-1.53-.08-.13-.3-.21-.62-.38Z"/></svg>
        <span>Chat with us</span>
      </a>}
    </>
  );
}
