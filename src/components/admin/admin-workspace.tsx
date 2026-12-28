import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  BarChart3,
  Bell,
  Building2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  FileText,
  GraduationCap,
  Handshake,
  Images,
  Inbox,
  LayoutDashboard,
  LifeBuoy,
  Mail,
  Menu,
  Newspaper,
  Plug,
  RefreshCw,
  Search,
  Scale,
  Send,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Users,
  type LucideIcon,
} from 'lucide-react';
import './admin-workspace.css';
import { useAuth } from '../../lib/AuthContext';
import { cn } from '../../lib/utils';
import { Logo } from '../shared/marks';
import { WorkspaceHeader } from '../WorkspaceLayout';
import { ThemeToggle } from '../ThemeToggle';
import { Button, buttonVariants } from '../ui/button';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '../ui/sheet';

type AdminSection = { id: string; label: string };

const sectionIcons: Record<string, LucideIcon> = {
  overview: LayoutDashboard, reports: BarChart3, health: Activity, audit: ShieldCheck,
  users: Users, partners: Building2, skills: Handshake, placementRequests: Inbox,
  internships: FileText, operations: Send, logbookOversight: ClipboardCheck,
  universityOversight: GraduationCap, assessmentOversight: ShieldCheck, hostWorkflows: LifeBuoy,
  notificationOperations: Bell, integrationOperations: Plug, media: Images, content: Newspaper,
  legalPolicies: Scale, email: Mail, sitePages: FileText, siteSettings: SlidersHorizontal,
  featureManagement: Settings, enquiries: LifeBuoy,
};

const navGroups: { heading: string; ids: string[] }[] = [
  { heading: 'Overview', ids: ['overview'] },
  { heading: 'Community', ids: ['users', 'partners', 'skills'] },
  { heading: 'Operations', ids: ['internships', 'placementRequests', 'operations', 'hostWorkflows', 'logbookOversight', 'universityOversight', 'assessmentOversight'] },
  { heading: 'Platform', ids: ['content', 'media', 'legalPolicies', 'email', 'sitePages', 'siteSettings', 'featureManagement', 'enquiries'] },
  { heading: 'Intelligence', ids: ['reports', 'health', 'notificationOperations', 'integrationOperations'] },
  { heading: 'Governance', ids: ['audit'] },
];

function initialsFor(value: string) {
  return value.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('') || 'AD';
}

