import {
  Activity,
  BarChart3,
  Bell,
  Bot,
  Briefcase,
  Building2,
  Database,
  FileSpreadsheet,
  FileText,
  GraduationCap,
  Inbox,
  KeyRound,
  LayoutDashboard,
  LifeBuoy,
  ListChecks,
  ScrollText,
  School,
  Send,
  ShieldCheck,
  Users,
  type LucideIcon,
} from 'lucide-react'
import type { Permission } from './api/permissions'

export interface NavItem {
  href: string
  label: string
  icon: LucideIcon
  perm?: Permission
  keywords?: string
}
export interface NavGroup {
  label: string
  items: NavItem[]
}

export const NAV: NavGroup[] = [
  {
    label: 'Overview',
    items: [
      { href: '/', label: 'Command centre', icon: LayoutDashboard, perm: 'analytics.read', keywords: 'dashboard executive home' },
      { href: '/workspace', label: 'My workspace', icon: ListChecks, keywords: 'tasks pins personal assigned' },
    ],
  },
  {
    label: 'Community',
    items: [
      { href: '/users', label: 'Users', icon: Users, perm: 'users.read', keywords: 'accounts students people' },
      { href: '/organisations', label: 'Host organisations', icon: Building2, perm: 'entities.read', keywords: 'hosts companies verification' },
      { href: '/institutions', label: 'Institutions', icon: School, perm: 'entities.read', keywords: 'universities colleges' },
    ],
  },
  {
    label: 'Operations',
    items: [
      { href: '/placements', label: 'Placements', icon: Briefcase, perm: 'placements.read', keywords: 'opportunities listings' },
      { href: '/placement-requests', label: 'Placement requests', icon: Inbox, perm: 'placements.read', keywords: 'review queue host submissions' },
      { href: '/applications', label: 'Applications', icon: FileText, perm: 'applications.read', keywords: 'students activity' },
      { href: '/services', label: 'Academic services', icon: GraduationCap, perm: 'services.read', keywords: 'coursework dissertation proposal report' },
      { href: '/support', label: 'Support cases', icon: LifeBuoy, perm: 'support.read', keywords: 'tickets complaints' },
    ],
  },
  {
    label: 'Platform',
    items: [
      { href: '/content', label: 'Content & config', icon: ScrollText, perm: 'content.read', keywords: 'pages faq policies settings templates' },
      { href: '/communications', label: 'Communications', icon: Send, perm: 'comms.read', keywords: 'notifications email campaigns' },
      { href: '/automations', label: 'Automations', icon: Bot, perm: 'health.read', keywords: 'rules workflows' },
    ],
  },
  {
    label: 'Intelligence',
    items: [
      { href: '/analytics', label: 'Analytics', icon: BarChart3, perm: 'analytics.read', keywords: 'bi trends growth retention' },
      { href: '/reports', label: 'Report studio', icon: FileSpreadsheet, perm: 'reports.export', keywords: 'export csv' },
    ],
  },
  {
    label: 'Governance',
    items: [
      { href: '/access', label: 'Access & roles', icon: KeyRound, perm: 'access.read', keywords: 'rbac permissions admins sessions approvals' },
      { href: '/audit', label: 'Security & audit', icon: ShieldCheck, perm: 'audit.read', keywords: 'logs events incidents' },
      { href: '/health', label: 'Platform health', icon: Activity, perm: 'health.read', keywords: 'status uptime jobs errors' },
      { href: '/data', label: 'Data governance', icon: Database, perm: 'data.read', keywords: 'import duplicates retention quality' },
    ],
  },
]

export const NAV_FLAT = NAV.flatMap((g) => g.items.map((i) => ({ ...i, group: g.label })))
export const NOTIFY_ICON = Bell

export function titleFor(pathname: string) {
  const exact = NAV_FLAT.find((n) => n.href === pathname)
  if (exact) return exact
  return NAV_FLAT.filter((n) => n.href !== '/').find((n) => pathname.startsWith(n.href))
}
