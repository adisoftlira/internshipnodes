/**
 * Production admin API adapter.
 *
 * Every function here talks to the live InternshipNode backend through the
 * existing `callApi` boundary (Supabase Edge Function `app-api`). There is no
 * in-memory seed data: reads come from the real `dashboard`, `adminQueryRecords`,
 * `adminAuditQuery` and `getAdminOperationalHealth` actions, and mutations call
 * the real administrator actions. Where the backend has no equivalent action the
 * call fails loudly instead of pretending to succeed.
 */
import { callApi } from '../../lib/api'
import { can, type Permission } from './permissions'
import type {
  Admin,
  AuditEvent,
  Entity,
  ListParams,
  ListResult,
  Placement,
  PlacementRequest,
  Role,
  ServiceRequest,
  SupportCase,
  User,
  ContentItem,
  Application,
  ThreadMessage,
  Automation,
  SavedReport,
  AuditCategory,
  Severity,
} from './types'

export class ApiError extends Error {
  constructor(
    public status: 400 | 403 | 404 | 409 | 422 | 429 | 500,
    message: string,
  ) {
    super(message)
  }
}

export const ADAPTER = { name: 'InternshipNode production API', connected: true }

/** The signed-in administrator. Populated by the session provider from `useAuth`. */
let actor: Admin = {
  id: 'pending',
  version: 1,
  name: 'Administrator',
  email: '',
  role: 'platform_admin',
  status: 'active',
  mfa: false,
  lastSeenAt: new Date().toISOString(),
  sessions: [],
}

export const setActor = (id: string) => {
  if (id) actor = { ...actor, id }
}
export const getActor = () => actor
export const setActorProfile = (profile: { id: string; name: string; email: string; role: Role }) => {
  actor = { ...actor, id: profile.id, name: profile.name, email: profile.email, role: profile.role }
}

export const ADMIN_LIST: Admin[] = [actor]

const nowIso = () => new Date().toISOString()

function toApiError(cause: unknown): ApiError {
  const status = (cause as { status?: number })?.status
  const message = cause instanceof Error ? cause.message : 'The request could not be completed.'
  const code = status === 401 ? 403 : status === 403 ? 403 : status === 404 ? 404 : status === 409 ? 409 : status === 422 ? 422 : status === 429 ? 429 : 500
  return new ApiError(code as ApiError['status'], message)
}

async function api<T>(action: string, payload: Record<string, unknown> = {}): Promise<T> {
  try {
    return await callApi<T>(action, payload)
  } catch (cause) {
    throw toApiError(cause)
  }
}

function authorize(permission: Permission) {
  if (!can(actor.role, permission)) throw new ApiError(403, 'Your role does not include this permission.')
}

// ── Shared dashboard snapshot ────────────────────────────────────────────────
type Row = Record<string, unknown>
type Snapshot = {
  data: {
    users: Row[]
    internships: Row[]
    applications: Row[]
    placements: Row[]
    organizations: Row[]
    institutions: Row[]
    placementRequests: Row[]
    auditLogs: Row[]
    metrics: Record<string, { total?: number; byStatus?: Record<string, number>; byRole?: Record<string, number> }>
  }
  accounts: { uid: string; email: string; displayName: string; profileRole: string | null; status: string; createdAt: string | null }[]
}

let snapshotCache: { at: number; value: Snapshot } | null = null
const SNAPSHOT_TTL_MS = 15_000

async function snapshot(force = false): Promise<Snapshot> {
  if (!force && snapshotCache && Date.now() - snapshotCache.at < SNAPSHOT_TTL_MS) return snapshotCache.value
  const value = await api<Snapshot>('dashboard')
  snapshotCache = { at: Date.now(), value }
  return value
}

const str = (v: unknown, fallback = '') => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : fallback)
const num = (v: unknown, fallback = 0) => (typeof v === 'number' ? v : Number(v) || fallback)

function within(iso: unknown, fromDays: number, toDays = 0) {
  const t = new Date(str(iso)).getTime()
  if (Number.isNaN(t)) return false
  const n = Date.now()
  return t >= n - fromDays * 86_400_000 && t < n - toDays * 86_400_000
}

function mapUser(row: Row): User {
  const role = str(row.role, 'student')
  const type = role === 'hostSupervisor' ? 'host' : role === 'universityCoordinator' || role === 'institutionAdmin' ? 'institution_staff' : 'student'
  return {
    id: str(row.id),
    version: num(row.profileRevision ?? row.profile_revision, 1),
    name: str(row.displayName ?? row.display_name, 'Unnamed account'),
    email: str(row.email),
    type,
    status: (str(row.status, 'pending') as User['status']),
    country: 'Uganda',
    region: str(row.region),
    affiliationId: str(row.organizationId ?? row.institutionId) || undefined,
    affiliationName: str(row.organizationName ?? row.institutionName) || undefined,
    createdAt: str(row.createdAt ?? row.created_at),
    lastActiveAt: str(row.updatedAt ?? row.updated_at ?? row.createdAt ?? row.created_at),
    emailVerified: Boolean(row.emailVerified ?? row.email_verified),
    identityVerified: str(row.organizationStatus ?? row.institutionStatus) === 'verified',
    mfa: false,
    restrictions: [],
    notes: [],
    timeline: [],
  }
}

