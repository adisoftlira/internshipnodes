import type { Role } from './types'

export const PERMISSIONS = {
  'users.read': 'View user directory and profiles',
  'users.manage': 'Edit, restrict, suspend and reactivate users',
  'users.delete': 'Delete user accounts',
  'entities.read': 'View organisations and institutions',
  'entities.verify': 'Approve, reject and request information on verifications',
  'entities.revoke': 'Suspend or revoke verified entities',
  'placements.read': 'View placements and requests',
  'placements.manage': 'Create, edit, publish and archive placements',
  'placements.review': 'Review host placement requests',
  'applications.read': 'View applications and student activity',
  'applications.documents': 'Open student documents',
  'services.read': 'View academic service requests',
  'services.manage': 'Assign and progress academic service requests',
  'support.read': 'View support cases',
  'support.manage': 'Respond to, assign and resolve cases',
  'content.read': 'View platform content and configuration',
  'content.publish': 'Publish and roll back content',
  'comms.read': 'View communications and delivery logs',
  'comms.send': 'Send campaigns and retry deliveries',
  'analytics.read': 'View analytics and business intelligence',
  'reports.export': 'Export standard reports',
  'reports.export_sensitive': 'Export reports containing personal data',
  'access.read': 'View roles, administrators and sessions',
  'access.manage': 'Change administrator roles and revoke sessions',
  'audit.read': 'View security and audit records',
  'health.read': 'View platform health and operations',
  'data.read': 'View data quality and governance tools',
  'data.manage': 'Run imports, merges and retention actions',
  'automations.manage': 'Create, pause and resume automations',
} as const

export type Permission = keyof typeof PERMISSIONS

const ALL = Object.keys(PERMISSIONS) as Permission[]

export const ROLE_META: Record<Role, { label: string; description: string; rank: number }> = {
  super_admin: {
    label: 'Super administrator',
    description: 'Highest authority. Every action is audited; role grants require a second approver.',
    rank: 5,
  },
  platform_admin: {
    label: 'Platform administrator',
    description: 'Full operational control excluding role governance and account deletion.',
    rank: 4,
  },
  operations: {
    label: 'Operations',
    description: 'Verification, placements, applications and academic services.',
    rank: 3,
  },
  support: {
    label: 'Support',
    description: 'Case management and limited account actions.',
    rank: 2,
  },
  analyst: {
    label: 'Analyst',
    description: 'Read-only analytics and non-sensitive reporting.',
    rank: 1,
  },
}

export const ROLE_PERMISSIONS: Record<Role, Permission[]> = {
  super_admin: ALL,
  platform_admin: ALL.filter((p) => !['users.delete', 'access.manage', 'reports.export_sensitive'].includes(p)),
  operations: [
    'users.read',
    'entities.read',
    'entities.verify',
    'placements.read',
    'placements.manage',
    'placements.review',
    'applications.read',
    'services.read',
    'services.manage',
    'support.read',
    'content.read',
    'comms.read',
    'analytics.read',
    'reports.export',
    'health.read',
    'data.read',
    'audit.read',
  ],
  support: [
    'users.read',
    'users.manage',
    'entities.read',
    'placements.read',
    'applications.read',
    'services.read',
    'support.read',
    'support.manage',
    'comms.read',
    'health.read',
  ],
  analyst: ['analytics.read', 'reports.export', 'placements.read', 'entities.read', 'health.read'],
}

export const SENSITIVE_PERMISSIONS: Permission[] = [
  'users.delete',
  'entities.revoke',
  'access.manage',
  'reports.export_sensitive',
  'data.manage',
  'applications.documents',
]

export function can(role: Role, permission: Permission) {
  return ROLE_PERMISSIONS[role].includes(permission)
}
