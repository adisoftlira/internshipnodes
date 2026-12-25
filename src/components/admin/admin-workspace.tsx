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
  { ids: ['overview', 'reports', 'health', 'audit'] },
  { heading: 'People', ids: ['users', 'partners', 'skills'] },
  { heading: 'Placements', ids: ['placementRequests', 'internships', 'operations', 'logbookOversight', 'universityOversight', 'assessmentOversight', 'hostWorkflows'] },
  { heading: 'Platform', ids: ['notificationOperations', 'integrationOperations', 'media', 'content', 'legalPolicies', 'email', 'sitePages', 'siteSettings', 'featureManagement', 'enquiries'] },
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
      <div className="flex items-center gap-3 rounded-lg border border-sidebar-border p-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-highlight text-xs font-semibold text-highlight-foreground">{initialsFor(email)}</span>
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-sm font-medium text-sidebar-foreground">{email || 'Authorized administrator'}</span>
          <span className="text-xs text-sidebar-foreground/60">Platform administrator</span>
        </span>
      </div>
    </div>
  );

  return (
    <div className="admin-workspace rounded-2xl border bg-background">
      <div className="grid lg:grid-cols-[18rem_minmax(0,1fr)]">
        <aside className="hidden rounded-l-2xl border-r border-sidebar-border bg-sidebar lg:block">
          <div className="sticky top-4 flex h-[calc(100svh-2rem)] flex-col gap-6 overflow-y-auto p-4">
            <Link to="/" aria-label="InternshipNode home" className="px-2 pt-1"><Logo inverted /></Link>
            <p className="px-3 text-[11px] font-medium uppercase tracking-[0.14em] text-sidebar-foreground/45">Operations</p>
            {nav}
            {footer}
          </div>
        </aside>

        <div className="flex min-w-0 flex-col">
          <div className="sticky top-0 z-30 flex h-14 items-center justify-between gap-2 rounded-tr-2xl border-b bg-background/95 px-4 backdrop-blur md:px-6">
            <div className="lg:hidden"><Link to="/" aria-label="InternshipNode home"><Logo /></Link></div>
            <p className="hidden text-sm text-muted-foreground lg:block">Operations <span aria-hidden className="px-1 text-border">/</span> <span className="text-foreground">{activeLabel}</span></p>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={onRefresh} disabled={refreshing} aria-label={refreshing ? 'Refreshing data' : 'Refresh data'}>
                <RefreshCw className={cn('size-3.5', refreshing && 'animate-spin')} aria-hidden />
                <span className="hidden sm:inline">{refreshing ? 'Refreshing…' : 'Refresh data'}</span>
              </Button>
              <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
                <SheetTrigger className={cn(buttonVariants({ variant: 'outline', size: 'icon' }))}>
                  <Menu aria-hidden />
                  <span className="sr-only">Open operations menu</span>
                </SheetTrigger>
                <SheetContent side="left" className="w-80 overflow-y-auto bg-sidebar text-sidebar-foreground">
                  <SheetHeader>
                    <SheetTitle className="text-sidebar-foreground">Operations</SheetTitle>
                  </SheetHeader>
                  <div className="flex flex-1 flex-col gap-6 px-4 pb-6">
                    {nav}
                    {footer}
                  </div>
                </SheetContent>
              </Sheet>
            </div>
          </div>
          {signOutError && <p role="alert" className="px-4 pt-3 text-sm text-destructive md:px-6">{signOutError}</p>}
          <WorkspaceHeader eyebrow={eyebrow} title={title} description={description} />
          <div className="flex flex-col gap-6 px-4 py-6 md:px-6">{children}</div>
        </div>
      </div>
    </div>
  );
}