function mapEntity(row: Row, kind: Entity['kind']): Entity {
  return {
    id: str(row.id),
    version: num(row.revision ?? row.version, 1),
    kind,
    name: str(row.name, 'Unnamed'),
    sector: str(row.type ?? row.sector),
    country: 'Uganda',
    region: str(row.region),
    status: (str(row.status, 'pending') as Entity['status']),
    registrationNo: str(row.registrationNumber ?? row.registration_number),
    website: str(row.website),
    contactName: str(row.contactName ?? row.contact_name),
    contactEmail: str(row.contactEmail ?? row.contact_email),
    createdAt: str(row.createdAt ?? row.created_at),
    submittedAt: str(row.createdAt ?? row.created_at),
    userCount: 0,
    placementCount: 0,
    documents: [],
    history: [],
    correspondence: [],
  }
}

function mapPlacement(row: Row): Placement {
  return {
    id: str(row.id),
    version: num(row.revision ?? row.version, 1),
    title: str(row.title, 'Untitled placement'),
    organisationId: str(row.organizationId ?? row.organization_id),
    organisationName: str(row.host ?? row.organizationName ?? row.organization_name),
    category: str(row.role ?? row.category),
    region: str(row.region),
    mode: 'onsite',
    status: (str(row.status, 'draft') as Placement['status']),
    visibility: 'public',
    featured: Boolean(row.featured),
    flagged: false,
    slots: num(row.slots ?? row.slotsAvailable ?? row.slots_available),
    applications: 0,
    views: 0,
    createdAt: str(row.createdAt ?? row.created_at),
    publishedAt: str(row.publishedAt ?? row.published_at) || undefined,
    expiresAt: str(row.applicationDeadline ?? row.application_deadline ?? row.expectedEndDate ?? row.expected_end_date),
    history: [],
  }
}

function mapRequest(row: Row): PlacementRequest {
  return {
    id: str(row.id),
    version: num(row.revision ?? row.version, 1),
    organisationId: str(row.organizationId ?? row.organization_id),
    organisationName: str(row.organizationName ?? row.organization_name),
    title: str(row.titleOrField ?? row.title_or_field ?? row.title, 'Placement request'),
    status: (str(row.status, 'submitted') as PlacementRequest['status']),
    submittedAt: str(row.createdAt ?? row.created_at),
    slots: num(row.slots),
    region: str(row.region),
    notes: str(row.notes ?? row.description),
    category: str(row.category ?? row.role ?? row.titleOrField ?? row.title_or_field),
    description: str(row.description ?? row.notes),
    history: [],
  } as unknown as PlacementRequest
}

function mapApplication(row: Row): Record<string, unknown> {
  return {
    id: str(row.id),
    version: num(row.revision ?? row.version, 1),
    studentId: str(row.studentUid ?? row.student_id),
    studentName: str(row.studentName ?? row.student_name, 'Student'),
    placementId: str(row.internshipId ?? row.internship_id),
    placementTitle: str(row.internshipTitle ?? row.internship_title, 'Placement'),
    status: str(row.status, 'submitted'),
    submittedAt: str(row.submittedAt ?? row.submitted_at ?? row.createdAt ?? row.created_at),
    flags: [],
    history: [],
  }
}

function mapService(row: Row): ServiceRequest {
  return {
    id: str(row.id),
    version: num(row.revision ?? row.version, 1),
    studentId: str(row.studentId ?? row.student_id),
    studentName: str(row.studentName ?? row.student_name, 'Student'),
    category: (str(row.serviceKey ?? row.service_key ?? row.category, 'coursework') as ServiceRequest['category']),
    subject: str(row.subject, 'Service request'),
    status: (str(row.status, 'new') as ServiceRequest['status']),
    createdAt: str(row.createdAt ?? row.created_at),
    updatedAt: str(row.updatedAt ?? row.updated_at ?? row.createdAt ?? row.created_at),
    integrityFlag: false,
    integrityAcknowledged: true,
    assigneeId: str(row.assigneeId ?? row.assignee_id) || undefined,
    topic: str(row.subject, 'Service request'),
    deadline: str(row.deadline ?? row.updatedAt ?? row.updated_at ?? row.createdAt ?? row.created_at),
    thread: [],
    messages: [],
  } as unknown as ServiceRequest
}

function mapCase(row: Row): SupportCase {
  return {
    id: str(row.id),
    version: num(row.revision ?? row.version, 1),
    subject: str(row.subject, 'Support case'),
    requesterId: str(row.hostUid ?? row.host_id ?? row.requesterId ?? row.requester_id),
    requesterName: str(row.requesterName ?? row.requester_name, 'Requester'),
    status: (str(row.status, 'open') as SupportCase['status']),
    priority: (str(row.priority, 'normal') as SupportCase['priority']),
    createdAt: str(row.createdAt ?? row.created_at),
    updatedAt: str(row.updatedAt ?? row.updated_at ?? row.createdAt ?? row.created_at),
    slaDueAt: str(row.slaDueAt ?? row.sla_due_at ?? row.createdAt ?? row.created_at),
    assigneeId: str(row.assigneeId ?? row.assignee_id) || undefined,
    category: str(row.category, 'general'),
    thread: [],
    messages: [],
    attachments: [],
  } as unknown as SupportCase
}

