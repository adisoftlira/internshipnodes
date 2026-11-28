import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, Link } from 'react-router-dom';
import { useAuth } from '../lib/AuthContext';
import { usePublishedSiteSettings } from '../lib/usePublishedSiteSettings';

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
  const { settings } = usePublishedSiteSettings();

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
          <Link className="brand" to="/" aria-label={`${settings.brandName} home`}>
            <span className="brand-mark" aria-hidden="true"><i /><i /><i /><i /></span>
            <span className="brand-text">{settings.brandName}<small>{settings.brandSubtitle}</small></span>
          </Link>
          <nav className="primary-nav" aria-label="Main navigation">
            {profile?.role === 'hostSupervisor' && profile.status === 'active' && <NavLink to="/organization" className={({ isActive }) => isActive ? 'nav-link nav-link--active' : 'nav-link'}>Organization</NavLink>}
            {profile?.role === 'universityCoordinator' && profile.status === 'active' && <NavLink to="/coordinator" className={({ isActive }) => isActive ? 'nav-link nav-link--active' : 'nav-link'}>University workspace</NavLink>}
            {settings.navigation.map((item) => <NavLink key={item.href} to={item.href} className={({ isActive }) => isActive ? 'nav-link nav-link--active' : 'nav-link'}>{item.label}</NavLink>)}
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
        <p>{settings.footerCopyright}</p>
      </footer>
      {/^\d{8,15}$/.test(settings.whatsappNumber) && <a className="whatsapp-float" href={`https://wa.me/${settings.whatsappNumber}?text=${encodeURIComponent(settings.whatsappMessage)}`} target="_blank" rel="noopener noreferrer" aria-label="Chat with InternshipNodes on WhatsApp">
        <svg viewBox="0 0 32 32" aria-hidden="true" focusable="false"><path fill="currentColor" d="M16.02 3.2a12.6 12.6 0 0 0-10.8 19.1L3.5 28.8l6.7-1.75A12.7 12.7 0 1 0 16.02 3.2Zm0 22.9c-1.9 0-3.76-.5-5.38-1.45l-.39-.23-3.98 1.04 1.06-3.87-.25-.4a10.5 10.5 0 1 1 8.94 4.91Zm5.76-7.87c-.32-.16-1.9-.94-2.2-1.04-.3-.11-.52-.16-.74.16-.22.32-.84 1.04-1.03 1.26-.19.21-.38.24-.7.08-.32-.16-1.35-.5-2.57-1.6-.95-.85-1.6-1.9-1.79-2.22-.19-.32-.02-.49.14-.65.14-.14.32-.38.49-.57.16-.19.21-.32.32-.54.1-.21.05-.4-.03-.56-.08-.16-.73-1.76-1-2.4-.27-.63-.53-.54-.73-.55l-.62-.01c-.22 0-.57.08-.87.4-.3.32-1.14 1.1-1.14 2.7 0 1.58 1.17 3.12 1.33 3.34.16.21 2.3 3.5 5.56 4.9.78.33 1.39.53 1.86.68.78.25 1.49.21 2.05.13.63-.1 1.9-.78 2.17-1.53.27-.75.27-1.4.19-1.53-.08-.13-.3-.21-.62-.38Z"/></svg>
        <span>Chat with us</span>
      </a>}
    </>
  );
}
