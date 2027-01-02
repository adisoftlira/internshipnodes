export type Role = 'super_admin' | 'platform_admin' | 'operations' | 'support' | 'analyst'

export type AccountType = 'student' | 'host' | 'institution_staff'
export type UserStatus = 'active' | 'pending' | 'restricted' | 'suspended' | 'deactivated'

export interface Note {
  id: string
  author: string
  body: string
  at: string
}

export interface TimelineEvent {
  id: string
  at: string
  label: string
  detail?: string
  actor?: string
  tone?: 'neutral' | 'positive' | 'warning' | 'negative'
}

export interface User {
  id: string
  version: number
  name: string
  email: string
  type: AccountType
  platformRole?: 'student' | 'hostSupervisor' | 'universityCoordinator' | 'institutionAdmin' | 'platformAdmin'
  status: UserStatus
  country: string
  region: string
  affiliationId?: string
  affiliationName?: string
  createdAt: string
  lastActiveAt: string
  emailVerified: boolean
  identityVerified: boolean
  mfa: boolean
  restrictions: string[]
  notes: Note[]
  timeline: TimelineEvent[]
}

export type EntityKind = 'host' | 'institution'
export type VerificationStatus =
  | 'verified'
  | 'pending'
  | 'info_requested'
  | 'rejected'
  | 'suspended'
  | 'unverified'

export interface EntityDocument {
  id: string
  name: string
  kind: string
  status: 'accepted' | 'under_review' | 'rejected' | 'missing'
  uploadedAt?: string
  sizeKb?: number
}

export interface Correspondence {
  id: string
  at: string
  direction: 'outbound' | 'inbound'
  subject: string
  by: string
}

export interface Entity {
  id: string
  version: number
  kind: EntityKind
  name: string
  sector: string
  country: string
  region: string
  status: VerificationStatus
  registrationNo: string
  website: string
  contactName: string
  contactEmail: string
  createdAt: string
  submittedAt: string
  userCount: number
  placementCount: number
  documents: EntityDocument[]
  history: TimelineEvent[]
  correspondence: Correspondence[]
}

export type PlacementStatus = 'draft' | 'pending_review' | 'published' | 'expired' | 'archived' | 'rejected'

export interface Placement {
  id: string
  version: number
  title: string
  organisationId: string
  organisationName: string
  category: string
  region: string
  mode: 'onsite' | 'remote' | 'hybrid'
  status: PlacementStatus
  visibility: 'public' | 'institutions' | 'hidden'
  featured: boolean
  flagged: boolean
  slots: number
  applications: number
  views: number
  createdAt: string
  publishedAt?: string
  expiresAt: string
  sourceRequestId?: string
  history: TimelineEvent[]
}

export type PlacementRequestStatus =
  | 'submitted'
  | 'under_review'
  | 'clarification'
  | 'approved'
  | 'rejected'
  | 'converted'

export interface PlacementRequest {
  id: string
  version: number
  organisationId: string
  organisationName: string
  title: string
  category: string
  region: string
  slots: number
  description: string
  submittedAt: string
  status: PlacementRequestStatus
  decisionNote?: string
  placementId?: string
  history: TimelineEvent[]
}

export type ApplicationStatus =
  | 'submitted'
  | 'screening'
  | 'shortlisted'
  | 'interview'
  | 'offered'
  | 'accepted'
  | 'rejected'
  | 'withdrawn'

export interface Application {
  id: string
  studentId: string
  studentName: string
  placementId: string
  placementTitle: string
  organisationName: string
  status: ApplicationStatus
  submittedAt: string
  updatedAt: string
  matchScore: number
  flags: string[]
  history: TimelineEvent[]
}

export type ServiceCategory = 'coursework' | 'research_proposal' | 'dissertation' | 'internship_report'
export type ServiceStatus =
  | 'new'
  | 'under_review'
  | 'awaiting_info'
  | 'in_progress'
  | 'completed'
  | 'rejected'
  | 'cancelled'

export interface ThreadMessage {
  id: string
  kind: 'public' | 'internal'
  author: string
  body: string
  at: string
}

export interface ServiceRequest {
  id: string
  version: number
  studentId: string
  studentName: string
  category: ServiceCategory
  topic: string
  status: ServiceStatus
  assigneeId?: string
  assigneeName?: string
  deadline: string
  createdAt: string
  updatedAt: string
  integrityAcknowledged: boolean
  integrityFlag?: string
  thread: ThreadMessage[]
}

export type CasePriority = 'low' | 'normal' | 'high' | 'urgent'
export type CaseStatus = 'open' | 'in_progress' | 'pending_user' | 'escalated' | 'resolved' | 'closed'

export interface SupportCase {
  id: string
  version: number
  subject: string
  category: 'account' | 'placement' | 'verification' | 'complaint' | 'technical' | 'report'
  priority: CasePriority
  status: CaseStatus
  requesterId: string
  requesterName: string
  assigneeId?: string
  assigneeName?: string
  createdAt: string
  updatedAt: string
  slaDueAt: string
  thread: ThreadMessage[]
  attachments: { id: string; name: string; sizeKb: number; restricted: boolean }[]
}