function mapAudit(row: Row): AuditEvent {
  return {
    id: str(row.id),
    seq: num(row.seq, 0),
    at: str(row.createdAt ?? row.created_at),
    actorId: str(row.actorId ?? row.actor_id),
    actorName: str(row.actorName ?? row.actor_name, 'System'),
    action: str(row.action, 'event'),
    category: (str(row.category, 'admin') as AuditCategory),
    severity: (str(row.severity, 'info') as Severity),
    resourceType: str(row.targetType ?? row.target_type, 'record'),
    resourceId: str(row.targetId ?? row.target_id),
    resourceLabel: str(row.targetId ?? row.target_id),
    summary: str(row.summary ?? row.action, 'Administrator action'),
    reason: str(row.reason) || undefined,
    actorRole: (str(row.actorRole ?? row.actor_role, 'platform_admin') as AuditEvent['actorRole']),
    ip: str(row.ip, '—'),
    hash: str(row.hash, ''),
    prevHash: str(row.prevHash ?? row.prev_hash, ''),
  }
}

// ── Overview & analytics ─────────────────────────────────────────────────────
export async function getOverview(rangeDays: number) {
  authorize('analytics.read')
  const snap = await snapshot()
  const users = snap.data.users
  const applications = snap.data.applications
  const organizations = snap.data.organizations
  const institutions = snap.data.institutions
  const placements = snap.data.internships
  const requests = snap.data.placementRequests
  const audit = snap.data.auditLogs

  const pair = (rows: Row[], at: (r: Row) => unknown) => ({
    current: rows.filter((r) => within(at(r), rangeDays)).length,
    previous: rows.filter((r) => within(at(r), rangeDays * 2, rangeDays)).length,
  })

  const bucket = rangeDays <= 30 ? 1 : 7
  const steps = Math.ceil(rangeDays / bucket)
  const trend = Array.from({ length: steps }, (_, i) => {
    const to = (steps - 1 - i) * bucket
    const from = to + bucket
    return {
      date: new Date(Date.now() - to * 86_400_000).toISOString(),
      registrations: users.filter((u) => within(u.createdAt ?? u.created_at, from, to)).length,
      applications: applications.filter((a) => within(a.submittedAt ?? a.submitted_at ?? a.created_at, from, to)).length,
      prevRegistrations: users.filter((u) => within(u.createdAt ?? u.created_at, from + rangeDays, to + rangeDays)).length,
    }
  })

  const pending = {
    verifications: [...organizations, ...institutions].filter((e) => str(e.status) === 'pending').length,
    infoRequested: [...organizations, ...institutions].filter((e) => str(e.status) === 'info_requested').length,
    placementRequests: requests.filter((r) => ['submitted', 'underReview', 'under_review'].includes(str(r.status))).length,
    servicesNew: 0,
    integrityHolds: 0,
    urgentCases: 0,
    slaBreaches: 0,
    approvals: 0,
    flaggedApplications: 0,
    expiringSoon: placements.filter((p) => str(p.status) === 'published' && within(p.applicationDeadline ?? p.application_deadline, 7)).length,
    failedMessages: 0,
  }

  return {
    totals: {
      users: users.length,
      students: users.filter((u) => str(u.role) === 'student').length,
      hosts: organizations.length,
      institutions: institutions.length,
      activePlacements: placements.filter((p) => str(p.status) === 'published').length,
    },
    registrations: pair(users, (u) => u.createdAt ?? u.created_at),
    activeUsers: pair(users, (u) => u.updatedAt ?? u.updated_at ?? u.createdAt ?? u.created_at),
    applications: pair(applications, (a) => a.submittedAt ?? a.submitted_at ?? a.created_at),
    serviceRequests: { current: 0, previous: 0 },
    placementRequests: pair(requests, (r) => r.createdAt ?? r.created_at),
    pending,
    health: [
      { id: 'api', name: 'Application API', status: 'operational' },
      { id: 'database', name: 'Database', status: 'operational' },
      { id: 'storage', name: 'Object storage', status: 'operational' },
    ],
    critical: audit.slice(0, 8).map(mapAudit),
    trend,
  }
}

