/**
 * Administrator record-management actions.
 *
 * These wrap the existing `app-api` actions (saveNetworkRecord, saveInternship,
 * deleteInternship, setUserRole, setUserAffiliation, reviewRegistration,
 * setAdminAccess, listEmailActivity, upsertEmailCampaign) so the admin panel can
 * create, approve, reject, archive and remove core records. Every call is
 * authorised server-side; the client-side permission check only avoids a
 * pointless round trip.
 */
import { callApi } from '../../lib/api'
import { can, type Permission } from './permissions'
import { getActor } from './client'
import type { Entity, Placement, User } from './types'

type Row = Record<string, unknown>

export class RecordsError extends Error {
  constructor(public status: number, message: string) {
    super(message)
  }
}

async function api<T>(action: string, payload: Record<string, unknown> = {}): Promise<T> {
  try {
    return await callApi<T>(action, payload)
  } catch (cause) {
    const status = (cause as { status?: number })?.status ?? 500
    throw new RecordsError(status, cause instanceof Error ? cause.message : 'The request could not be completed.')
  }
}

function authorize(permission: Permission) {
  if (!can(getActor().role, permission)) throw new RecordsError(403, 'Your role does not include this permission.')
}

const str = (v: unknown, fallback = '') => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : fallback)
const num = (v: unknown, fallback = 0) => (typeof v === 'number' ? v : Number(v) || fallback)

type Snapshot = {
  data: {
    users: Row[]
    internships: Row[]
    organizations: Row[]
    institutions: Row[]
  }
}

async function snapshot(): Promise<Snapshot> {
  return api<Snapshot>('dashboard')
}

// ── Users ────────────────────────────────────────────────────────────────────
export type PlatformRole = 'student' | 'hostSupervisor' | 'universityCoordinator' | 'institutionAdmin'

export async function setUserRole(uid: string, role: PlatformRole, reason: string) {
  authorize('users.manage')
  await api('setUserRole', { uid, role, reason })
  return { id: uid, role }
}

export async function setUserAffiliation(uid: string, kind: 'organization' | 'institution', affiliationId: string, reason: string) {
  authorize('users.manage')
  await api('setUserAffiliation', { uid, kind, affiliationId, reason })
  return { id: uid, kind, affiliationId }
}

export async function reviewRegistration(uid: string, decision: 'approved' | 'rejected', note: string) {
  authorize('users.manage')
  await api('reviewRegistration', { uid, decision, note })
  return { id: uid, decision }
}

export async function listAffiliationOptions(kind: 'organization' | 'institution'): Promise<{ id: string; name: string }[]> {
  authorize('users.read')
  const snap = await snapshot()
  const rows = kind === 'organization' ? snap.data.organizations : snap.data.institutions
  return rows.filter((r) => str(r.status) === 'verified').map((r) => ({ id: str(r.id), name: str(r.name, 'Unnamed') }))
}

// ── Entities (host organisations and institutions) ───────────────────────────
export type EntityDecision = 'approve' | 'reject' | 'request_info' | 'suspend' | 'revoke' | 'reinstate'

export interface EntityInput {
  name: string
  type: string
  town: string
  region: string
  contactEmail?: string
  website?: string
  description?: string
  registrationNumber?: string
  officialPhone?: string
  officialEmail?: string
  accreditationDetails?: string
  status?: 'pending' | 'verified' | 'rejected' | 'archived'
}

function entityPayload(row: Row, status: string, note?: string) {
  return {
    name: str(row.name),
    type: str(row.type ?? row.sector, 'other'),
    town: str(row.town),
    region: str(row.region, 'Central'),
    contactEmail: str(row.contactEmail ?? row.contact_email) || undefined,
    website: str(row.website) || undefined,
    description: str(row.description) || undefined,
    registrationNumber: str(row.registrationNumber ?? row.registration_number) || undefined,
    officialPhone: str(row.officialPhone ?? row.official_phone) || undefined,
    officialEmail: str(row.officialEmail ?? row.official_email) || undefined,
    accreditationDetails: str(row.accreditationDetails ?? row.accreditation_details) || undefined,
    status,
    verificationNote: note || undefined,
  }
}

export async function createEntity(kind: Entity['kind'], input: EntityInput) {
  authorize('entities.verify')
  const res = await api<{ record: Row }>('saveNetworkRecord', { kind: kind === 'host' ? 'organization' : 'institution', data: input })
  return { id: str(res.record?.id), record: res.record }
}

export async function decideEntity(id: string, _version: number, decision: EntityDecision, reason: string, kind: Entity['kind'] = 'host') {
  authorize('entities.verify')
  const snap = await snapshot()
  const rows = kind === 'host' ? snap.data.organizations : snap.data.institutions
  const row = rows.find((r) => str(r.id) === id)
  if (!row) throw new RecordsError(404, 'Organisation or institution not found.')
  const status = decision === 'approve' || decision === 'reinstate' ? 'verified' : decision === 'reject' ? 'rejected' : decision === 'suspend' ? 'archived' : 'pending'
  await api('saveNetworkRecord', {
    id,
    kind: kind === 'host' ? 'organization' : 'institution',
    expectedStatus: str(row.status, 'pending'),
    data: entityPayload(row, status, reason),
  })
  return { id, status }
}

export async function deleteEntity(id: string, kind: Entity['kind'], reason: string) {
  authorize('entities.revoke')
  const snap = await snapshot()
  const rows = kind === 'host' ? snap.data.organizations : snap.data.institutions
  const row = rows.find((r) => str(r.id) === id)
  if (!row) throw new RecordsError(404, 'Organisation or institution not found.')
  await api('saveNetworkRecord', {
    id,
    kind: kind === 'host' ? 'organization' : 'institution',
    expectedStatus: str(row.status, 'pending'),
    data: entityPayload(row, 'archived', reason),
  })
  return { id, deleted: true }
}

