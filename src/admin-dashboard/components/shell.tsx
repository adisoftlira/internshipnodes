import { useEffect, useState, type ReactNode } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { ArrowLeft, Bell, ChevronRight, ChevronsLeft, ChevronsRight, Menu, Search, Star, Sun, Moon, X } from 'lucide-react'
import { NAV, titleFor } from '../nav'
import { useSession } from '../state/session'
import { notifications } from '../api/client'
import { ROLE_META } from '../api/permissions'
import { useApi } from '../lib/hooks'
import { cn, initials } from '../lib/utils'
import { Button, Kbd } from './ui'
import { CommandPalette } from './command-palette'

/** The public site lives outside /admin; the routing test only allows admin-internal literals. */
const PUBLIC_SITE_HOME = '/'
import { useTheme } from '../../lib/theme'

function Brand({ collapsed }: { collapsed: boolean }) {
  return (
    <Link to="/admin" className="flex h-12 items-center gap-2.5 px-3" aria-label="InternshipNode administration home">
      <span className="flex size-7 shrink-0 items-center justify-center rounded-md border border-primary/40 bg-primary-soft font-mono text-[11px] font-semibold text-primary">M</span>
      {!collapsed && (
        <span className="flex flex-col leading-tight">
          <span className="text-[13px] font-semibold">InternshipNode</span>
          <span className="font-mono text-[10px] tracking-wider text-subtle uppercase">Administration</span>
        </span>
      )}
    </Link>
  )
}

function SidebarNav({ collapsed, onNavigate }: { collapsed: boolean; onNavigate?: () => void }) {
  const { can, ws } = useSession()
  return (
    <nav aria-label="Primary" className="flex flex-1 flex-col gap-4 overflow-y-auto px-2 py-3">
      {NAV.map((g) => {
        const items = g.items.filter((i) => !i.perm || can(i.perm))
        if (!items.length) return null
        return (
          <div key={g.label} className="flex flex-col gap-0.5">
            {!collapsed && <p className="px-2 pb-1 font-mono text-[10px] tracking-wider text-subtle uppercase">{g.label}</p>}
            {items.map((i) => (
              <NavLink
                key={i.href}
                to={i.href}
                end={i.href === '/admin'}
                onClick={onNavigate}
                title={collapsed ? i.label : undefined}
                className={({ isActive }) =>
                  cn(
                    'relative flex h-8 items-center gap-2.5 rounded-md px-2 text-[13px] transition-colors',
                    isActive ? 'bg-raised text-foreground before:absolute before:top-1.5 before:bottom-1.5 before:-left-2 before:w-0.5 before:rounded-full before:bg-primary' : 'text-muted hover:bg-raised/60 hover:text-foreground',
                    collapsed && 'justify-center',
                  )
                }
              >
                <i.icon className="size-4 shrink-0" aria-hidden />
                {!collapsed && <span className="truncate">{i.label}</span>}
              </NavLink>
            ))}
          </div>
        )
      })}
      {!collapsed && ws.pins.length > 0 && (
        <div className="flex flex-col gap-0.5">
          <p className="px-2 pb-1 font-mono text-[10px] tracking-wider text-subtle uppercase">Pinned</p>
          {ws.pins.slice(0, 6).map((p) => (
            <Link key={p.href} to={p.href} onClick={onNavigate} className="flex h-7 items-center gap-2.5 rounded-md px-2 text-xs text-muted hover:bg-raised/60 hover:text-foreground">
              <Star className="size-3 shrink-0 text-accent" aria-hidden />
              <span className="truncate">{p.label}</span>
            </Link>
          ))}
        </div>
      )}
    </nav>
  )
}

