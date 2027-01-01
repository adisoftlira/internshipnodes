import { callApi } from '../../lib/api'
import { callCmsApi } from '../../lib/cmsApi'

export interface SitePageRecord {
  key: string
  eyebrow?: string | null
  title?: string | null
  description?: string | null
  body?: string | null
  status?: 'draft' | 'published' | 'archived'
  updatedAt?: string | null
}

export interface SiteSectionRecord {
  id: string
  pageKey: string
  sectionKey: string
  label: string
  heading?: string | null
  body?: string | null
  imageSlot?: string | null
  ctaLabel?: string | null
  ctaHref?: string | null
  sortOrder: number
  status: 'draft' | 'published' | 'archived'
  updatedAt?: string | null
}

export interface SiteFeatureRecord {
  id: string
  name: string
  category: string
  description: string
  icon?: string | null
  imageSlot?: string | null
  linkLabel?: string | null
  linkHref?: string | null
  sortOrder: number
  status: 'draft' | 'published' | 'archived'
  updatedAt?: string | null
}

export interface SiteAnnouncementRecord {
  id: string
  title: string
  body: string
  tone: 'info' | 'success' | 'warning'
  linkLabel?: string | null
  linkHref?: string | null
  startsAt?: string | null
  endsAt?: string | null
  status: 'draft' | 'published' | 'archived'
  updatedAt?: string | null
}

export interface SiteNavigationRecord {
  id: string
  area: 'header' | 'footer'
  groupLabel?: string | null
  label: string
  href: string
  sortOrder: number
  status: 'draft' | 'published' | 'archived'
}

export interface SiteContentVersionRecord {
  id: string
  entityType: string
  entityId: string
  pageKey?: string | null
  version: number
  snapshot: Record<string, unknown>
  changeSummary?: string | null
  createdAt: string
}

export async function listSiteSections(pageKey?: string): Promise<SiteSectionRecord[]> {
  const res = await callCmsApi<{ sections: SiteSectionRecord[] }>('adminListSiteSections', pageKey ? { pageKey } : {})
  return res.sections
}

export async function saveSiteSection(id: string | null, data: Record<string, unknown>, changeSummary = '') {
  const res = await callCmsApi<{ section: SiteSectionRecord }>('saveSiteSection', { id: id ?? undefined, data, changeSummary })
  return res.section
}

export async function deleteSiteSection(id: string) {
  await callCmsApi('deleteSiteSection', { id })
  return { id }
}

export async function reorderSiteSections(pageKey: string, ids: string[]) {
  await callCmsApi('reorderSiteSections', { pageKey, ids })
  return { pageKey, ids }
}

export async function listSiteFeatures(): Promise<SiteFeatureRecord[]> {
  const res = await callCmsApi<{ features: SiteFeatureRecord[] }>('adminListSiteFeatures')
  return res.features
}

export async function saveSiteFeature(id: string | null, data: Record<string, unknown>, changeSummary = '') {
  const res = await callCmsApi<{ feature: SiteFeatureRecord }>('saveSiteFeature', { id: id ?? undefined, data, changeSummary })
  return res.feature
}

export async function deleteSiteFeature(id: string) {
  await callCmsApi('deleteSiteFeature', { id })
  return { id }
}

export async function listSiteAnnouncements(): Promise<SiteAnnouncementRecord[]> {
  const res = await callCmsApi<{ announcements: SiteAnnouncementRecord[] }>('adminListSiteAnnouncements')
  return res.announcements
}

export async function saveSiteAnnouncement(id: string | null, data: Record<string, unknown>) {
  const res = await callCmsApi<{ announcement: SiteAnnouncementRecord }>('saveSiteAnnouncement', { id: id ?? undefined, data })
  return res.announcement
}

export async function deleteSiteAnnouncement(id: string) {
  await callCmsApi('deleteSiteAnnouncement', { id })
  return { id }
}

export async function listSiteNavigation(): Promise<SiteNavigationRecord[]> {
  const res = await callCmsApi<{ items: SiteNavigationRecord[] }>('adminListSiteNavigation')
  return res.items
}

export async function saveSiteNavigationItem(id: string | null, data: Record<string, unknown>) {
  const res = await callCmsApi<{ item: SiteNavigationRecord }>('saveSiteNavigationItem', { id: id ?? undefined, data })
  return res.item
}

export async function deleteSiteNavigationItem(id: string) {
  await callCmsApi('deleteSiteNavigationItem', { id })
  return { id }
}

export async function listSiteContentVersions(entityType: string, entityId: string): Promise<SiteContentVersionRecord[]> {
  const res = await callCmsApi<{ versions: SiteContentVersionRecord[] }>('listSiteContentVersions', { entityType, entityId })
  return res.versions
}

export async function restoreSiteContentVersion(versionId: string) {
  const res = await callCmsApi<{ record: Record<string, unknown> }>('restoreSiteContentVersion', { versionId })
  return res.record
}

export async function listSitePages(): Promise<SitePageRecord[]> {
  const res = await callApi<{ pages: { key: string; page: SitePageRecord | null }[] }>('getAdminSitePages')
  return res.pages.map((item) => ({ key: item.key, ...(item.page ?? {}) }))
}

export async function saveSitePage(key: string, data: Record<string, unknown>) {
  const res = await callApi<{ page: SitePageRecord }>('saveSitePage', { key, data })
  return res.page
}
