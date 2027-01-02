/**
 * Admin API entry point.
 *
 * The original adapter lives in `./client-core`; record-management actions
 * (placements, entities, users, access, email activity) live in `./records`.
 * Both are re-exported here so admin pages keep a single import site.
 */
export * from './client-core'

import * as records from './records'

export {
  createEntity,
  deleteEntity,
  createPlacement,
  deletePlacement,
  listVerifiedOrganisations,
  listAffiliationOptions,
  reviewRegistration,
  setUserAffiliation,
  setUserRole,
  setAdminAccess,
  messageStats,
  createCampaign,
  processQueuedMessages,
} from './records'
export type { PlatformRole, EntityDecision, EntityInput, PlacementInput } from './records'

/** Email activity list; accepts the table-state params used by the communications page. */
export function listMessages(p: {
  page: number
  pageSize: number
  sort?: unknown
  search?: string
  filters?: Record<string, string | undefined>
}) {
  return records.listMessages({ page: p.page, pageSize: p.pageSize, filters: p.filters })
}