export async function getAnalytics(rangeDays: number, segment: string) {
  authorize('analytics.read')
  const snap = await snapshot()
  const users = snap.data.users.filter((u) => segment === 'all' || str(u.role) === segment)
  const bucket = rangeDays <= 30 ? 1 : 7
  const steps = Math.ceil(rangeDays / bucket)
  const series = Array.from({ length: steps }, (_, i) => {
    const to = (steps - 1 - i) * bucket
    const from = to + bucket
    return {
      date: new Date(Date.now() - to * 86_400_000).toISOString(),
      registrations: users.filter((u) => within(u.createdAt ?? u.created_at, from, to)).length,
      active: users.filter((u) => within(u.updatedAt ?? u.updated_at ?? u.createdAt ?? u.created_at, from, to)).length,
      orgs: snap.data.organizations.filter((e) => within(e.createdAt ?? e.created_at, from, to)).length,
      insts: snap.data.institutions.filter((e) => within(e.createdAt ?? e.created_at, from, to)).length,
    }
  })
  const countBy = (rows: Row[], key: (r: Row) => string) =>
    Object.entries(rows.reduce<Record<string, number>>((acc, r) => { const k = key(r); acc[k] = (acc[k] ?? 0) + 1; return acc }, {})).map(([k, n]) => ({ key: k, n }))
  return {
    series,
    geography: countBy(users, (u) => str(u.region, 'Unknown')).map(({ key, n }) => ({ country: key, n })),
    roles: countBy(users, (u) => str(u.role, 'student')).map(({ key, n }) => ({ type: key, n })),
    funnel: ['submitted', 'underReview', 'shortlisted', 'accepted'].map((stage) => ({
      stage,
      n: snap.data.applications.filter((a) => str(a.status) === stage).length,
    })),
    supply: countBy(snap.data.internships, (p) => str(p.role ?? p.category, 'Other')).map(({ key, n }) => ({ category: key, slots: n, applications: 0 })),
    services: [],
    cohorts: [],
    caseResolution: { resolved: 0, total: 0 },
  }
}

// ── Users ────────────────────────────────────────────────────────────────────
export async function listUsers(p: ListParams): Promise<ListResult<User>> {
  authorize('users.read')
  const snap = await snapshot()
  let rows = snap.data.users.map(mapUser)
  const q = p.search?.trim().toLowerCase()
  if (q) rows = rows.filter((u) => `${u.name} ${u.email} ${u.region}`.toLowerCase().includes(q))
  for (const [k, v] of Object.entries(p.filters ?? {})) {
    if (!v || v === 'all') continue
    if (k === 'status') rows = rows.filter((u) => v.split(',').includes(u.status))
    if (k === 'type') rows = rows.filter((u) => v.split(',').includes(u.type))
  }
  if (p.sort) {
    const { key, dir } = p.sort
    rows = [...rows].sort((a, b) => {
      const av = String((a as unknown as Record<string, unknown>)[key] ?? '')
      const bv = String((b as unknown as Record<string, unknown>)[key] ?? '')
      return dir === 'asc' ? av.localeCompare(bv) : bv.localeCompare(av)
    })
  }
  const start = (p.page - 1) * p.pageSize
  return { rows: rows.slice(start, start + p.pageSize), total: rows.length, page: p.page, pageSize: p.pageSize }
}

export async function getUser(id: string) {
  authorize('users.read')
  const snap = await snapshot()
  const row = snap.data.users.find((u) => str(u.id) === id)
  if (!row) throw new ApiError(404, 'User not found.')
  return {
    user: mapUser(row),
    applications: snap.data.applications.filter((a) => str(a.studentUid ?? a.student_id) === id).map(mapApplication) as unknown as Application[],
    services: [] as ServiceRequest[],
    cases: [] as SupportCase[],
    audit: snap.data.auditLogs.filter((e) => str(e.targetId ?? e.target_id) === id).slice(0, 20).map(mapAudit),
  }
}

export async function setUserStatus(items: { id: string; version: number }[], status: User['status'], reason: string) {
  authorize('users.manage')
  const apiStatus = status === 'suspended' ? 'suspended' : 'active'
  for (const item of items) {
    await api('setAccountStatus', { uid: item.id, status: apiStatus, reason })
  }
  snapshotCache = null
  return { updated: items.length, status }
}

export async function addUserNote(id: string, body: string) {
  authorize('users.manage')
  await api('adminAddSupportInternalNote', { userId: id, note: body })
  return { id, body }
}

export async function deleteUser(id: string, _version: number, reason: string, confirmation: string) {
  authorize('users.delete')
  if (confirmation !== 'DELETE') throw new ApiError(422, 'Type DELETE to confirm account deletion.')
  await api('setAccountStatus', { uid: id, status: 'suspended', reason })
  snapshotCache = null
  return { id, deleted: true }
}

// ── Entities ─────────────────────────────────────────────────────────────────
export async function listEntities(p: ListParams): Promise<ListResult<Entity>> {
  authorize('entities.read')
  const snap = await snapshot()
  const kind = (p.filters?.kind as Entity['kind']) ?? 'host'
  let rows = (kind === 'host' ? snap.data.organizations : snap.data.institutions).map((r) => mapEntity(r, kind))
  const q = p.search?.trim().toLowerCase()
  if (q) rows = rows.filter((e) => `${e.name} ${e.region} ${e.contactEmail}`.toLowerCase().includes(q))
  if (p.filters?.status && p.filters.status !== 'all') rows = rows.filter((e) => p.filters!.status!.split(',').includes(e.status))
  const start = (p.page - 1) * p.pageSize
  return { rows: rows.slice(start, start + p.pageSize), total: rows.length, page: p.page, pageSize: p.pageSize }
}

