import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import './admin-workspace.css';
import {
  Activity,
  BarChart3,
  Bell,
  Building2,
  ClipboardCheck,
  ClipboardList,
  FileText,
  GraduationCap,
  Handshake,
  Images,
  Inbox,
  LayoutGrid,
  LifeBuoy,
  Mail,
  Menu,
  Newspaper,
  Plug,
  RefreshCw,
  Scale,
  ScrollText,
  Send,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { useAuth } from '../../lib/AuthContext';
import { cn } from '../../lib/utils';
import { Logo } from '../shared/marks';
import { WorkspaceHeader } from '../WorkspaceLayout';
import { Button, buttonVariants } from '../ui/button';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '../ui/sheet';

type AdminSection = { id: string; label: string };

const sectionIcons: Record<string, LucideIcon> = {
  overview: Inbox,
  reports: BarChart3,
  health: Activity,
  audit: ScrollText,
  users: Users,
  partners: Building2,
  skills: Handshake,
  placementRequests: ClipboardList,
  internships: FileText,
  operations: Send,
  logbookOversight: ClipboardCheck,
  universityOversight: GraduationCap,
  assessmentOversight: ShieldCheck,
  hostWorkflows: LifeBuoy,
  notificationOperations: Bell,
  integrationOperations: Plug,
  media: Images,
  content: Newspaper,
  legalPolicies: Scale,
  email: Mail,
  sitePages: FileText,
  siteSettings: SlidersHorizontal,
  featureManagement: Settings,
  enquiries: LifeBuoy,
};

const navGroups: { heading?: string; ids: string[] }[] = [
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
  active,
  sections,
  onSelect,
  eyebrow,
  title,
  description,
  email,
  refreshing,
  onRefresh,
  counts = {},
  children,
}: {
  active: string;
  sections: AdminSection[];
  onSelect: (id: string) => void;
  eyebrow: string;
  title: string;
  description: string;
  email: string;
  refreshing: boolean;
  onRefresh: () => void;
  counts?: Record<string, number>;
  children: ReactNode;
}) {
  const { signOut } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const [signOutError, setSignOutError] = useState('');
  const activeLabel = sections.find((item) => item.id === active)?.label ?? 'Operations';
  const known = new Set(navGroups.flatMap((group) => group.ids));
  const groups = [...navGroups, { heading: 'More', ids: sections.map((item) => item.id).filter((id) => !known.has(id)) }];
  const byId = new Map(sections.map((item) => [item.id, item]));

  function select(id: string) {
    setMenuOpen(false);
    onSelect(id);
  }

  async function handleSignOut() {
    setSignOutError('');
    try { await signOut(); } catch { setSignOutError('Sign out failed. Please try again.'); }
  }

  const nav = (
    <nav aria-label="Administration" className="flex flex-col gap-5">
      {groups.map((group, index) => {
        const items = group.ids.map((id) => byId.get(id)).filter((item): item is AdminSection => Boolean(item));
        if (!items.length) return null;
        return (
          <div key={group.heading ?? `primary-${index}`} className="flex flex-col gap-0.5">
            {group.heading && <p className="px-3 pb-1 text-[11px] font-medium uppercase tracking-[0.14em] text-sidebar-foreground/45">{group.heading}</p>}
            {items.map((item) => {
              const Icon = sectionIcons[item.id] ?? LayoutGrid;
              const count = counts[item.id] ?? 0;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={active === item.id}
                  onClick={() => select(item.id)}
                  className={cn(
                    'flex w-full items-center gap-3 rounded-md px-3 py-2 text-left text-sm text-sidebar-foreground/70 transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground',
                    active === item.id && 'bg-sidebar-accent font-medium text-sidebar-foreground',
                  )}
                >
                  <Icon className="size-4 shrink-0" aria-hidden />
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  {count > 0 && <span className="rounded-full bg-highlight px-1.5 text-[11px] font-semibold tabular-nums text-highlight-foreground">{count > 99 ? '99+' : count}</span>}
                </button>
              );
            })}
          </div>
        );
      })}
    </nav>
  );

  const footer = (
    <div className="mt-auto flex flex-col gap-3">
      <div className="flex flex-col gap-1 px-3 text-xs">
        <Link to="/" className="text-sidebar-foreground/60 hover:text-sidebar-foreground">Back to public site</Link>
        <button type="button" onClick={() => void handleSignOut()} className="text-left text-sidebar-foreground/60 hover:text-sidebar-foreground">Sign out</button>
      </div>
    </div>
  );

  return (
    <div className="admin-workspace">
      <div className="admin-workspace__layout">
        <aside className="admin-workspace__sidebar hidden lg:block">
          <div className="admin-workspace__sidebar-inner">
            <Logo className="px-2 pt-1" />
            {nav}
            {footer}
          </div>
        </aside>

        <div className="admin-workspace__main">
          <div className="admin-workspace__topbar">
            <div className="admin-workspace__mobile-brand lg:hidden"><Logo /></div>
            <p className="admin-workspace__breadcrumb hidden lg:block">Control <span aria-hidden>/</span> <strong>{activeLabel}</strong></p>
            <div className="admin-workspace__topbar-actions">
              <Button variant="outline" size="sm" onClick={onRefresh} disabled={refreshing} aria-label={refreshing ? 'Refreshing data' : 'Refresh data'}>
                <RefreshCw className={cn('size-3.5', refreshing && 'animate-spin')} aria-hidden />
                <span className="hidden sm:inline">{refreshing ? 'Refreshing…' : 'Refresh data'}</span>
              </Button>
              <div className="admin-workspace__profile">
                <span className="admin-workspace__avatar" aria-hidden>{initialsFor(email)}</span>
                <span className="admin-workspace__profile-copy">
                  <span>{email || 'Authorized administrator'}</span>
                  <small>Platform administrator</small>
                </span>
              </div>
              <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
                <SheetTrigger className={cn(buttonVariants({ variant: 'outline', size: 'icon' }))}>
                  <Menu aria-hidden />
                  <span className="sr-only">Open operations menu</span>
                </SheetTrigger>
                <SheetContent side="left" className="w-80 overflow-y-auto bg-sidebar text-sidebar-foreground">
                  <SheetHeader>
                    <SheetTitle className="text-sidebar-foreground">Administration</SheetTitle>
                  </SheetHeader>
                  <div className="flex flex-1 flex-col gap-6 px-4 pb-6">
                    {nav}
                    {footer}
                  </div>
                </SheetContent>
              </Sheet>
            </div>
          </div>
          <div className="admin-workspace__content">
            {signOutError && <p role="alert" className="px-4 pt-3 text-sm text-destructive md:px-6">{signOutError}</p>}
            <WorkspaceHeader eyebrow={eyebrow} title={title} description={description} />
            <div className="admin-workspace__body">{children}</div>
          </div>
        </div>
      </div>
    </div>
  );
}