export function AdminWorkspace({
  active, sections, onSelect, eyebrow, title, description, email, refreshing, onRefresh, counts = {}, children,
}: {
  active: string; sections: AdminSection[]; onSelect: (id: string) => void; eyebrow: string; title: string;
  description: string; email: string; refreshing: boolean; onRefresh: () => void; counts?: Record<string, number>; children: ReactNode;
}) {
  const { signOut } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [signOutError, setSignOutError] = useState('');
  const activeLabel = sections.find((item) => item.id === active)?.label ?? 'Operations';
  const known = new Set(navGroups.flatMap((group) => group.ids));
  const groups = [...navGroups, { heading: 'More', ids: sections.map((item) => item.id).filter((id) => !known.has(id)) }];
  const byId = new Map(sections.map((item) => [item.id, item]));

  function select(id: string) { setMenuOpen(false); onSelect(id); }
  async function handleSignOut() {
    setSignOutError('');
    try { await signOut(); } catch { setSignOutError('Sign out failed. Please try again.'); }
  }

  const nav = (
    <nav aria-label="Administration" className="admin-reference-nav">
      {groups.map((group) => {
        const items = group.ids.map((id) => byId.get(id)).filter((item): item is AdminSection => Boolean(item));
        if (!items.length) return null;
        return <div key={group.heading} className="admin-reference-nav__group">
          {!collapsed && <p className="admin-reference-nav__heading">{group.heading}</p>}
          {items.map((item) => {
            const Icon = sectionIcons[item.id] ?? LayoutDashboard;
            const count = counts[item.id] ?? 0;
            return <button key={item.id} type="button" aria-pressed={active === item.id} title={collapsed ? item.label : undefined} onClick={() => select(item.id)} className={cn('admin-reference-nav__item', active === item.id && 'is-active', collapsed && 'is-collapsed')}>
              <Icon className="admin-reference-nav__icon" aria-hidden />
              {!collapsed && <span className="admin-reference-nav__label">{item.label}</span>}
              {!collapsed && count > 0 && <span className="admin-reference-nav__count">{count > 99 ? '99+' : count}</span>}
            </button>;
          })}
        </div>;
      })}
    </nav>
  );

  const footer = <div className="admin-reference-footer">
    {!collapsed && <Link to="/" className="admin-reference-footer__link">Back to public site</Link>}
    {!collapsed && <button type="button" onClick={() => void handleSignOut()} className="admin-reference-footer__link">Sign out</button>}
    <button type="button" onClick={() => setCollapsed((value) => !value)} className="admin-reference-collapse" aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>
      {collapsed ? <ChevronRight className="size-4" aria-hidden /> : <ChevronLeft className="size-4" aria-hidden />}
      {!collapsed && 'Collapse'}
    </button>
  </div>;

  return <div className={cn('admin-workspace', collapsed && 'admin-workspace--collapsed')}>
    <div className="admin-workspace__layout">
      <aside className="admin-workspace__sidebar hidden lg:block">
        <div className="admin-workspace__sidebar-inner">
          <Link to="/admin" className="admin-reference-brand" aria-label="InternshipNode control centre">
            <span className="admin-reference-brand__mark">M</span>
            {!collapsed && <span className="admin-reference-brand__copy"><strong>Meridian Control</strong><small>Platform admin</small></span>}
          </Link>
          {nav}
          {footer}
        </div>
      </aside>
      <div className="admin-workspace__main">
        <div className="admin-workspace__topbar">
          <div className="admin-workspace__mobile-brand lg:hidden"><Logo /></div>
          <p className="admin-workspace__breadcrumb hidden lg:block">Control <span aria-hidden>/</span> <strong>{activeLabel}</strong></p>
          <div className="admin-workspace__topbar-actions">
            <button type="button" className="admin-workspace__search" onClick={() => select('reports')} aria-label="Search records or run a command">
              <Search className="size-3.5" aria-hidden /><span>Search records or run a command</span><kbd>⌘ K</kbd>
            </button>
            <button type="button" className="admin-workspace__icon-button" onClick={() => select('notificationOperations')} aria-label="Open notifications">
              <Bell className="size-4" aria-hidden />
            </button>
            <ThemeToggle className="admin-workspace__theme-toggle" />
            <Button variant="outline" size="sm" onClick={onRefresh} disabled={refreshing} aria-label={refreshing ? 'Refreshing data' : 'Refresh data'}>
              <RefreshCw className={cn('size-3.5', refreshing && 'animate-spin')} aria-hidden /><span className="hidden sm:inline">{refreshing ? 'Refreshing…' : 'Refresh data'}</span>
            </Button>
            <div className="admin-workspace__profile"><span className="admin-workspace__avatar" aria-hidden>{initialsFor(email)}</span><span className="admin-workspace__profile-copy"><span>{email || 'Authorized administrator'}</span><small>Platform administrator</small></span></div>
            <Sheet open={menuOpen} onOpenChange={setMenuOpen}><SheetTrigger className={cn(buttonVariants({ variant: 'outline', size: 'icon' }))}><Menu aria-hidden /><span className="sr-only">Open operations menu</span></SheetTrigger><SheetContent side="left" className="w-80 overflow-y-auto bg-sidebar text-sidebar-foreground"><SheetHeader><SheetTitle className="text-sidebar-foreground">Administration</SheetTitle></SheetHeader><div className="flex flex-1 flex-col gap-6 px-4 pb-6">{nav}<div className="mt-auto flex flex-col gap-2"><button type="button" onClick={() => void handleSignOut()} className="text-left text-sm text-sidebar-foreground/60 hover:text-sidebar-foreground">Sign out</button><Link to="/" className="text-sm text-sidebar-foreground/60 hover:text-sidebar-foreground">Back to public site</Link></div></div></SheetContent></Sheet>
          </div>
        </div>
        <div className="admin-workspace__content">
          {signOutError && <p role="alert" className="px-4 pt-3 text-sm text-destructive md:px-6">{signOutError}</p>}
          <WorkspaceHeader eyebrow={eyebrow} title={title} description={description} />
          <div className="admin-workspace__body">{children}</div>
        </div>
      </div>
    </div>
  </div>;
}