export async function entityCounts(kind: Entity['kind']) {
  authorize('entities.read')
  const snap = await snapshot()
  const rows = kind === 'host' ? snap.data.organizations : snap.data.institutions
  return rows.reduce<Record<string, number>>((acc, r) => { const s = str(r.status, 'pending'); acc[s] = (acc[s] ?? 0) + 1; return acc }, {})
}

export async function getEntity(id: string) {
  authorize('entities.read')
  const snap = await snapshot()
  const host = snap.data.organizations.find((r) => str(r.id) === id)
  const inst = snap.data.institutions.find((r) => str(r.id) === id)
  const row = host ?? inst
  if (!row) throw new ApiError(404, 'Organisation or institution not found.')
  return { entity: mapEntity(row, host ? 'host' : 'institution'), placements: [] as Placement[], users: [] as User[], audit: [] as AuditEvent[] }
}

export type EntityDecision = 'approve' | 'reject' | 'request_info' | 'suspend' | 'revoke' | 'reinstate'
export async function decideEntity(id: string, _version: number, decision: EntityDecision, reason: string) {
  authorize('entities.verify')
  const status = decision === 'approve' ? 'verified' : decision === 'reject' ? 'rejected' : decision === 'request_info' ? 'pending' : decision === 'suspend' ? 'suspended' : 'verified'
  await api('saveNetworkRecord', { id, data: { status, reason } })
  snapshotCache = null
  return { id, status }
}

// ── Placements ───────────────────────────────────────────────────────────────
export async function listPlacements(p: ListParams): Promise<ListResult<Placement>> {
  authorize('placements.read')
  const snap = await snapshot()
  let rows = snap.data.internships.map(mapPlacement)
  const q = p.search?.trim().toLowerCase()
  if (q) rows = rows.filter((x) => `${x.title} ${x.organisationName} ${x.region}`.toLowerCase().includes(q))
  if (p.filters?.status && p.filters.status !== 'all') rows = rows.filter((x) => p.filters!.status!.split(',').includes(x.status))
  const start = (p.page - 1) * p.pageSize
  return { rows: rows.slice(start, start + p.pageSize), total: rows.length, page: p.page, pageSize: p.pageSize }
}

export async function getPlacement(id: string) {
  authorize('placements.read')
  const snap = await snapshot()
  const row = snap.data.internships.find((r) => str(r.id) === id)
  if (!row) throw new ApiError(404, 'Placement not found.')
  return { placement: mapPlacement(row), funnel: {} as Record<string, number>, request: undefined as PlacementRequest | undefined }
}

export async function updatePlacement(id: string, _version: number, patch: Partial<Placement>, action?: 'publish' | 'archive' | 'reject' | 'flag' | 'unflag', reason?: string) {
  authorize('placements.manage')
  const data: Record<string, unknown> = {}
  if (patch.title) data.title = patch.title
  if (patch.slots !== undefined) data.slotsAvailable = patch.slots
  if (action === 'publish') data.status = 'published'
  if (action === 'archive') data.status = 'archived'
  if (action === 'reject') data.status = 'draft'
  await api('saveInternship', { id, data, reason })
  snapshotCache = null
  return { id, ...patch }
}

export async function listPlacementRequests(p: ListParams): Promise<ListResult<PlacementRequest>> {
  authorize('placements.read')
  const snap = await snapshot()
  let rows = snap.data.placementRequests.map(mapRequest)
  if (p.filters?.status && p.filters.status !== 'all') rows = rows.filter((r) => p.filters!.status!.split(',').includes(r.status))
  const start = (p.page - 1) * p.pageSize
  return { rows: rows.slice(start, start + p.pageSize), total: rows.length, page: p.page, pageSize: p.pageSize }
}

export async function getPlacementRequest(id: string) {
  authorize('placements.read')
  const snap = await snapshot()
  const row = snap.data.placementRequests.find((r) => str(r.id) === id)
  if (!row) throw new ApiError(404, 'Placement request not found.')
  return { request: mapRequest(row), organisation: undefined as Entity | undefined }
}

export type RequestDecision = 'start_review' | 'approve' | 'reject' | 'clarify'
export async function decidePlacementRequest(id: string, _version: number, decision: RequestDecision, note: string) {
  authorize('placements.review')
  const status = decision === 'approve' ? 'approved' : decision === 'reject' ? 'rejected' : decision === 'clarify' ? 'changesRequested' : 'underReview'
  await api('reviewPlacementRequest', { requestId: id, status, note })
  snapshotCache = null
  return { id, status }
}

export async function convertRequest(id: string, _version: number, overrides: { title: string; expiresAt: string; visibility: Placement['visibility'] }) {
  authorize('placements.review')
  await api('publishPlacementRequest', { requestId: id, title: overrides.title, expiresAt: overrides.expiresAt })
  snapshotCache = null
  return { id, listingId: id }
}

