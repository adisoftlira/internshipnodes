import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { setActorProfile } from '../api/client'
import { can, type Permission } from '../api/permissions'
import type { Admin, Role } from '../api/types'
import { useAuth } from '../../lib/AuthContext'

export interface Pin { href: string; label: string; kind: string }
export interface Task { id: string; text: string; done: boolean; createdAt: string }
export interface SavedView { id: string; label: string; href: string }
export interface Prefs {
  density: 'comfortable' | 'compact'
  sidebarCollapsed: boolean
  dashboardRange: '7' | '30' | '90'
  hiddenWidgets: string[]
  notify: { email: boolean; inApp: boolean; digest: boolean; critical: boolean }
}

interface Workspace {
  pins: Pin[]
  recents: Pin[]
  tasks: Task[]
  views: SavedView[]
  prefs: Prefs
}

const DEFAULT_WS: Workspace = {
  pins: [], recents: [], tasks: [], views: [],
  prefs: { density: 'comfortable', sidebarCollapsed: false, dashboardRange: '30', hiddenWidgets: [], notify: { email: true, inApp: true, digest: false, critical: true } },
}

interface SessionCtx {
  admin: Admin
  switchAdmin: (id: string) => void
  can: (p: Permission) => boolean
  ws: Workspace
  update: (fn: (w: Workspace) => Workspace) => void
  togglePin: (p: Pin) => void
  isPinned: (href: string) => boolean
  visit: (p: Pin) => void
}

const Ctx = createContext<SessionCtx | null>(null)
const wsKey = (id: string) => `internshipnodes.admin.ws.${id}`

function loadWs(id: string): Workspace {
  try {
    const raw = localStorage.getItem(wsKey(id))
    if (!raw) return DEFAULT_WS
    const parsed = JSON.parse(raw) as Partial<Workspace>
    return { ...DEFAULT_WS, ...parsed, prefs: { ...DEFAULT_WS.prefs, ...parsed.prefs, notify: { ...DEFAULT_WS.prefs.notify, ...parsed.prefs?.notify } } }
  } catch {
    return DEFAULT_WS
  }
}

/**
 * The session is the real signed-in InternshipNode administrator. There is no
 * identity switcher: the backend enforces the account's actual role.
 */
export function SessionProvider({ children }: { children: ReactNode }) {
  const { user, profile } = useAuth()
  const admin: Admin = useMemo(() => ({
    id: user?.id ?? 'anonymous',
    version: 1,
    name: profile?.displayName || user?.email || 'Administrator',
    email: user?.email ?? '',
    role: 'platform_admin' as Role,
    status: profile ? (profile.status === 'active' ? 'active' : 'suspended') : 'active',
    mfa: false,
    lastSeenAt: new Date().toISOString(),
    sessions: [],
  }), [user?.id, user?.email, profile?.displayName, profile?.status])

  useEffect(() => {
    setActorProfile({ id: admin.id, name: admin.name, email: admin.email, role: admin.role })
  }, [admin.id, admin.name, admin.email, admin.role])

  const [ws, setWs] = useState<Workspace>(() => loadWs(admin.id))
  useEffect(() => { setWs(loadWs(admin.id)) }, [admin.id])

  const update = useCallback((fn: (w: Workspace) => Workspace) => {
    setWs((prev) => {
      const next = fn(prev)
      try { localStorage.setItem(wsKey(admin.id), JSON.stringify(next)) } catch { /* storage unavailable */ }
      return next
    })
  }, [admin.id])

  const value = useMemo<SessionCtx>(() => ({
    admin,
    switchAdmin: () => undefined,
    can: (p) => admin.status === 'active' && can(admin.role, p),
    ws,
    update,
    togglePin: (p) => update((w) => ({ ...w, pins: w.pins.some((x) => x.href === p.href) ? w.pins.filter((x) => x.href !== p.href) : [p, ...w.pins].slice(0, 20) })),
    isPinned: (href) => ws.pins.some((p) => p.href === href),
    visit: (p) => update((w) => ({ ...w, recents: [p, ...w.recents.filter((x) => x.href !== p.href)].slice(0, 12) })),
  }), [admin, ws, update])

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useSession() {
  const c = useContext(Ctx)
  if (!c) throw new Error('useSession must be used within SessionProvider')
  return c
}