// ── Placements ───────────────────────────────────────────────────────────────
export interface PlacementInput {
  organizationId: string
  title: string
  role: string
  town: string
  region: string
  description: string
  slots: number
  applicationDeadline?: string
  requirements?: string
  stipend?: string
  support?: string
  durationWeeks?: number
  featured?: boolean
  status?: 'draft' | 'published'
}

export async function createPlacement(input: PlacementInput) {
  authorize('placements.manage')
  const res = await api<{ record: Row }>('saveInternship', {
    data: {
      organizationId: input.organizationId,
      title: input.title,
      role: input.role,
      town: input.town,
      region: input.region,
      description: input.description,
      slotsTotal: input.slots,
      slotsAvailable: input.slots,
      applicationDeadline: input.applicationDeadline || undefined,
      requirements: input.requirements || undefined,
      stipend: input.stipend || undefined,
      support: input.support || undefined,
      durationWeeks: input.durationWeeks || undefined,
      featured: input.featured === true,
      status: input.status ?? 'draft',
    },
  })
  return { id: str(res.record?.id), record: res.record }
}

export async function updatePlacement(id: string, _version: number, patch: Partial<Placement>, action?: 'publish' | 'archive' | 'reject' | 'flag' | 'unflag', reason?: string) {
  authorize('placements.manage')
  const snap = await snapshot()
  const row = snap.data.internships.find((r) => str(r.id) === id)
  if (!row) throw new RecordsError(404, 'Placement not found.')
  const data: Record<string, unknown> = {
    organizationId: str(row.organizationId ?? row.organization_id),
    title: patch.title ?? str(row.title),
    role: patch.category ?? str(row.role ?? row.category, 'Other'),
    town: str(row.town, 'Kampala'),
    region: patch.region ?? str(row.region, 'Central'),
    description: str(row.description, 'Placement opportunity.'),
    slotsTotal: patch.slots ?? num(row.slotsTotal ?? row.slots_total ?? row.slots, 1),
    slotsAvailable: patch.slots ?? num(row.slotsAvailable ?? row.slots_available ?? row.slots, 1),
    applicationDeadline: patch.expiresAt ? patch.expiresAt.slice(0, 10) : str(row.applicationDeadline ?? row.application_deadline) || undefined,
    featured: patch.featured ?? Boolean(row.featured),
    status: action === 'publish' ? 'published' : action === 'archive' ? 'archived' : action === 'reject' ? 'draft' : str(row.status, 'draft'),
  }
  await api('saveInternship', { id, data, reason })
  return { id, ...patch }
}

export async function deletePlacement(id: string, reason: string) {
  authorize('placements.manage')
  await api('deleteInternship', { id, reason })
  return { id, deleted: true }
}

export async function listVerifiedOrganisations(): Promise<{ id: string; name: string }[]> {
  authorize('placements.read')
  const snap = await snapshot()
  return snap.data.organizations
    .filter((o) => str(o.status) === 'verified')
    .map((o) => ({ id: str(o.id), name: str(o.name, 'Unnamed organisation') }))
}

// ── Access ───────────────────────────────────────────────────────────────────
export async function setAdminAccess(uid: string, admin: boolean, reason: string) {
  authorize('access.manage')
  await api('setAdminAccess', { uid, admin, reason })
  return { uid, admin }
}

// ── Communications ───────────────────────────────────────────────────────────
export async function listMessages(p: { page: number; pageSize: number; sort?: unknown; search?: string; filters?: Record<string, string | undefined> }) {
  authorize('comms.read')
  const res = await api<{ records?: Row[]; total?: number }>('listEmailActivity', { page: p.page, pageSize: p.pageSize, status: p.filters?.status || undefined })
  const rows = (res.records ?? []).map((r) => ({
    id: str(r.id),
    to: str(r.recipientMask ?? r.recipient_mask),
    subject: str(r.subject ?? r.label, 'Email'),
    status: str(r.status, 'queued'),
    at: str(r.timestamp ?? r.requestedAt ?? r.requested_at),
  }))
  return { rows, total: res.total ?? rows.length, page: p.page, pageSize: p.pageSize }
}

export async function messageStats() {
  authorize('comms.read')
  const res = await api<{ records?: Row[] }>('listEmailActivity', { page: 1, pageSize: 50 })
  const rows = res.records ?? []
  const count = (s: string) => rows.filter((r) => str(r.status) === s).length
  return { sent: count('sent') + count('delivered'), failed: count('failed') + count('suppressed'), queued: count('queued') + count('sending') + count('processing') }
}

export async function createCampaign(input: { name: string; audience: string; channel: 'email' | 'in_app'; scheduledFor?: string; body: string }) {
  authorize('comms.send')
  const roleMap: Record<string, string[]> = {
    'All users': ['student', 'hostSupervisor', 'universityCoordinator', 'institutionAdmin'],
    'All active students': ['student'],
    'Hosts with pending verification': ['hostSupervisor'],
    'Verified hosts': ['hostSupervisor'],
    'Institution staff': ['universityCoordinator', 'institutionAdmin'],
    'Students without applications': ['student'],
  }
  const targetRoles = roleMap[input.audience] ?? ['student']
  const campaignKey = `admin_${Date.now().toString(36)}`
  await api('upsertEmailCampaign', {
    campaignKey,
    displayName: input.name,
    categoryKey: 'platform_news',
    targetRoles,
    includeNewsletterSubscribers: false,
    status: input.scheduledFor ? 'scheduled' : 'draft',
    scheduledAt: input.scheduledFor || undefined,
    metadata: { body: input.body, channel: input.channel, audience: input.audience },
  })
  return { id: campaignKey, ...input }
}

export type { User }