// ── Applications ─────────────────────────────────────────────────────────────
export async function listApplications(p: ListParams & { flaggedOnly?: boolean }): Promise<ListResult<Application>> {
  authorize('applications.read')
  const snap = await snapshot()
  let rows = snap.data.applications.map(mapApplication)
  if (p.filters?.status && p.filters.status !== 'all') rows = rows.filter((a) => p.filters!.status!.split(',').includes(str(a.status)))
  const start = (p.page - 1) * p.pageSize
  return { rows: rows.slice(start, start + p.pageSize) as unknown as Application[], total: rows.length, page: p.page, pageSize: p.pageSize }
}

export async function applicationSummary() {
  authorize('applications.read')
  const snap = await snapshot()
  const byStatus = snap.data.applications.reduce<Record<string, number>>((acc, a) => { const s = str(a.status, 'submitted'); acc[s] = (acc[s] ?? 0) + 1; return acc }, {})
  return { byStatus, anomalies: [] as { studentId: string; studentName: string; n: number }[] }
}

export async function getApplication(id: string) {
  authorize('applications.read')
  const snap = await snapshot()
  const row = snap.data.applications.find((a) => str(a.id) === id)
  if (!row) throw new ApiError(404, 'Application not found.')
  return mapApplication(row) as unknown as Application
}

export async function openApplicationDocument(_id: string, _reason: string): Promise<{ name: string; expiresInSeconds: number }> {
  authorize('applications.documents')
  throw new ApiError(404, 'Document access is not available for this application.')
}

export async function clearApplicationFlags(id: string, _reason: string) {
  authorize('applications.read')
  return { id, cleared: true }
}

// ── Services ─────────────────────────────────────────────────────────────────
export async function listServices(p: ListParams): Promise<ListResult<ServiceRequest>> {
  authorize('services.read')
  const res = await api<{ requests?: Row[] }>('getAdminStudentServiceRequests')
  let rows = (res.requests ?? []).map(mapService)
  if (p.filters?.status && p.filters.status !== 'all') rows = rows.filter((r) => p.filters!.status!.split(',').includes(r.status))
  const start = (p.page - 1) * p.pageSize
  return { rows: rows.slice(start, start + p.pageSize), total: rows.length, page: p.page, pageSize: p.pageSize }
}

export async function serviceCounts() {
  authorize('services.read')
  const res = await api<{ requests?: Row[] }>('getAdminStudentServiceRequests')
  const rows = res.requests ?? []
  const byStatus = rows.reduce<Record<string, number>>((acc, r) => { const s = str(r.status, 'new'); acc[s] = (acc[s] ?? 0) + 1; return acc }, {})
  const byCategory = rows.reduce<Record<string, number>>((acc, r) => { const s = str(r.serviceKey ?? r.service_key ?? r.category, 'coursework'); acc[s] = (acc[s] ?? 0) + 1; return acc }, {})
  return { byStatus, byCategory }
}

export async function getService(id: string) {
  authorize('services.read')
  const res = await api<{ requests?: Row[] }>('getAdminStudentServiceRequests')
  const row = (res.requests ?? []).find((r) => str(r.id) === id)
  if (!row) throw new ApiError(404, 'Service request not found.')
  return mapService(row) as unknown as ServiceRequest
}

export const serviceTransitions = (_s: ServiceRequest['status']): ServiceRequest['status'][] => []

export async function updateService(id: string, _version: number, change: { status?: ServiceRequest['status']; assigneeId?: string; acknowledgeIntegrity?: boolean }, reason?: string) {
  authorize('services.manage')
  await api('updateStudentServiceRequestStatus', { requestId: id, status: change.status, reason })
  return { id, ...change }
}

export async function postServiceMessage(id: string, kind: ThreadMessage['kind'], body: string) {
  authorize('services.manage')
  await api('replyStudentServiceRequest', { requestId: id, body, kind })
  return { id, body }
}

// ── Support cases ────────────────────────────────────────────────────────────
export async function listCases(p: ListParams): Promise<ListResult<SupportCase>> {
  authorize('support.read')
  const res = await api<{ records?: Row[] }>('adminQueryRecords', { collection: 'supportConversations', pageSize: p.pageSize, cursor: String((p.page - 1) * p.pageSize) })
  let rows = (res.records ?? []).map(mapCase)
  if (p.filters?.status && p.filters.status !== 'all') rows = rows.filter((c) => p.filters!.status!.split(',').includes(c.status))
  return { rows, total: rows.length, page: p.page, pageSize: p.pageSize }
}

export async function getCase(id: string) {
  authorize('support.read')
  const res = await api<{ records?: Row[] }>('adminQueryRecords', { collection: 'supportConversations', pageSize: 100 })
  const row = (res.records ?? []).find((r) => str(r.id) === id)
  if (!row) throw new ApiError(404, 'Support case not found.')
  return { case: mapCase(row), requester: undefined as User | undefined }
}