export type AuditCategory = 'admin' | 'auth' | 'permission' | 'config' | 'data' | 'security' | 'system'
export type Severity = 'info' | 'notice' | 'warning' | 'critical'

export interface AuditEvent {
  id: string
  seq: number
  at: string
  actorId: string
  actorName: string
  actorRole: Role | 'system' | 'user'
  action: string
  category: AuditCategory
  severity: Severity
  resourceType: string
  resourceId: string
  resourceLabel: string
  ip: string
  summary: string
  reason?: string
  before?: Record<string, unknown>
  after?: Record<string, unknown>
  hash: string
  prevHash: string
}

export interface AdminSession {
  id: string
  device: string
  ip: string
  location: string
  startedAt: string
  lastSeenAt: string
  current?: boolean
}

export interface Admin {
  id: string
  version: number
  name: string
  email: string
  role: Role
  status: 'active' | 'suspended'
  mfa: boolean
  lastSeenAt: string
  sessions: AdminSession[]
}

export interface ApprovalRequest {
  id: string
  action: 'grant_role' | 'bulk_delete' | 'sensitive_export' | 'revoke_verification'
  summary: string
  requestedBy: string
  requestedById: string
  requestedAt: string
  status: 'pending' | 'approved' | 'rejected' | 'expired'
  payload: Record<string, unknown>
  decidedBy?: string
  decidedAt?: string
}

export type ContentType = 'page' | 'announcement' | 'faq' | 'policy' | 'email_template' | 'homepage_section'

export interface ContentVersion {
  version: number
  at: string
  by: string
  title: string
  body: string
  note: string
}

export interface ContentItem {
  id: string
  version: number
  type: ContentType
  slug: string
  title: string
  body: string
  status: 'draft' | 'published' | 'scheduled' | 'archived'
  hasUnpublishedChanges: boolean
  publishedVersion?: number
  updatedAt: string
  updatedBy: string
  versions: ContentVersion[]
}

export interface MessageLog {
  id: string
  channel: 'email' | 'in_app' | 'sms'
  template: string
  recipient: string
  status: 'delivered' | 'sent' | 'queued' | 'failed' | 'bounced'
  at: string
  attempts: number
  error?: string
  idempotencyKey: string
  campaignId?: string
}

export interface Campaign {
  id: string
  name: string
  audience: string
  channel: 'email' | 'in_app'
  status: 'draft' | 'scheduled' | 'sending' | 'sent'
  scheduledFor?: string
  recipients: number
  delivered: number
  opened: number
  failed: number
  createdBy: string
}

export interface AutomationRun {
  id: string
  at: string
  status: 'success' | 'partial' | 'failed' | 'skipped'
  affected: number
  durationMs: number
  note?: string
}

export interface Automation {
  id: string
  version: number
  name: string
  description: string
  trigger: string
  conditions: string[]
  actions: string[]
  status: 'active' | 'paused'
  maxRunsPerHour: number
  dedupeWindowHours: number
  requiresHumanApproval: boolean
  lastRunAt?: string
  runs: AutomationRun[]
}

export interface ServiceHealth {
  id: string
  name: string
  kind: 'api' | 'database' | 'queue' | 'storage' | 'integration' | 'scheduler'
  status: 'operational' | 'degraded' | 'outage' | 'unknown'
  latencyMs?: number
  errorRate?: number
  uptime30d?: number
  source: string
  checkedAt: string
  detail: string
  series: { t: string; latency: number; errors: number }[]
}

export interface Job {
  id: string
  name: string
  schedule: string
  lastRunAt: string
  nextRunAt: string
  status: 'ok' | 'running' | 'failed'
  durationMs: number
  lastError?: string
}

export interface ImportBatch {
  id: string
  fileName: string
  entity: string
  rows: number
  valid: number
  invalid: number
  duplicates: number
  status: 'validated' | 'committed' | 'rolled_back' | 'failed'
  createdAt: string
  createdBy: string
}

export interface RetentionPolicy {
  id: string
  dataset: string
  retainDays: number
  action: 'archive' | 'anonymise' | 'delete'
  lastAppliedAt: string
  legalHold: boolean
}

export interface DuplicateGroup {
  id: string
  entity: 'user' | 'organisation'
  confidence: number
  records: { id: string; label: string; detail: string }[]
  reason: string
}

export interface SavedReport {
  id: string
  name: string
  dataset: string
  fields: string[]
  range: string
  sensitive: boolean
  owner: string
  updatedAt: string
}

export interface ExportRecord {
  id: string
  report: string
  format: 'csv' | 'json'
  rows: number
  by: string
  at: string
  sensitive: boolean
  approvedBy?: string
}

export interface ListParams {
  page: number
  pageSize: number
  sort?: { key: string; dir: 'asc' | 'desc' }
  search?: string
  filters?: Record<string, string | undefined>
}

export interface ListResult<T> {
  rows: T[]
  total: number
  page: number
  pageSize: number
}
