import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, Link } from 'react-router-dom';
import { useAuth } from '../lib/AuthContext';

const navigation = [
  { to: '/internships', label: 'Internships' },
  { to: '/dashboard', label: 'Dashboard' },
  { to: '/notifications', label: 'Notifications' },
  { to: '/logbook', label: 'Logbook' },
  { to: '/skills', label: 'Skills' },
  { to: '/cv', label: 'CV guidance' },
  { to: '/report', label: 'Report help' },
  { to: '/events', label: 'Calendar' },
  { to: '/resources', label: 'Resources' },
];

type Theme = 'light' | 'dark';

function getInitialTheme(): Theme {
  if (typeof window === 'undefined') return 'light';
  const stored = window.localStorage.getItem('internshipnodes:theme');
  if (stored === 'light' || stored === 'dark') return stored;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function AppShell({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>(getInitialTheme);
  const [signOutError, setSignOutError] = useState('');
  const { user, profile, signOut } = useAuth();

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try { window.localStorage.setItem('internshipnodes:theme', theme); } catch { /* Keep this page's selected theme. */ }
  }, [theme]);

  const toggleTheme = () => setTheme((current) => current === 'dark' ? 'light' : 'dark');
  async function handleSignOut() {
    setSignOutError('');
    try { await signOut(); } catch { setSignOutError('Sign out failed. Please try again.'); }
  }

  return (
    <>
      <div className="flag-strip" aria-hidden="true" />
      <header className="site-header">
        <div className="header-inner">
          <Link className="brand" to="/" aria-label="InternshipNodes home">
            <span className="brand-mark" aria-hidden="true"><i /><i /><i /><i /></span>
            <span className="brand-text">InternshipNodes<small>by Adisoft Investments Limited</small></span>
          </Link>
          <nav className="primary-nav" aria-label="Main navigation">
            {profile?.role === 'hostSupervisor' && profile.status === 'active' && <NavLink to="/organization" className={({ isActive }) => isActive ? 'nav-link nav-link--active' : 'nav-link'}>Organization</NavLink>}
            {profile?.role === 'universityCoordinator' && profile.status === 'active' && <NavLink to="/coordinator" className={({ isActive }) => isActive ? 'nav-link nav-link--active' : 'nav-link'}>University workspace</NavLink>}
            {navigation.map((item) => <NavLink key={item.to} to={item.to} className={({ isActive }) => isActive ? 'nav-link nav-link--active' : 'nav-link'}>{item.label}</NavLink>)}
          </nav>
          <div className="header-actions">
            <button className="icon-button" onClick={toggleTheme} type="button" aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`} title="Switch theme"><span aria-hidden="true">◐</span></button>
            {profile?.role === 'platformAdmin' && profile.status === 'active' && <Link className="button button--secondary button--small" to="/admin">Admin</Link>}
            {user
              ? <button className="button button--primary button--small header-signin" type="button" onClick={handleSignOut}>Sign out</button>
              : <><Link className="button button--secondary button--small header-signin" to="/login">Sign in</Link><Link className="button button--primary button--small header-signin" to="/signup">Join</Link></>}
          </div>
        </div>
      </header>
      {signOutError && <p className="form-alert" role="alert">{signOutError}</p>}
      <main className="site-main"><div className="container">{children}</div></main>
      <footer className="site-footer">
        <p>© 2026 Adisoft Investments Limited, Uganda</p>
        <nav aria-label="Company and legal information" className="cluster"><Link to="/about">About</Link><Link to="/contact">Contact</Link><Link to="/terms">Terms</Link><Link to="/privacy">Privacy</Link></nav>
      </footer>
    </>
  );
}
