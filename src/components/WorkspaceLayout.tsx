import { Link, NavLink, useLocation } from 'react-router-dom';
import { useAuth } from '../lib/AuthContext';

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
  const { pathname, hash } = useLocation();
  const { profile } = useAuth();
  const role = profile && profile.status !== 'active' ? null : roleForPath(pathname, profile?.role);
  if (!role) return <div className="container">{children}</div>;
  const roleLabel = role === 'student' ? 'Student workspace' : role === 'host' ? 'Host workspace' : 'Institution workspace';

  return (
    <div className={`workspace-layout workspace-layout--${role}`}>
      <aside className="workspace-sidebar">
        <div className="workspace-sidebar__identity">
          <span className="workspace-sidebar__mark" aria-hidden="true">IN</span>
          <div><p className="workspace-sidebar__eyebrow">InternshipNode</p><h2>{roleLabel}</h2></div>
        </div>
        <nav aria-label={roleLabel} className="workspace-sidebar__nav">
          {groups[role].map((group, index) => (
            <div className="workspace-sidebar__group" key={group.label ?? `primary-${index}`}>
              {group.label && <p className="workspace-sidebar__group-label">{group.label}</p>}
              {group.links.map((link) => {
                const active = isCurrent(pathname, hash, link.href, role);
                return <NavLink key={`${link.href}-${link.label}`} to={link.href} aria-current={active ? 'page' : undefined} className={`workspace-sidebar__link${active ? ' workspace-sidebar__link--active' : ''}`}>
                  <span className="workspace-sidebar__dot" aria-hidden="true" />{link.label}
                </NavLink>;
              })}
            </div>
          ))}
        </nav>
        <p className="workspace-sidebar__note">Workspace information follows your active account permissions.</p>
      </aside>
      <div className="workspace-main">
        <header className="workspace-topbar">
          <div><p className="workspace-topbar__eyebrow">Workspace / {roleLabel}</p><p className="workspace-topbar__title">Keep your practical learning moving.</p></div>
          <div className="workspace-topbar__actions"><Link to="/" className="workspace-topbar__link">View public site</Link><Link to="/notifications" className="workspace-topbar__notification" aria-label="Open notifications">◎</Link></div>
        </header>
        <div className="workspace-content">{children}</div>
      </div>
    </div>
  );
}