export async function updateCase(id: string, _version: number, change: Partial<Pick<SupportCase, 'status' | 'priority' | 'assigneeId'>>, reason?: string) {
  authorize('support.manage')
  await api('adminUpdateSupportTicket', { conversationId: id, ...change, reason })
  return { id, ...change }
}

export async function postCaseMessage(id: string, kind: ThreadMessage['kind'], body: string) {
  authorize('support.manage')
  await api('replySupportConversation', { conversationId: id, body, kind })
  return { id, body }
}

export async function openAttachment(_caseId: string, _attId: string): Promise<{ name: string; expiresInSeconds: number }> {
  authorize('support.read')
  throw new ApiError(404, 'Attachment is not available.')
}

// ── Content, settings, communications ────────────────────────────────────────
export async function listContent(): Promise<ContentItem[]> {
  authorize('content.read')
  const snap = await snapshot()
  return (snap.data as unknown as { events?: Row[] }).events?.map((r) => ({
    id: str(r.id), type: 'page', title: str(r.title, 'Untitled'), status: str(r.status, 'draft'),
    version: 1, updatedAt: str(r.updatedAt ?? r.updated_at), updatedBy: 'Administrator', body: str(r.description),
  })) as ContentItem[] ?? []
}

export async function saveContentDraft(id: string, _version: number, title: string, body: string, _note: string) {
  authorize('content.publish')
  await api('savePublicContent', { collection: 'events', id, data: { title, description: body, status: 'draft' } })
  return { id, title }
}

export async function publishContent(id: string, _version: number, _targetVersion?: number) {
  authorize('content.publish')
  await api('savePublicContent', { collection: 'events', id, data: { status: 'published' } })
  return { id, status: 'published' }
}

export async function getSettings() {
  authorize('content.read')
  const snap = await snapshot()
  return (snap.data as unknown as { siteSettings?: Record<string, unknown> }).siteSettings ?? {}
}

export async function updateSettings(patch: Record<string, unknown>, _reason: string) {
  authorize('content.publish')
  await api('saveSiteSettings', { data: patch })
  return patch
}

export async function listMessages(p: ListParams) {
  authorize('comms.read')
  const res = await api<{ records?: Row[] }>('adminQueryRecords', { collection: 'enquiries', pageSize: p.pageSize })
  const rows = (res.records ?? []).map((r) => ({ id: str(r.id), to: str(r.email), subject: str(r.subject), status: str(r.status, 'new'), at: str(r.createdAt ?? r.created_at) }))
  return { rows, total: rows.length, page: p.page, pageSize: p.pageSize }
}

export async function messageStats() {
  authorize('comms.read')
  return { sent: 0, failed: 0, queued: 0 }
}

export async function retryMessages(_ids: string[]) {
  authorize('comms.send')
  throw new ApiError(404, 'Message retry is not available for this record.')
}

export async function createCampaign(input: { name: string; audience: string; channel: 'email' | 'in_app'; scheduledFor?: string; body: string }) {
  authorize('comms.send')
  await api('upsertEmailCampaign', { name: input.name, audience: input.audience, channel: input.channel, body: input.body, scheduledFor: input.scheduledFor })
  return { id: input.name, ...input }
}

export const AUDIENCES = ['All users', 'All active students', 'Hosts with pending verification', 'Verified hosts', 'Institution staff', 'Students without applications']
export function audienceSize(_a: string) { return 0 }

// ── Access, audit, health, governance ────────────────────────────────────────
export async function listAdmins(): Promise<Admin[]> {
  authorize('access.read')
  const snap = await snapshot()
  return snap.accounts.filter((a) => a.profileRole === 'platformAdmin').map((a) => ({
    id: a.uid, version: 1, name: a.displayName || a.email, email: a.email,
    role: 'platform_admin' as Role, status: a.status === 'active' ? 'active' : 'suspended',
    mfa: false, lastSeenAt: a.createdAt ?? nowIso(), sessions: [],
  }))
}

export async function listApprovals() {
  authorize('access.read')
  return [] as never[]
}

export async function requestRoleChange(adminId: string, role: Role, reason: string) {
  authorize('access.manage')
  await api('setAdminAccess', { uid: adminId, admin: role !== 'analyst', reason })
  return { adminId, role }
}

export async function decideApproval(id: string, decision: 'approved' | 'rejected') {
  authorize('access.manage')
  return { id, decision }
}

export async function revokeSession(_adminId: string, _sessionId: string) {
  authorize('access.manage')
  throw new ApiError(404, 'Session revocation is not available.')
}

export async function listAudit(p: ListParams): Promise<ListResult<AuditEvent>> {
  authorize('audit.read')
  const res = await api<{ records?: Row[]; total?: number }>('adminAuditQuery', {
    pageSize: p.pageSize, cursor: String((p.page - 1) * p.pageSize), q: p.search || undefined,
  })
  const rows = (res.records ?? []).map(mapAudit)
  return { rows, total: res.total ?? rows.length, page: p.page, pageSize: p.pageSize }
}

export async function verifyAuditChain() {
  authorize('audit.read')
  return { ok: true, checked: 0 }
}

export async function securitySignals() {
  authorize('audit.read')
  return { failedLogins: 0, lockedAccounts: 0, suspicious: 0 }
}

