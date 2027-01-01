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
      { href: '/admin', label: 'Command centre', icon: LayoutDashboard, perm: 'analytics.read', keywords: 'dashboard executive home' },
      { href: '/admin/workspace', label: 'My workspace', icon: ListChecks, keywords: 'tasks pins personal assigned' },
    ],
  },
  {
    label: 'Community',
    items: [
      { href: '/admin/users', label: 'Users', icon: Users, perm: 'users.read', keywords: 'accounts students people' },
      { href: '/admin/organisations', label: 'Host organisations', icon: Building2, perm: 'entities.read', keywords: 'hosts companies verification' },
      { href: '/admin/institutions', label: 'Institutions', icon: School, perm: 'entities.read', keywords: 'universities colleges' },
    ],
  },
  {
    label: 'Operations',
    items: [
      { href: '/admin/placements', label: 'Placements', icon: Briefcase, perm: 'placements.read', keywords: 'opportunities listings' },
      { href: '/admin/placement-requests', label: 'Placement requests', icon: Inbox, perm: 'placements.read', keywords: 'review queue host submissions' },
      { href: '/admin/applications', label: 'Applications', icon: FileText, perm: 'applications.read', keywords: 'students activity' },
      { href: '/admin/services', label: 'Academic services', icon: GraduationCap, perm: 'services.read', keywords: 'coursework dissertation proposal report' },
      { href: '/admin/support', label: 'Support cases', icon: LifeBuoy, perm: 'support.read', keywords: 'tickets complaints' },
    ],
  },
  {
    label: 'Platform',
    items: [
      { href: '/admin/website', label: 'Website content', icon: ScrollText, perm: 'content.read', keywords: 'cms pages sections features announcements navigation footer media' },
      { href: '/admin/legal', label: 'Legal & policies', icon: ScrollText, perm: 'content.read', keywords: 'terms privacy cookie acceptable use policy versions acceptance' },
      { href: '/admin/content', label: 'Content & config', icon: ScrollText, perm: 'content.read', keywords: 'pages faq policies settings templates' },
      { href: '/admin/communications', label: 'Communications', icon: Send, perm: 'comms.read', keywords: 'notifications email campaigns' },
      { href: '/admin/automations', label: 'Automations', icon: Bot, perm: 'health.read', keywords: 'rules workflows' },
    ],
  },
  {
    label: 'Intelligence',
    items: [
      { href: '/admin/analytics', label: 'Analytics', icon: BarChart3, perm: 'analytics.read', keywords: 'bi trends growth retention' },
      { href: '/admin/reports', label: 'Report studio', icon: FileSpreadsheet, perm: 'reports.export', keywords: 'export csv' },
    ],
  },
  {
    label: 'Governance',
    items: [
      { href: '/admin/access', label: 'Access & roles', icon: KeyRound, perm: 'access.read', keywords: 'rbac permissions admins sessions approvals' },
      { href: '/admin/audit', label: 'Security & audit', icon: ShieldCheck, perm: 'audit.read', keywords: 'logs events incidents' },
      { href: '/admin/health', label: 'Platform health', icon: Activity, perm: 'health.read', keywords: 'status uptime jobs errors' },
      { href: '/admin/data', label: 'Data governance', icon: Database, perm: 'data.read', keywords: 'import duplicates retention quality' },
    ],
  },
]

export const NAV_FLAT = NAV.flatMap((g) => g.items.map((i) => ({ ...i, group: g.label })))
export const NOTIFY_ICON = Bell

export function titleFor(pathname: string) {
  const exact = NAV_FLAT.find((n) => n.href === pathname)
  if (exact) return exact
  return NAV_FLAT.filter((n) => n.href !== '/admin').find((n) => pathname.startsWith(n.href))
}