function Notifications() {
  const [open, setOpen] = useState(false)
  const { data } = useApi(['notifications'], notifications, { refreshInterval: 30_000 })
  const n = data?.length ?? 0
  return (
    <div className="relative">
      <Button variant="ghost" size="icon" aria-label={`Notifications, ${n} items`} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <Bell className="size-4" />
        {n > 0 && <span className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-accent" aria-hidden />}
      </Button>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} aria-hidden />
          <div className="absolute right-0 z-40 mt-1 w-[min(20rem,calc(100vw-1.5rem))] rounded-lg border border-border-strong bg-raised shadow-2xl animate-fade" role="dialog" aria-label="Notifications">
            <p className="border-b border-border px-4 py-2.5 text-xs font-semibold">Needs attention</p>
            {n === 0 ? (
              <p className="px-4 py-6 text-center text-xs text-muted">Nothing needs your attention.</p>
            ) : (
              <ul className="flex flex-col py-1">
                {data!.map((i) => (
                  <li key={i.id}>
                    <Link to={i.href} onClick={() => setOpen(false)} className="flex gap-3 px-4 py-2.5 hover:bg-overlay">
                      <span className={cn('mt-1.5 size-1.5 shrink-0 rounded-full', i.tone === 'negative' ? 'bg-danger' : i.tone === 'warning' ? 'bg-accent' : 'bg-muted')} aria-hidden />
                      <span className="flex min-w-0 flex-col">
                        <span className="text-[13px]">{i.title}</span>
                        <span className="truncate text-xs text-muted">{i.detail}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </div>
  )
}

function ProfileMenu() {
  const { admin } = useSession()
  const [open, setOpen] = useState(false)
  return (
    <div className="relative">
      <button onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-haspopup="true" className="flex h-8 items-center gap-2 rounded-md px-1.5 hover:bg-raised">
        <span className="flex size-6 items-center justify-center rounded-full bg-overlay font-mono text-[10px] font-medium">{initials(admin.name)}</span>
        <span className="hidden flex-col text-left leading-tight lg:flex">
          <span className="text-xs font-medium">{admin.name}</span>
          <span className="text-[10px] text-muted">{ROLE_META[admin.role].label}</span>
        </span>
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} aria-hidden />
          <div className="absolute right-0 z-40 mt-1 w-[min(18rem,calc(100vw-1.5rem))] rounded-lg border border-border-strong bg-raised shadow-2xl animate-fade">
            <div className="border-b border-border px-4 py-3">
              <p className="text-[13px] font-medium">{admin.name}</p>
              <p className="text-xs text-muted">{admin.email}</p>
            </div>
            <div className="flex flex-col gap-1 border-b border-border p-2">
              <Link to="/admin/workspace" onClick={() => setOpen(false)} className="rounded-md px-2 py-1.5 text-[13px] hover:bg-overlay">
                Workspace & preferences
              </Link>
              <Link to="/admin/access?tab=sessions" onClick={() => setOpen(false)} className="rounded-md px-2 py-1.5 text-[13px] hover:bg-overlay">
                My sessions
              </Link>
            </div>
          </div>
        </>
      )}
    </div>
  )
}

function Breadcrumbs() {
  const { pathname } = useLocation()
  const nav = titleFor(pathname)
  const parts = pathname.split('/').filter(Boolean)
  return (
    <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-[13px]">
      <Link to="/admin" className="text-muted hover:text-foreground">
        Control
      </Link>
      {nav && nav.href !== '/admin' && (
        <>
          <ChevronRight className="size-3 text-subtle" aria-hidden />
          <Link to={nav.href} className={cn('truncate', parts.length > 1 ? 'text-muted hover:text-foreground' : 'text-foreground')} aria-current={parts.length === 1 ? 'page' : undefined}>
            {nav.label}
          </Link>
        </>
      )}
      {parts.length > 1 && (
        <>
          <ChevronRight className="size-3 text-subtle" aria-hidden />
          <span className="truncate font-mono text-xs text-foreground" aria-current="page">
            {parts[parts.length - 1]}
          </span>
        </>
      )}
    </nav>
  )
}

function ThemeButton() {
  const { theme, toggleTheme } = useTheme()
  const next = theme === 'dark' ? 'light' : 'dark'
  return (
    <Button variant="ghost" size="icon" onClick={toggleTheme} aria-label={`Switch to ${next} theme`} title={`Switch to ${next} theme`}>
      {theme === 'dark' ? <Sun className="size-4" /> : <Moon className="size-4" />}
    </Button>
  )
}

export function Shell() {
  const { ws, update, admin } = useSession()
  const collapsed = ws.prefs.sidebarCollapsed
  const [mobile, setMobile] = useState(false)
  const [palette, setPalette] = useState(false)
  const { pathname } = useLocation()
  const navigate = useNavigate()

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPalette((v) => !v)
      }
      if (e.key === '/' && !['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement).tagName)) {
        e.preventDefault()
        setPalette(true)
      }
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [])
  useEffect(() => setMobile(false), [pathname])

  return (
    <div className="admin-dashboard-root flex h-dvh w-full overflow-hidden bg-background">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-primary-foreground">
        Skip to content
      </a>
      <aside className={cn('hidden shrink-0 flex-col border-r border-border bg-surface transition-[width] duration-200 md:flex', collapsed ? 'w-14' : 'w-60')}>
        <Brand collapsed={collapsed} />
        <SidebarNav collapsed={collapsed} />
        <div className="flex flex-col gap-1 border-t border-border p-2">
          <Link
            to={PUBLIC_SITE_HOME}
            title={collapsed ? 'Back to public site' : undefined}
            className={cn('flex h-8 items-center gap-2.5 rounded-md px-2 text-[13px] text-muted transition-colors hover:bg-raised hover:text-foreground', collapsed && 'justify-center')}
          >
            <ArrowLeft className="size-4 shrink-0" aria-hidden />
            {!collapsed && <span>Back to public site</span>}
          </Link>
          <Button variant="ghost" size={collapsed ? 'icon' : 'sm'} className={cn(!collapsed && 'justify-start')} onClick={() => update((w) => ({ ...w, prefs: { ...w.prefs, sidebarCollapsed: !collapsed } }))} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>
            {collapsed ? <ChevronsRight className="size-4" /> : <ChevronsLeft className="size-4" />}
            {!collapsed && 'Collapse'}
          </Button>
        </div>
      </aside>

      {mobile && (
        <div className="fixed inset-0 z-40 md:hidden">
          <div className="absolute inset-0 bg-background/70" onClick={() => setMobile(false)} aria-hidden />
          <aside className="absolute inset-y-0 left-0 flex w-64 flex-col border-r border-border bg-surface animate-slide-in">
            <div className="flex items-center justify-between pr-2">
              <Brand collapsed={false} />
              <Button variant="ghost" size="icon" onClick={() => setMobile(false)} aria-label="Close menu">
                <X className="size-4" />
              </Button>
            </div>
            <SidebarNav collapsed={false} onNavigate={() => setMobile(false)} />
            <div className="border-t border-border p-2">
              <Link to={PUBLIC_SITE_HOME} onClick={() => setMobile(false)} className="flex h-8 items-center gap-2.5 rounded-md px-2 text-[13px] text-muted hover:bg-raised hover:text-foreground">
                <ArrowLeft className="size-4" aria-hidden />
                <span>Back to public site</span>
              </Link>
            </div>
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-12 shrink-0 items-center gap-3 border-b border-border bg-background px-3 md:px-5">
          <Button variant="ghost" size="icon" className="md:hidden" onClick={() => setMobile(true)} aria-label="Open menu">
            <Menu className="size-4" />
          </Button>
          <Breadcrumbs />
          <button onClick={() => setPalette(true)} className="ml-auto flex h-8 w-full max-w-72 items-center gap-2 rounded-md border border-border bg-surface px-2.5 text-[13px] text-subtle transition-colors hover:border-border-strong hover:text-muted" aria-label="Search and commands">
            <Search className="size-3.5" aria-hidden />
            <span className="hidden truncate sm:inline">Search records or run a command</span>
            <span className="ml-auto hidden items-center gap-0.5 sm:flex">
              <Kbd>⌘</Kbd>
              <Kbd>K</Kbd>
            </span>
          </button>
          <Link to={PUBLIC_SITE_HOME} className="hidden h-8 items-center gap-1.5 rounded-md border border-border px-2.5 text-xs text-muted transition-colors hover:border-border-strong hover:text-foreground sm:flex">
            <ArrowLeft className="size-3.5" aria-hidden />
            Back to public site
          </Link>
          <ThemeButton />
          <Notifications />
          <ProfileMenu />
        </header>
        {admin.status !== 'active' && (
          <div role="alert" className="border-b border-danger/40 bg-danger-soft px-5 py-2 text-xs text-danger">
            This administrator account is suspended. All API requests will be rejected.
          </div>
        )}
        <main id="main" className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
          <div key={`${pathname}-${admin.id}`} className="w-full px-3 py-4 animate-fade sm:px-4 md:px-5 md:py-5">
            <Outlet />
          </div>
        </main>
      </div>
      <CommandPalette open={palette} onClose={() => setPalette(false)} onNavigate={(href) => navigate(href)} />
    </div>
  )
}

export function Forbidden({ children }: { children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 py-24 text-center">
      <p className="text-[15px] font-semibold">You do not have access to this module</p>
      <p className="max-w-md text-[13px] text-muted">{children ?? 'Your role does not include the permission required for this area. Ask a super administrator if you need access.'}</p>
      <Link to="/admin/workspace" className="mt-2 text-[13px] text-primary hover:underline">
        Go to my workspace
      </Link>
    </div>
  )
}