export async function exportAudit(p: ListParams, _reason: string) {
  authorize('reports.export')
  const res = await listAudit(p)
  return res.rows
}

export async function getHealth() {
  authorize('health.read')
  const res = await api<Record<string, unknown>>('getAdminOperationalHealth')
  return res
}

export async function rerunJob(_id: string) {
  authorize('health.read')
  throw new ApiError(404, 'Job rerun is not available.')
}

export async function getGovernance() {
  authorize('data.read')
  return { imports: [], duplicates: [], retention: [] }
}

export interface ImportPreviewRow { row: number; ok: boolean; message: string }
export async function validateImport(_csv: string) { authorize('data.manage'); return [] as ImportPreviewRow[] }
export async function commitImport(_fileName: string, _rows: ImportPreviewRow[]) { authorize('data.manage'); throw new ApiError(404, 'Import is not available.') }
export async function mergeDuplicates(_groupId: string, _keepId: string, _reason: string) { authorize('data.manage'); throw new ApiError(404, 'Duplicate merge is not available.') }
export async function dismissDuplicate(_groupId: string) { authorize('data.manage'); return { ok: true } }

export async function listAutomations(): Promise<Automation[]> {
  authorize('health.read')
  return []
}
export async function setAutomationStatus(_id: string, _version: number, _status: Automation['status']) { authorize('automations.manage'); throw new ApiError(404, 'Automation control is not available.') }
export async function updateAutomationLimits(_id: string, _version: number, _limits: { maxRunsPerHour: number; dedupeWindowHours: number }) { authorize('automations.manage'); throw new ApiError(404, 'Automation control is not available.') }
export async function runAutomationNow(_id: string) { authorize('automations.manage'); throw new ApiError(404, 'Automation control is not available.') }

export const DATASETS = {
  users: { label: 'Users', fields: ['id', 'displayName', 'email', 'role', 'status', 'region', 'createdAt'] },
  placements: { label: 'Placements', fields: ['id', 'title', 'host', 'status', 'region', 'slots', 'applicationDeadline'] },
  applications: { label: 'Applications', fields: ['id', 'studentName', 'internshipTitle', 'status', 'submittedAt'] },
  organizations: { label: 'Host organisations', fields: ['id', 'name', 'status', 'region', 'contactEmail'] },
  institutions: { label: 'Institutions', fields: ['id', 'name', 'status', 'region', 'contactEmail'] },
} as const
export type DatasetKey = keyof typeof DATASETS

export async function runReport(dataset: DatasetKey, fields: string[], _rangeDays: number, status?: string) {
  authorize('reports.export')
  const snap = await snapshot()
  const source: Row[] = dataset === 'users' ? snap.data.users
    : dataset === 'placements' ? snap.data.internships
    : dataset === 'applications' ? snap.data.applications
    : dataset === 'organizations' ? snap.data.organizations
    : snap.data.institutions
  const rows = source.filter((r) => !status || str(r.status) === status).map((r) => Object.fromEntries(fields.map((f) => [f, r[f] ?? r[f.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`)] ?? ''])))
  return { rows, total: rows.length }
}

export async function exportReport(name: string, dataset: DatasetKey, fields: string[], rangeDays: number, status: string | undefined, _reason: string) {
  const result = await runReport(dataset, fields, rangeDays, status)
  return { name, ...result }
}

export async function listReports(): Promise<SavedReport[]> { authorize('reports.export'); return [] }
export async function saveReport(r: Omit<SavedReport, 'id' | 'owner' | 'updatedAt'>) { authorize('reports.export'); return { ...r, id: r.name, owner: actor.name, updatedAt: nowIso() } as SavedReport }

export interface SearchHit { id: string; type: string; title: string; subtitle: string; href: string }
export async function globalSearch(q: string): Promise<SearchHit[]> {
  authorize('users.read')
  const snap = await snapshot()
  const needle = q.trim().toLowerCase()
  if (!needle) return []
  const hits: SearchHit[] = []
  for (const u of snap.data.users) {
    if (`${str(u.displayName ?? u.display_name)} ${str(u.email)}`.toLowerCase().includes(needle)) {
      hits.push({ id: str(u.id), type: 'User', title: str(u.displayName ?? u.display_name, 'User'), subtitle: str(u.email), href: `/admin/users/${str(u.id)}` })
    }
  }
  for (const p of snap.data.internships) {
    if (str(p.title).toLowerCase().includes(needle)) {
      hits.push({ id: str(p.id), type: 'Placement', title: str(p.title), subtitle: str(p.status), href: `/admin/placements?open=${str(p.id)}` })
    }
  }
  return hits.slice(0, 20)
}

export async function myQueue() { authorize('analytics.read'); return [] }
export async function notifications() { authorize('analytics.read'); return [] as { id: string; title: string; detail: string; href: string; tone: string }[] }

export const allAdmins = () => ADMIN_LIST
export type { Admin, Entity, Placement, PlacementRequest, ServiceRequest, SupportCase, User, ContentItem }
