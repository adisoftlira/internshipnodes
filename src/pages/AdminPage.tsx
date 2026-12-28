import { AuthLink } from '../components/AuthLink';
import { StudentServiceAdminQueue } from './StudentServiceRequestsPage';
import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Lock, ShieldCheck } from 'lucide-react';
import { Button, Card, EmptyState, Tag, useToast } from '../components/ui';
import { AdminWorkspace } from '../components/admin/admin-workspace';
import { Panel, SectionLabel, StatTile } from '../components/shared/panels';
import { InlineError } from '../components/shared/states';
import { Spinner } from '../components/ui/spinner';
import { useAuth, type AccountRole } from '../lib/AuthContext';
import { callApi as callAdminApi, clearApiCaches } from '../lib/api';
import { formatCalendarDate } from '../lib/calendarDate';
import { AdminWorkflowQueues } from './AdminWorkflowQueues';
import { AdminAuditCenter } from './AdminAuditCenter';
import { AdminOperationalCenter } from './AdminOperationalCenter';
import { AdminSitePagesPanel } from './AdminSitePagesPanel';
import { AdminLogbookOversight } from './AdminLogbookOversight';
import { AdminOperationalHealth } from './AdminOperationalHealth';
import { AdminMediaLibrary } from './AdminMediaLibrary';
import { AdminInternshipImageField } from './AdminInternshipImageField';
import { AdminEmailManagement } from './AdminEmailManagement';
import { AdminLegalPoliciesPage } from './LegalPoliciesPage';
import { AdminReferenceWorkspace } from '../components/admin-reference/AdminReferenceWorkspace';
import { defaultSiteSettings, mergeSiteSettings, normalizeWhatsAppNumber, socialPlatformLabels, socialPlatforms, socialPlacements, validateSocialLinks, whatsappChatUrl, type SiteSocialLink, type SocialPlatform } from '../lib/siteSettings';

type Row = Record<string, unknown> & { id: string };
type InternshipImageAsset = { id: string; originalName: string; contentType: string; sizeBytes: number; category: string; altText: string; status: string; storageState?: string };
type AdminAccount = {
  uid: string;
  email: string;
  displayName: string;
  emailVerified: boolean;
  isAdmin: boolean;
  protectedAdmin?: boolean;
  profileRole: string | null;
  status: string;
  createdAt: string | null;
};
type AdminData = {
  users: Row[]; internships: Row[]; applications: Row[]; placements: Row[];
  logbookEntries: Row[]; events: Row[]; resources: Row[]; faqs: Row[]; news: Row[]; testimonials: Row[];
  templates: Row[]; enquiries: Row[]; auditLogs: Row[]; organizations: Row[]; institutions: Row[]; placementRequests: Row[]; skills: Row[]; siteSettings: Record<string, unknown> | null;
  metrics: Record<string, { total: number; byStatus: Record<string, number>; byRole: Record<string, number>; byRoleStatus?: Record<string, number>; students?: number; placedStudents?: number; seekingStudents?: number; availableSlots?: number }>;
};
type Section = 'overview' | 'referenceWorkspace' | 'reports' | 'health' | 'logbookOversight' | 'universityOversight' | 'assessmentOversight' | 'notificationOperations' | 'integrationOperations' | 'hostWorkflows' | 'placementRequests' | 'internships' | 'operations' | 'users' | 'partners' | 'skills' | 'content' | 'media' | 'email' | 'sitePages' | 'siteSettings' | 'legalPolicies' | 'featureManagement' | 'enquiries' | 'audit';
type ContentCollection = 'events' | 'resources' | 'faqs' | 'templates' | 'news' | 'testimonials';
type NetworkKind = 'organization' | 'institution';
const emptyData: AdminData = { users: [], internships: [], applications: [], placements: [], logbookEntries: [], events: [], resources: [], faqs: [], news: [], testimonials: [], templates: [], enquiries: [], auditLogs: [], organizations: [], institutions: [], placementRequests: [], skills: [], siteSettings: null, metrics: {} };
const ADMIN_DASHBOARD_TIMEOUT_MS = 45_000;
const MAX_BULK_ACCOUNT_UPDATES = 20;
const roleLabels: Record<AccountRole, string> = { student: 'Student', hostSupervisor: 'Host supervisor', universityCoordinator: 'University coordinator', institutionAdmin: 'Institution admin', platformAdmin: 'Platform admin' };
const sections: { id: Section; label: string }[] = [
  { id: 'overview', label: 'Overview' }, { id: 'referenceWorkspace', label: 'Reference workspace' }, { id: 'reports', label: 'Reports & search' }, { id: 'health', label: 'Operations health' }, { id: 'logbookOversight', label: 'Logbook oversight' }, { id: 'universityOversight', label: 'University supervision' }, { id: 'assessmentOversight', label: 'Assessments & competencies' }, { id: 'notificationOperations', label: 'Notification operations' }, { id: 'integrationOperations', label: 'Integrations & exchange' }, { id: 'hostWorkflows', label: 'Reports, support & changes' }, { id: 'placementRequests', label: 'Host requests' }, { id: 'internships', label: 'Internships' },
  { id: 'operations', label: 'Applications & progress' }, { id: 'users', label: 'Users' }, { id: 'partners', label: 'Partners & affiliations' }, { id: 'skills', label: 'Skills & endorsements' }, { id: 'media', label: 'Media library' },
  { id: 'content', label: 'Public content' }, { id: 'legalPolicies', label: 'Legal & Policies' }, { id: 'email', label: 'Email management' }, { id: 'sitePages', label: 'Site pages' }, { id: 'siteSettings', label: 'Website content & appearance' }, { id: 'featureManagement', label: 'Feature management' }, { id: 'enquiries', label: 'Enquiries' }, { id: 'audit', label: 'Audit log' },
];
const sectionMeta: Record<Section, { eyebrow: string; description: string }> = {
  overview: { eyebrow: 'Operations', description: 'Review records, publish approved opportunities, and maintain the platform from one protected workspace.' },
  referenceWorkspace: { eyebrow: 'Reference UI', description: 'Explore the transplanted dashboard patterns backed by production records and honest unavailable states.' },
  reports: { eyebrow: 'Operations', description: 'Search and filter records on the server, then export every matching page with exact totals.' },
  health: { eyebrow: 'Operations', description: 'Watch delivery, integration, and background job signals across the running platform.' },
  logbookOversight: { eyebrow: 'Placements', description: 'Monitor authoritative daily records, attendance, and weekly reports across active placements.' },
  universityOversight: { eyebrow: 'Placements', description: 'Follow supervision coverage and visit records for each institution cohort.' },
  assessmentOversight: { eyebrow: 'Placements', description: 'Review assessment progress and competency evidence recorded during placements.' },
  notificationOperations: { eyebrow: 'Platform', description: 'Inspect notification intent, delivery state, and account-level preferences.' },
  integrationOperations: { eyebrow: 'Platform', description: 'Review integration endpoints and bulk data-exchange job status without exposing credentials.' },
  hostWorkflows: { eyebrow: 'Placements', description: 'Work through host reports, support cases, and requested placement changes.' },
  placementRequests: { eyebrow: 'Placements', description: 'Review host requests, ask for clarification, then approve them into draft listings.' },
  internships: { eyebrow: 'Placements', description: 'Create, edit, publish, archive, and retire placement opportunities.' },
  operations: { eyebrow: 'Placements', description: 'Follow applications and placement progress across the network.' },
  users: { eyebrow: 'People', description: 'Manage roles, verified affiliations, account status, and administrator access.' },
  partners: { eyebrow: 'People', description: 'Verify host organisations and institutions before linking them to accounts.' },
  skills: { eyebrow: 'People', description: 'Review the skill catalogue and supervisor endorsements.' },
  content: { eyebrow: 'Platform', description: 'Draft, review, publish, and retire public content collections.' },
  media: { eyebrow: 'Platform', description: 'Manage public imagery, alt text, and placement image assignments.' },
  email: { eyebrow: 'Platform', description: 'Manage templates, campaigns, one-off messages, and delivery status.' },
  sitePages: { eyebrow: 'Platform', description: 'Edit the structured page copy used across the public site.' },
  siteSettings: { eyebrow: 'Platform', description: 'Publish brand, navigation, homepage, and regional copy from one validated record.' },
  legalPolicies: { eyebrow: 'Platform', description: 'Publish policy versions and review acceptance records.' },
  featureManagement: { eyebrow: 'Platform', description: 'Enable or disable eligible public features; protected controls always stay on.' },
  enquiries: { eyebrow: 'Platform', description: 'Respond to contact and partnership requests submitted through the public site.' },
  audit: { eyebrow: 'Platform', description: 'Search the append-only record of administrator and system actions.' },
};
const listingDefaults = { title: '', host: '', organizationId: '', role: '', town: '', region: 'Central', support: 'Unpaid', slots: '1', durationWeeks: '', applicationDeadline: '', expectedStartDate: '', expectedEndDate: '', supervisorName: '', coordinatorVisitWeek: '', coordinatorVisitPurpose: '', description: '', requirements: '', status: 'draft', imageAssetId: '', originalImageAssetId: '', imageAssetPublished: 'false' };
const contentDefaults: Record<ContentCollection, Record<string, string>> = {
  events: { title: '', startAt: '', venue: '', category: '', description: '', status: 'draft' },
  resources: { title: '', body: '', category: '', status: 'draft' },
  faqs: { question: '', answer: '', status: 'draft' },
  news: { title: '', body: '', category: '', status: 'draft' },
  testimonials: { quote: '', author: '', organization: '', status: 'draft' },
  templates: { title: '', body: '', category: '', status: 'draft' },
};
const contentFields: Record<ContentCollection, { name: string; label: string; multiline?: boolean; type?: string }[]> = {
  events: [{ name: 'title', label: 'Event title' }, { name: 'startAt', label: 'Date and time', type: 'datetime-local' }, { name: 'venue', label: 'Venue' }, { name: 'category', label: 'Category' }, { name: 'description', label: 'Description', multiline: true }],
  resources: [{ name: 'title', label: 'Resource title' }, { name: 'category', label: 'Category' }, { name: 'body', label: 'Resource content', multiline: true }],
  faqs: [{ name: 'question', label: 'Question' }, { name: 'answer', label: 'Answer', multiline: true }],
  templates: [{ name: 'title', label: 'Template title' }, { name: 'category', label: 'Category' }, { name: 'body', label: 'Template body', multiline: true }],
  news: [{ name: 'title', label: 'News title' }, { name: 'category', label: 'Category' }, { name: 'body', label: 'News content', multiline: true }],
  testimonials: [{ name: 'quote', label: 'Testimonial', multiline: true }, { name: 'author', label: 'Author' }, { name: 'organization', label: 'Organisation' }],
};

function exportSafeValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(exportSafeValue);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).filter(([key]) => !/cv|document|private|storage|token|secret/i.test(key)).map(([key, item]) => [key, exportSafeValue(item)]));
}
function csvCell(value: unknown) { const safe = exportSafeValue(value); let text = safe instanceof Date ? safe.toISOString() : typeof safe === 'object' && safe !== null ? JSON.stringify(safe) : String(safe ?? ''); if (/^[\s]*[=+@\-]/.test(text)) text = `'${text}`; return `"${text.replace(/"/g, '""')}"`; }
function asString(value: unknown, fallback = '') { return typeof value === 'string' ? value : fallback; }
function dateInputValue(value: unknown) { const text = asString(value); return text.length >= 10 ? text.slice(0, 10) : text; }
function dateLabel(value: unknown) {
  if (!value) return '—';
  const date = typeof value === 'object' && value && 'toDate' in value && typeof (value as { toDate?: unknown }).toDate === 'function'
    ? (value as { toDate: () => Date }).toDate()
    : new Date(String(value));
  return Number.isNaN(date.getTime()) ? '—' : new Intl.DateTimeFormat('en-UG', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}
function dateTimestamp(value: unknown) {
  if (!value) return 0;
  if (typeof value === 'object' && value && 'toDate' in value && typeof (value as { toDate?: unknown }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate().getTime();
  }
  const timestamp = new Date(String(value)).getTime();
  return Number.isNaN(timestamp) ? 0 : timestamp;
}
function displayStatus(status: unknown) { return asString(status, 'unknown').replace(/([A-Z])/g, ' $1').replace(/^./, (letter) => letter.toUpperCase()); }
function actionError(error: unknown) {
  const message = error instanceof Error ? error.message : 'The action could not be completed.';
  return message;
}
function escapeHtml(value: string) {
  return value.replace(/[&<>'"]/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[character] ?? character);
}
function writeVerificationPreview(popup: Window, result: { url: string; fileName?: string; contentType?: string; size?: number }) {
  const url = escapeHtml(result.url);
  const fileName = escapeHtml(result.fileName || 'Verification document');
  const contentType = escapeHtml(result.contentType || 'Private document');
  const size = typeof result.size === 'number' ? `${Math.max(1, Math.round(result.size / 1024))} KB` : 'Size unavailable';
  const preview = result.contentType === 'application/pdf' || result.contentType?.startsWith('image/')
    ? `<iframe title="${fileName}" src="${url}"></iframe>`
    : '<p>This file type cannot be previewed in the browser. Use the original-file link below.</p>';
  popup.document.open();
  popup.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${fileName}</title><style>body{font:16px system-ui,sans-serif;margin:0;color:#17202a;background:#f5f7fa}header{padding:20px 24px;background:#fff;border-bottom:1px solid #d9e0e7}main{padding:20px 24px}iframe{display:block;width:100%;height:calc(100vh - 150px);min-height:520px;border:1px solid #d9e0e7;background:#fff}a{color:#075985;font-weight:600}</style></head><body><header><h1>${fileName}</h1><p>${contentType} · ${size}</p><a href="${url}" target="_blank" rel="noreferrer">Open the original file</a></header><main>${preview}</main></body></html>`);
  popup.document.close();
}
function currentUserLabel(row: Row) { return asString(row.displayName) || asString(row.email) || row.id; }
function isProtectedAdminIdentity(value: { protectedAdmin?: unknown }) { return value.protectedAdmin === true; }
function isProtectedAdminRow(row: Row, accounts: readonly AdminAccount[]) {
  return row.protectedAdmin === true || accounts.some((account) => account.uid === row.id && account.protectedAdmin === true);
}

function AdminGate({ title, description, action }: { title: string; description: string; action?: ReactNode }) {
  return (
    <div className="mx-auto flex min-h-[60svh] w-full max-w-xl flex-col items-center justify-center gap-5 px-4 py-16 text-center">
      <span className="flex size-14 items-center justify-center rounded-2xl border bg-card"><Lock className="size-6" aria-hidden /></span>
      <div className="flex flex-col gap-2">
        <p className="text-xs font-medium uppercase tracking-[0.16em] text-muted-foreground">Restricted area</p>
        <h1 className="text-3xl font-semibold text-balance">{title}</h1>
        <p className="leading-relaxed text-muted-foreground text-pretty">{description}</p>
      </div>
      {action}
    </div>
  );
}

export function AdminPage() {
  const { configured, loading: authLoading, user, profile, error: authError } = useAuth();
  const verified = Boolean(user && profile?.status === 'active' && profile.role === 'platformAdmin');
  const verifiedAdmin = profile;
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedSection = searchParams.get('section');
  const initialSection: Section = sections.some((item) => item.id === requestedSection) ? requestedSection as Section : 'overview';
  const [section, setSection] = useState<Section>(initialSection);
  const isMainAdmin = verifiedAdmin?.protectedAdmin === true;
  const [data, setData] = useState<AdminData>(emptyData);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [actionErrorText, setActionErrorText] = useState('');
  const [adminAccounts, setAdminAccounts] = useState<AdminAccount[]>([]);
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [bulkStatusBusy, setBulkStatusBusy] = useState(false);
  const [search, setSearch] = useState('');
  const [reportCollection, setReportCollection] = useState('users');
  const [reportFilters, setReportFilters] = useState({ q: '', status: '', region: '', from: '', to: '', sortBy: 'created_at', sortDir: 'desc' });
  const [reportRows, setReportRows] = useState<Row[]>([]);
  const [reportCursor, setReportCursor] = useState<string | null>(null);
  const [reportCurrentCursor, setReportCurrentCursor] = useState<string>('');
  const [reportHistory, setReportHistory] = useState<string[]>([]);
  const [reportMeta, setReportMeta] = useState({ scanned: 0, total: 0, filteredTotal: 0, pageSize: 25, sortBy: 'created_at', sortDir: 'desc' });
  const [reportLoading, setReportLoading] = useState(false);
  const [reportExportLoading, setReportExportLoading] = useState(false);
  const [reportExportScanned, setReportExportScanned] = useState(0);
  const [listing, setListing] = useState<Record<string, string> | null>(null);
  const [listingImageAsset, setListingImageAsset] = useState<InternshipImageAsset | null>(null);
  const [editingListingId, setEditingListingId] = useState('');
  const [imageAssignmentNeedsRetry, setImageAssignmentNeedsRetry] = useState(false);
  const [imageAssignmentRetryBusy, setImageAssignmentRetryBusy] = useState(false);
  const [contentCollection, setContentCollection] = useState<ContentCollection>('events');
  const [contentDraft, setContentDraft] = useState<Record<string, string> | null>(null);
  const [editingContentId, setEditingContentId] = useState('');
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [networkKind, setNetworkKind] = useState<NetworkKind>('organization');
  const [networkDraft, setNetworkDraft] = useState({ name: '', town: '', region: 'Central', contactEmail: '', website: '', status: 'pending', verificationNote: '' });
  const [editingNetworkId, setEditingNetworkId] = useState('');
  const [editingNetworkStatus, setEditingNetworkStatus] = useState('');
  const [networkFormOpen, setNetworkFormOpen] = useState(false);
  const [siteSettingsDraft, setSiteSettingsDraft] = useState('');
  const [openingVerificationDocumentId, setOpeningVerificationDocumentId] = useState('');

  const reload = useCallback(async () => {
    if (!verified) return;
    setLoading(true);
    setLoadError('');
    try {
      const result = await callAdminApi<{ data: AdminData; accounts: AdminAccount[] }>('dashboard', {}, undefined, { timeoutMs: ADMIN_DASHBOARD_TIMEOUT_MS });
      setData(result.data);
      setAdminAccounts(result.accounts);
    } catch (cause) {
      setLoadError(actionError(cause));
    } finally {
      setLoading(false);
    }
  }, [verified]);

  useEffect(() => {
    const nextSection: Section = sections.some((item) => item.id === requestedSection) ? requestedSection as Section : 'overview';
    setSection((current) => current === nextSection ? current : nextSection);
  }, [requestedSection]);

  useEffect(() => { void reload(); }, [reload]);

  async function runCallable(name: string, payload: Record<string, unknown>, successMessage: string) {
    if (!verified) { setActionErrorText('Sign in with an authorized administrator account before continuing.'); return false; }
    setActionErrorText('');
    try {
      await callAdminApi(name, payload);
      toast(successMessage);
      await reload();
      return true;
    } catch (cause) {
      setActionErrorText(actionError(cause));
      return false;
    }
  }

  async function openVerificationDocument(uid: string) {
    if (!verified) { setActionErrorText('Sign in with an authorized administrator account before opening a private document.'); return; }
    const popup = window.open('about:blank', '_blank');
    if (!popup) { setActionErrorText('Allow pop-ups for this site to open the private verification document.'); return; }
    popup.opener = null;
    setOpeningVerificationDocumentId(uid);
    setActionErrorText('');
    try {
      const result = await callAdminApi<{ url: string; fileName?: string; contentType?: string; size?: number }>('createProfileDownload', { uid, kind: 'verificationDocument' });
      writeVerificationPreview(popup, result);
    } catch (cause) {
      popup.close();
      setActionErrorText(actionError(cause));
    } finally {
      setOpeningVerificationDocumentId('');
    }
  }

  function toggleBulkUser(uid: string, selected: boolean) {
    setSelectedUserIds((current) => {
      if (!selected) return current.filter((id) => id !== uid);
      return current.includes(uid) || current.length >= MAX_BULK_ACCOUNT_UPDATES ? current : [...current, uid];
    });
  }

  async function bulkSetAccountStatus(status: 'active' | 'suspended', eligibleRows: Row[]) {
    const targets = eligibleRows.filter((row) => selectedUserIds.includes(row.id) && row.status !== status);
    if (!targets.length) { setActionErrorText('Select at least one eligible account that needs this status change.'); return; }
    const suspend = status === 'suspended';
    if (!window.confirm(`${suspend ? 'Suspend' : 'Reactivate'} ${targets.length} selected account(s)? Each account will be checked and audited separately; protected, administrator, and your own accounts are excluded.`)) return;
    setBulkStatusBusy(true);
    setActionErrorText('');
    let succeeded = 0;
    const failures: string[] = [];
    try {
      for (let index = 0; index < targets.length; index += 4) {
        const batch = targets.slice(index, index + 4);
        const results = await Promise.allSettled(batch.map((row) => callAdminApi('setAccountStatus', { uid: row.id, status })));
        results.forEach((result, offset) => {
          if (result.status === 'fulfilled') succeeded += 1;
          else failures.push(currentUserLabel(batch[offset]));
        });
      }
      setSelectedUserIds([]);
      await reload();
      if (failures.length) setActionErrorText(`Partial result: ${succeeded} account(s) changed; ${failures.length} failed and should be reviewed in the refreshed list. Successful changes were individually audited.`);
      else toast(`${succeeded} account(s) ${suspend ? 'suspended' : 'reactivated'} and audited.`);
    } finally { setBulkStatusBusy(false); }
  }

  const filteredUsers = useMemo(() => {
    const term = search.trim().toLocaleLowerCase();
    return data.users.filter((item) => !term || `${currentUserLabel(item)} ${asString(item.email)} ${asString(item.role)} ${asString(item.status)}`.toLocaleLowerCase().includes(term));
  }, [data.users, search]);
  const filteredListings = useMemo(() => {
    const term = search.trim().toLocaleLowerCase();
    return data.internships.filter((item) => !term || `${asString(item.title)} ${asString(item.host)} ${asString(item.town)} ${asString(item.region)} ${asString(item.status)}`.toLocaleLowerCase().includes(term));
  }, [data.internships, search]);

  if (authLoading) return <Card role="status" aria-live="polite"><p>Checking your account permissions…</p></Card>;
  if (!configured) return <AdminGate title="Admin setup required" description="Administrator sign-in is temporarily unavailable. Please try again later or contact the platform team for help." />;
  if (!user) return <AdminGate title="Sign in required" description={authError || 'Sign in with your authorized administrator account to continue.'} action={<AuthLink className="inline-flex h-9 items-center rounded-lg bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary/90" to="/login">Go to sign in</AuthLink>} />;
  if (!verified) return <AdminGate title="Access denied" description={authError || 'Your account does not have active administrator access. Contact the platform team if you believe this is an error.'} />;

  async function saveListing(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!listing) return;
    if (listing.expectedStartDate && listing.expectedEndDate && listing.expectedEndDate < listing.expectedStartDate) {
      setActionErrorText('The expected end date cannot be before the expected start date.');
      return;
    }
    if (listing.status === 'published' && listing.imageAssetId && listing.imageAssetPublished !== 'true') {
      setActionErrorText('Publish this image in the Media Library before publishing the internship.');
      return;
    }
    if (listing.status === 'published' && !window.confirm('Publish this internship listing so it becomes visible publicly?')) return;
    const imageAssetId = listing.imageAssetId;
    const originalImageAssetId = listing.originalImageAssetId;
    const payload: Record<string, unknown> = { ...listing, slots: Number(listing.slots) };
    delete payload.imageAssetId;
    delete payload.originalImageAssetId;
    delete payload.imageAssetPublished;
    setActionErrorText('');
    let savedId = editingListingId;
    try {
      const result = await callAdminApi<{ record: Row }>('saveInternship', { id: editingListingId || undefined, data: payload });
      savedId = result.record.id;
      clearApiCaches();
      try {
        const slotKey = `placement:${savedId}`;
        // Do not rewrite an unchanged assignment during an ordinary listing edit.
        // Explicit image changes still go through authoritative server validation.
        if (imageAssetId !== originalImageAssetId) {
          if (imageAssetId) await callAdminApi('saveWebsiteImageAssignment', { slotKey, assetId: imageAssetId, status: listing.status === 'published' ? 'published' : 'draft' });
          else if (originalImageAssetId) await callAdminApi('removeWebsiteImageAssignment', { slotKey });
        }
      } catch (cause) {
        setEditingListingId(savedId);
        setListing({ ...listing, originalImageAssetId });
        setImageAssignmentNeedsRetry(true);
        await reload();
        setActionErrorText(`The listing was saved, but its image change was not. No duplicate listing was created. Retry the image change or choose another active image. ${actionError(cause)}`);
        return;
      }
      clearApiCaches();
      toast(editingListingId ? 'Internship updated.' : 'Internship created.');
      await reload();
      setListing(null); setListingImageAsset(null); setEditingListingId(''); setImageAssignmentNeedsRetry(false);
    } catch (cause) {
      setActionErrorText(actionError(cause));
    }
  }

  async function retryImageAssignment() {
    if (!listing || !editingListingId || !imageAssignmentNeedsRetry || imageAssignmentRetryBusy) return;
    setImageAssignmentRetryBusy(true);
    setActionErrorText('');
    const slotKey = `placement:${editingListingId}`;
    try {
      if (listing.imageAssetId) {
        await callAdminApi('saveWebsiteImageAssignment', { slotKey, assetId: listing.imageAssetId, status: listing.status === 'published' ? 'published' : 'draft' });
      } else if (listing.originalImageAssetId) {
        await callAdminApi('removeWebsiteImageAssignment', { slotKey });
      } else {
        setImageAssignmentNeedsRetry(false);
        return;
      }
      setListing((current) => current ? { ...current, originalImageAssetId: current.imageAssetId } : current);
      setImageAssignmentNeedsRetry(false);
      clearApiCaches();
      toast(listing.imageAssetId ? 'Internship image assigned.' : 'Internship image removed.');
      await reload();
    } catch (cause) {
      setActionErrorText(`The listing remains saved, but its image change still needs attention. ${actionError(cause)}`);
    } finally {
      setImageAssignmentRetryBusy(false);
    }
  }

  async function archiveListing(item: Row) {
    const title = asString(item.title, asString(item.role));
    if (!window.confirm(`Archive “${title}”? It will no longer appear publicly. Linked applications, placements, and their history will be preserved.`)) return;
    await runCallable('saveInternship', { id: item.id, data: { ...item, status: 'archived' } }, 'Listing archived. Related records were preserved.');
  }

  async function deleteListing(item: Row) {
    const title = asString(item.title, asString(item.role));
    if (!window.confirm(`Permanently delete “${title}”? This cannot be undone. If applications, placements, or other records are linked, deletion will be blocked and nothing will be removed. Use Archive to close it while preserving history.`)) return;
    await runCallable('deleteInternship', { id: item.id }, 'Listing deleted.');
  }

  async function beginEditListing(item: Row) {
    setImageAssignmentNeedsRetry(false);
    setActionErrorText('');
    try {
      const result = await callAdminApi<{ slots: { key: string; assignment: { assetId: string; asset: InternshipImageAsset | null } | null }[] }>('getAdminWebsiteImageSlots');
      const assignment = result.slots.find((slot) => slot.key === `placement:${item.id}`)?.assignment ?? null;
      const nextListing = { ...listingDefaults, ...Object.fromEntries(Object.entries(item).map(([key, value]) => [key, String(value ?? '')])) };
      nextListing.applicationDeadline = dateInputValue(item.applicationDeadline);
      nextListing.expectedStartDate = dateInputValue(item.expectedStartDate);
      nextListing.expectedEndDate = dateInputValue(item.expectedEndDate);
      nextListing.imageAssetId = assignment?.assetId ?? '';
      nextListing.originalImageAssetId = assignment?.assetId ?? '';
      nextListing.imageAssetPublished = assignment?.asset?.status === 'published' ? 'true' : 'false';
      setListingImageAsset(assignment?.asset ?? null);
      setListing(nextListing); setEditingListingId(item.id);
    } catch (cause) {
      setActionErrorText(`Could not load the current internship image. Refresh and try again. ${actionError(cause)}`);
    }
  }

  async function saveContent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!contentDraft) return;
    const payload = { ...contentDraft };
    if (contentCollection === 'events') payload.startAt = new Date(payload.startAt).toISOString();
    if (payload.status === 'published' && !window.confirm('Publish this content so it appears on the public site?')) return;
    const ok = await runCallable('savePublicContent', { collection: contentCollection, id: editingContentId || undefined, data: payload }, editingContentId ? 'Content updated.' : 'Content created.');
    if (ok) { setContentDraft(null); setEditingContentId(''); }
  }

  async function saveNetwork(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (networkDraft.status === 'verified' && !window.confirm(`Verify this ${networkKind}? Only verified records may be linked to privileged user accounts.`)) return;
    const ok = await runCallable('saveNetworkRecord', { kind: networkKind, id: editingNetworkId || undefined, expectedStatus: editingNetworkId ? editingNetworkStatus : undefined, data: networkDraft }, editingNetworkId ? 'Affiliation record updated.' : 'Affiliation record created.');
    if (ok) { setNetworkDraft({ name: '', town: '', region: 'Central', contactEmail: '', website: '', status: 'pending', verificationNote: '' }); setEditingNetworkId(''); setEditingNetworkStatus(''); setNetworkFormOpen(false); }
  }

  async function saveSiteSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    let parsed: unknown;
    try { parsed = JSON.parse(siteSettingsDraft); } catch { setActionErrorText('Site settings must be valid JSON.'); return; }
    const socialError = parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? validateSocialLinks((parsed as Record<string, unknown>).socialLinks)
      : 'Site settings must be a JSON object.';
    if (socialError) { setActionErrorText(socialError); return; }
    const settings = mergeSiteSettings(parsed);
    const rawWhatsAppNumber = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>).whatsappNumber : '';
    if (typeof rawWhatsAppNumber === 'string' && rawWhatsAppNumber.trim() && !normalizeWhatsAppNumber(rawWhatsAppNumber)) {
      setActionErrorText('Enter a valid international WhatsApp number, for example +256 700 123 456.');
      return;
    }
    if (settings.status === 'published' && !window.confirm('Publish these site settings so they become visible on the public site?')) return;
    const ok = await runCallable('saveSiteSettings', { data: settings }, 'Site settings saved.');
    if (ok) setSiteSettingsDraft(JSON.stringify(settings, null, 2));
  }

  const roleStatusRow = (row: Row) => (
    <tr key={row.id}>
      <td><input type="checkbox" aria-label={`Select ${currentUserLabel(row)} for bulk account status`} checked={selectedUserIds.includes(row.id)} disabled={bulkStatusBusy || (selectedUserIds.length >= MAX_BULK_ACCOUNT_UPDATES && !selectedUserIds.includes(row.id)) || isProtectedAdminRow(row, adminAccounts) || row.role === 'platformAdmin' || row.id === verifiedAdmin?.uid || !['active', 'suspended'].includes(asString(row.status))} onChange={(event) => toggleBulkUser(row.id, event.target.checked)} /></td>
      <td><strong>{currentUserLabel(row)}</strong><br /><span className="muted small">{asString(row.email, 'No email')}</span></td>
      <td>{row.id}</td>
      <td>
        {row.role === 'platformAdmin' ? <Tag tone="accent">{isProtectedAdminRow(row, adminAccounts) ? 'Protected full admin' : 'Platform admin · role locked'}</Tag> : isProtectedAdminRow(row, adminAccounts) ? <Tag tone="accent">Protected identity · grant admin access above</Tag> : (
          <label className="inline-label" htmlFor={`role-${row.id}`}>
            <span className="sr-only">Role for {currentUserLabel(row)}</span>
            <select id={`role-${row.id}`} value={asString(row.role, 'student')} onChange={(event) => {
              const nextRole = event.target.value as AccountRole;
              if (window.confirm(`Change ${currentUserLabel(row)}'s role to ${roleLabels[nextRole]}?`)) void runCallable('setUserRole', { uid: row.id, role: nextRole }, 'User role updated.');
            }}>
              {(['student', 'hostSupervisor', 'universityCoordinator', 'institutionAdmin'] as AccountRole[]).map((role) => <option key={role} value={role}>{roleLabels[role]}</option>)}
            </select>
          </label>
        )}
      </td>
      <td>{row.role === 'platformAdmin' ? 'Operator-managed' : isProtectedAdminRow(row, adminAccounts) ? 'Protected · no in-app affiliation changes' : (() => {
        const organizations = data.organizations.filter((item) => item.status === 'verified');
        const institutions = data.institutions.filter((item) => item.status === 'verified');
        const organizationId = asString(row.organizationId);
        const institutionId = asString(row.institutionId);
        const currentValue = row.role === 'hostSupervisor'
          ? (organizationId ? `organization:${organizationId}` : '')
          : ['universityCoordinator', 'institutionAdmin'].includes(asString(row.role))
            ? (institutionId ? `institution:${institutionId}` : '')
            : organizationId
              ? `organization:${organizationId}`
              : institutionId ? `institution:${institutionId}` : '';
        const allowedKinds: NetworkKind[] = row.role === 'hostSupervisor' ? ['organization'] : ['institution'];
        return <label className="inline-label" htmlFor={`affiliation-${row.id}`}><span className="sr-only">Verified organisation or institution for {currentUserLabel(row)}</span><select id={`affiliation-${row.id}`} value={currentValue} onChange={(event) => {
          const [kind, affiliationId] = event.target.value.split(':', 2);
          if (!affiliationId || (kind !== 'organization' && kind !== 'institution') || event.target.value === currentValue) return;
          const records = kind === 'organization' ? organizations : institutions;
          const label = asString(records.find((item) => item.id === affiliationId)?.name, affiliationId);
          if (window.confirm(`Link ${currentUserLabel(row)} to verified ${kind} “${label}”?`)) void runCallable('setUserAffiliation', { uid: row.id, kind, affiliationId }, 'Verified affiliation linked.');
        }}><option value="">Choose verified affiliation</option>{allowedKinds.includes('organization') && <optgroup label="Host organisations">{organizations.map((item) => <option key={`organization:${item.id}`} value={`organization:${item.id}`}>{asString(item.name)} · {asString(item.town)}</option>)}</optgroup>}{allowedKinds.includes('institution') && <optgroup label="Institutions">{institutions.map((item) => <option key={`institution:${item.id}`} value={`institution:${item.id}`}>{asString(item.name)} · {asString(item.town)}</option>)}</optgroup>}</select></label>;
      })()}</td>
      <td><Tag tone={row.status === 'active' ? 'success' : 'warning'}>{displayStatus(row.status)}</Tag></td>
      <td>{isProtectedAdminRow(row, adminAccounts)
        ? row.status === 'active'
          ? <Tag tone="accent">Protected</Tag>
          : <Button size="small" variant="secondary" onClick={() => {
            if (window.confirm(`Reactivate protected administrator account for ${currentUserLabel(row)}?`)) void runCallable('setAccountStatus', { uid: row.id, status: 'active' }, 'Protected account reactivated.');
          }}>Reactivate protected account</Button>
        : row.role === 'platformAdmin' ? 'Operator-managed' : !['active', 'suspended'].includes(asString(row.status)) ? <Tag tone="warning">Review required</Tag> : <Button size="small" variant={row.status === 'suspended' ? 'secondary' : 'danger'} onClick={() => {
        const next = row.status === 'suspended' ? 'active' : 'suspended';
        const ok = window.confirm(`${next === 'suspended' ? 'Suspend' : 'Reactivate'} ${currentUserLabel(row)}? This will ${next === 'suspended' ? 'block account sign-in' : 'restore account sign-in'}.`);
        if (ok) void runCallable('setAccountStatus', { uid: row.id, status: next }, `Account ${next === 'suspended' ? 'suspended' : 'reactivated'}.`);
      }}>{row.status === 'suspended' ? 'Reactivate' : 'Suspend'}</Button>}</td>
    </tr>
  );

  function renderOverview() {
    const appStatuses = data.metrics.applications?.byStatus ?? {};
    const pendingApps = ['applied', 'underReview', 'shortlisted'].reduce((total, status) => total + (appStatuses[status] ?? 0), 0);
    const pendingLogs = data.metrics.logbookEntries?.byStatus?.pending ?? 0;
    const newEnquiries = data.metrics.enquiries?.byStatus?.new ?? 0;
    const draftListings = data.metrics.internships?.byStatus?.draft ?? 0;
    const requestQueue = data.metrics.placementRequests?.byStatus?.pending ?? 0;
    const studentMetric = data.metrics.users;
    const applicationStatusSummary = Object.entries(appStatuses).map(([status, count]) => `${displayStatus(status)} ${count}`).join(' · ') || 'No applications';
    const pendingOrganizations = data.metrics.organizations?.byStatus?.pending ?? 0;
    const pendingInstitutions = data.metrics.institutions?.byStatus?.pending ?? 0;
    const completedPlacements = data.metrics.placements?.byStatus?.completed ?? 0;
    const activePlacements = data.metrics.placements?.byStatus?.active ?? 0;
    const pendingRegistrations = data.users.filter((item) => item.status === 'pending' && ['hostSupervisor', 'universityCoordinator'].includes(asString(item.role))).sort((a, b) => dateTimestamp(b.createdAt) - dateTimestamp(a.createdAt));
    const attentionRows = [
      { label: 'Applications', value: pendingApps },
      { label: 'Host placement requests', value: requestQueue },
      { label: 'Logbook entries', value: pendingLogs },
      { label: 'New enquiries', value: newEnquiries },
      { label: 'Draft internship listings', value: draftListings },
    ];
    return <>
      <p className="text-sm leading-relaxed text-muted-foreground">Overview totals and status breakdowns come from the administrator database aggregate. Operational lists are intentionally bounded recent summaries; use Reports &amp; search for complete cursor-paginated collections.</p>
      <section className="flex flex-col gap-3" aria-label="People and partner metrics">
        <SectionLabel>People and partners</SectionLabel>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <StatTile label="Students" value={studentMetric?.students ?? studentMetric?.byRole?.student ?? 0} hint="All profiles whose current role is student" />
          <StatTile label="Students placed / seeking" value={`${studentMetric?.placedStudents ?? 0} / ${studentMetric?.seekingStudents ?? 0}`} hint="Learners with active or completed placements vs remaining student profiles" />
          <StatTile label="Registered accounts" value={data.metrics.users?.total ?? 0} hint="Exact database total" />
          <StatTile label="Host organisations pending review" value={pendingOrganizations} hint={`${data.metrics.organizations?.byStatus?.verified ?? 0} verified`} />
          <StatTile label="Institutions pending review" value={pendingInstitutions} hint={`${data.metrics.institutions?.byStatus?.verified ?? 0} verified`} />
        </div>
      </section>
      <section className="flex flex-col gap-3" aria-label="Placement metrics">
        <SectionLabel>Placements</SectionLabel>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <StatTile label="Published listings / open slots" value={`${data.metrics.internships?.byStatus?.published ?? 0} / ${data.metrics.internships?.availableSlots ?? 0}`} hint={`${draftListings} drafts; slots reflect current published listings`} />
          <StatTile label="Active / completed placements" value={`${activePlacements} / ${completedPlacements}`} hint="Database-wide placement status totals" />
          <StatTile label="Applications by status" value={data.metrics.applications?.total ?? 0} hint={applicationStatusSummary} />
          <StatTile label="Applications to review" value={pendingApps} hint="Applied, under review, or shortlisted" />
          <StatTile label="Host placement requests" value={requestQueue} hint="Awaiting administrator review" />
        </div>
      </section>
      <section className="flex flex-col gap-3" aria-label="Review and verification metrics">
        <SectionLabel>Review and verification</SectionLabel>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <StatTile label="Logbook review activity" value={data.metrics.logbookEntries?.total ?? 0} hint={`${pendingLogs} pending · ${data.metrics.logbookEntries?.byStatus?.returned ?? 0} returned · ${data.metrics.logbookEntries?.byStatus?.signed ?? 0} signed`} />
          <StatTile label="Registration reviews" value={pendingRegistrations.length} hint="Host and university accounts pending" />
          <StatTile label="Verified hosts" value={data.metrics.organizations?.byStatus?.verified ?? 0} hint="Verified organisation records" />
          <StatTile label="Verified institutions" value={data.metrics.institutions?.byStatus?.verified ?? 0} hint="Verified institution records" />
          <StatTile label="Open enquiries" value={newEnquiries} hint="Submitted contact and partnership requests" />
        </div>
      </section>
      <Panel title="Registration review queue" description="Review submitted details and private verification documents before activating privileged account access." action={<Tag tone={pendingRegistrations.length ? 'warning' : 'success'}>{pendingRegistrations.length} pending</Tag>}>
        {pendingRegistrations.length ? <div className="table-wrap"><table>
          <thead><tr><th>Applicant</th><th>Requested access</th><th>Affiliation</th><th>Submitted</th><th>Verification document</th><th>Decision</th></tr></thead>
          <tbody>{pendingRegistrations.map((item) => {
            const role = asString(item.role);
            const affiliation = role === 'hostSupervisor' ? asString(item.organizationName, asString(item.organizationId, '—')) : asString(item.institutionName, asString(item.institutionId, '—'));
            const noteKey = `registration-${item.id}`;
            return <tr key={item.id}>
              <td><strong>{currentUserLabel(item)}</strong><br /><span className="muted small">{asString(item.email)} · {asString(item.phone)}</span></td>
              <td>{roleLabels[role as AccountRole] ?? role}</td>
              <td>{affiliation}<br /><span className="muted small">{asString(item.town)} · {asString(item.region)} · {asString(item.contactEmail)}</span></td>
              <td>{dateLabel(item.createdAt)}</td>
              <td>{['hostSupervisor', 'universityCoordinator'].includes(role) ? <Button size="small" variant="secondary" disabled={Boolean(openingVerificationDocumentId)} onClick={() => void openVerificationDocument(item.id)}>{openingVerificationDocumentId === item.id ? 'Opening…' : 'Review document'}</Button> : <span className="muted">Not required</span>}</td>
              <td><label className="sr-only" htmlFor={noteKey}>Review reason for {currentUserLabel(item)}</label><textarea id={noteKey} rows={2} maxLength={1500} placeholder="Optional approval note; required for rejection" value={reviewNotes[noteKey] ?? ''} onChange={(event) => setReviewNotes({ ...reviewNotes, [noteKey]: event.target.value })} /><div className="cluster"><Button size="small" variant="primary" onClick={() => { if (window.confirm(`Approve ${currentUserLabel(item)}? This verifies the linked affiliation and activates the account.`)) void runCallable('reviewRegistration', { uid: item.id, decision: 'approved', note: reviewNotes[noteKey] ?? '' }, 'Registration approved.'); }}>Approve</Button><Button size="small" variant="danger" onClick={() => { if (!(reviewNotes[noteKey] ?? '').trim()) { setActionErrorText('Enter a rejection reason before rejecting a registration.'); return; } if (window.confirm(`Reject ${currentUserLabel(item)}? The account and linked affiliation will remain inaccessible.`)) void runCallable('reviewRegistration', { uid: item.id, decision: 'rejected', note: reviewNotes[noteKey] ?? '' }, 'Registration rejected.'); }}>Reject</Button></div></td>
            </tr>;
          })}</tbody>
        </table></div> : <EmptyState title="No pending registrations">New host and university registrations will appear here after email confirmation.</EmptyState>}
        <p className="text-xs leading-relaxed text-muted-foreground">Private verification files open through short-lived signed URLs. Student profiles activate after email confirmation; staff and coordinator registrations remain pending until an administrator approves them.</p>
      </Panel>
      <section className="grid gap-6 lg:grid-cols-2" aria-label="Review queues and recent activity">
        <Panel title="Awaiting attention" action={<Tag tone="warning">Review queue</Tag>}>
          <ul className="flex flex-col">
            {attentionRows.map((row) => <li key={row.label} className="flex items-center justify-between gap-3 border-b py-2.5 text-sm last:border-0"><span>{row.label}</span><strong className="tabular-nums">{row.value}</strong></li>)}
          </ul>
          <p className="text-xs leading-relaxed text-muted-foreground">Use Reports &amp; search for complete cursor-paginated collections and CSV exports.</p>
        </Panel>
        <Panel title="Recent admin activity" action={<Button size="small" variant="quiet" onClick={() => setSection('audit')}>Open audit log</Button>}>
          {data.auditLogs.length ? <div className="flex flex-col">{data.auditLogs.slice().sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? ''))).slice(0, 8).map((item) => <div className="flex flex-col gap-0.5 border-b py-2.5 last:border-0" key={item.id}><strong className="text-sm">{displayStatus(item.action)}</strong><span className="text-xs text-muted-foreground">{asString(item.targetType)} · {asString(item.targetId)}</span><time className="text-xs text-muted-foreground">{dateLabel(item.createdAt)}</time></div>)}</div> : <EmptyState title="No admin actions recorded yet">Important actions will appear here after the first audited changes.</EmptyState>}
        </Panel>
      </section>
    </>;
  }

  function renderPlacementRequests() {
    const term = search.trim().toLocaleLowerCase();
    const records = data.placementRequests.filter((item) => !term || `${asString(item.organizationName)} ${asString(item.titleOrField)} ${asString(item.town)} ${asString(item.region)} ${asString(item.status)}`.toLocaleLowerCase().includes(term));
    return <section className="stack"><div><h2>Host placement requests</h2><p className="muted small">Review requests, ask for clarification, approve to create a draft listing, then publish through the controlled workflow.</p></div>
      <label className="admin-search" htmlFor="placement-request-search">Search placement requests<input id="placement-request-search" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Organisation, field, location, or status" /></label>
      <Card>{records.length ? <div className="table-wrap"><table><thead><tr><th>Request</th><th>Requirements and schedule</th><th>Host supervisor</th><th>Status</th><th>Review / action</th></tr></thead><tbody>{records.map((item) => {
        const status = asString(item.status, 'pending');
        const noteKey = `request-${item.id}`;
        const canReview = status === 'pending' || status === 'underReview';
        return <tr key={item.id}><td><strong>{asString(item.titleOrField)}</strong><br /><span className="muted small">{asString(item.organizationName)} · {asString(item.town)}, {asString(item.region)} · {String(item.internsRequired ?? 0)} intern(s)</span><br /><span className="muted small">{asString(item.compensation, 'No stipend or transport details supplied')}</span></td>
          <td>{asString(item.requiredProgramsSkills)}<br /><span className="muted small">{String(item.durationWeeks ?? '—')} weeks · starts {asString(item.expectedStartDate)} · deadline {asString(item.applicationDeadline)}</span><br /><span className="muted small">{asString(item.additionalRequirements)}</span></td>
          <td>{asString(item.supervisorName)}<br /><a href={`mailto:${asString(item.supervisorEmail)}`}>{asString(item.supervisorEmail)}</a><br /><span className="muted small">{asString(item.supervisorPhone)}</span></td>
          <td><Tag tone={status === 'published' ? 'success' : status === 'rejected' ? 'accent' : status === 'changesRequested' ? 'warning' : 'neutral'}>{displayStatus(status)}</Tag>{typeof item.reviewNote === 'string' && item.reviewNote && <p className="muted small">{item.reviewNote}</p>}</td>
          <td><div className="form-stack">{canReview && <><label>Review note<textarea rows={2} maxLength={1500} value={reviewNotes[noteKey] ?? ''} onChange={(event) => setReviewNotes({ ...reviewNotes, [noteKey]: event.target.value })} /></label><div className="cluster">{status === 'pending' && <Button size="small" variant="secondary" onClick={() => void runCallable('reviewPlacementRequest', { requestId: item.id, status: 'underReview', note: reviewNotes[noteKey] ?? '' }, 'Request moved into review.')}>Start review</Button>}<Button size="small" variant="secondary" onClick={() => { if (window.confirm('Return this request to the host with your clarification note?')) void runCallable('reviewPlacementRequest', { requestId: item.id, status: 'changesRequested', note: reviewNotes[noteKey] ?? '' }, 'Clarification requested.'); }}>Request changes</Button><Button size="small" variant="danger" onClick={() => { if (window.confirm('Reject this host placement request?')) void runCallable('reviewPlacementRequest', { requestId: item.id, status: 'rejected', note: reviewNotes[noteKey] ?? '' }, 'Placement request rejected.'); }}>Reject</Button><Button size="small" variant="primary" onClick={() => { if (window.confirm('Approve this request and create a draft listing for administrator review?')) void runCallable('reviewPlacementRequest', { requestId: item.id, status: 'approved', note: reviewNotes[noteKey] ?? '' }, 'Request approved; a draft listing is ready for review.'); }}>Approve</Button></div></>}{status === 'approved' && <><span className="muted small">Draft listing: {asString(item.listingId, 'linked')}</span><Button size="small" variant="primary" onClick={() => { if (window.confirm('Publish this approved listing for student applications?')) void runCallable('publishPlacementRequest', { requestId: item.id }, 'Placement request published.'); }}>Publish listing</Button></>}{status === 'published' && <Link className="button button--secondary button--small" to="/internships">View public listings</Link>}</div></td></tr>;
      })}</tbody></table></div> : <EmptyState title="No placement requests">Verified hosts’ requests will appear here for review before a public listing can be created.</EmptyState>}</Card>
    </section>;
  }

  function renderInternships() {
    return <section className="stack">
      <div className="section-heading"><div><h2>Internship listings</h2><p className="muted small">Only published listings appear to the public.</p></div><Button variant="primary" onClick={() => { setListing({ ...listingDefaults }); setListingImageAsset(null); setEditingListingId(''); setImageAssignmentNeedsRetry(false); }}>Create listing</Button></div>
      <label className="admin-search" htmlFor="admin-listing-search">Search listings<input id="admin-listing-search" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Title, host, town, region, or status" /></label>
      {listing && <Card className="admin-editor"><div className="cluster cluster--between"><h3>{editingListingId ? 'Edit internship' : 'New internship'}</h3><Button size="small" variant="quiet" onClick={() => { setListing(null); setListingImageAsset(null); setImageAssignmentNeedsRetry(false); }}>Close form</Button></div>
        <form className="form-stack" onSubmit={saveListing}>
          <div className="form-row"><label>Listing title<input required maxLength={140} value={listing.title} onChange={(e) => setListing({ ...listing, title: e.target.value })} /></label><label>Host organisation<select required value={listing.organizationId} onChange={(e) => { const selected = data.organizations.find((organization) => organization.id === e.target.value); setListing({ ...listing, organizationId: e.target.value, host: asString(selected?.name, listing.host) }); }}><option value="">Choose a host organisation</option>{listing.organizationId && !data.organizations.some((organization) => organization.id === listing.organizationId) && <option value={listing.organizationId}>Linked host record · {listing.organizationId}</option>}{data.organizations.map((organization) => <option key={organization.id} value={organization.id}>{asString(organization.name)} · {displayStatus(organization.status)}</option>)}</select></label></div>
          <label>Host display name<input required={!listing.organizationId} readOnly={Boolean(listing.organizationId)} maxLength={160} value={listing.host} onChange={(e) => setListing({ ...listing, host: e.target.value })} /></label>
          <p className="form-hint">Public internship listings must belong to a verified host organisation. Manage verification in Partners &amp; affiliations.</p>
          <div className="form-row"><label>Role<input required maxLength={140} value={listing.role} onChange={(e) => setListing({ ...listing, role: e.target.value })} /></label><label>Town or district<input required maxLength={100} value={listing.town} onChange={(e) => setListing({ ...listing, town: e.target.value })} /></label></div>
          <div className="form-row"><label>Region<select value={listing.region} onChange={(e) => setListing({ ...listing, region: e.target.value })}>{['Central', 'Eastern', 'Northern', 'Western'].map((region) => <option key={region}>{region}</option>)}</select></label><label>Support<select value={listing.support} onChange={(e) => setListing({ ...listing, support: e.target.value })}>{['Paid', 'Transport', 'Unpaid'].map((support) => <option key={support}>{support}</option>)}</select></label></div>
          <AdminInternshipImageField value={listing.imageAssetId} listingStatus={listing.status} currentAsset={listingImageAsset} onChange={(assetId, published) => setListing((current) => current ? { ...current, imageAssetId: assetId, imageAssetPublished: String(published) } : current)} />{imageAssignmentNeedsRetry && <div className="cluster"><p className="form-hint">The listing is already saved. Retry attaches or removes its image without creating another listing.</p><Button type="button" size="small" variant="secondary" disabled={imageAssignmentRetryBusy} onClick={() => void retryImageAssignment()}>{imageAssignmentRetryBusy ? 'Retrying image…' : 'Retry image change'}</Button></div>}
          <div className="form-row"><label>Duration (weeks)<input type="number" min="1" max="104" step="1" value={listing.durationWeeks} onChange={(e) => setListing({ ...listing, durationWeeks: e.target.value })} placeholder="e.g. 12" /></label><label>Application deadline<input type="date" value={listing.applicationDeadline} onChange={(e) => setListing({ ...listing, applicationDeadline: e.target.value })} /></label></div>
          <div className="form-row"><label>Expected start date<input type="date" value={listing.expectedStartDate} onChange={(e) => setListing({ ...listing, expectedStartDate: e.target.value })} /></label><label>Expected end date<input type="date" value={listing.expectedEndDate} onChange={(e) => setListing({ ...listing, expectedEndDate: e.target.value })} /></label></div>
          <div className="form-row"><label>Available slots<input type="number" min="0" max="1000" step="1" required value={listing.slots} onChange={(e) => setListing({ ...listing, slots: e.target.value })} /></label><label>Publication status<select value={listing.status} onChange={(e) => setListing({ ...listing, status: e.target.value })}>{['draft', 'published', 'archived'].map((status) => <option key={status} value={status}>{displayStatus(status)}</option>)}</select></label></div>
          <div className="form-row"><label>Named supervisor (public)<input maxLength={120} value={listing.supervisorName} onChange={(e) => setListing({ ...listing, supervisorName: e.target.value })} placeholder="e.g. Dr. A. Namatovu" /></label><label>Coordinator visit timing<input maxLength={40} value={listing.coordinatorVisitWeek} onChange={(e) => setListing({ ...listing, coordinatorVisitWeek: e.target.value })} placeholder="e.g. Week 6" /></label></div>
          <label>Coordinator visit purpose<input maxLength={240} value={listing.coordinatorVisitPurpose} onChange={(e) => setListing({ ...listing, coordinatorVisitPurpose: e.target.value })} placeholder="e.g. Mid-placement progress visit" /></label>
          <label>Description<textarea maxLength={3000} rows={4} value={listing.description} onChange={(e) => setListing({ ...listing, description: e.target.value })} /></label>
          <label>Requirements<textarea maxLength={2000} rows={3} value={listing.requirements} onChange={(e) => setListing({ ...listing, requirements: e.target.value })} /></label>
          <p className="form-hint">Validation and publication permissions are enforced by the server-side API. Publishing requires confirmation.</p><Button type="submit" variant="primary">{editingListingId ? 'Save changes' : 'Create listing'}</Button>
        </form>
      </Card>}
      <Card><div className="table-wrap"><table><thead><tr><th>Listing</th><th>Location</th><th>Duration</th><th>Expected dates</th><th>Deadline</th><th>Slots</th><th>Status</th><th>Actions</th></tr></thead><tbody>{filteredListings.map((item) => <tr key={item.id}><td><strong>{asString(item.title, asString(item.role))}</strong><br /><span className="muted small">{asString(item.host)}</span></td><td>{asString(item.town)} · {asString(item.region)}</td><td>{item.durationWeeks ? `${String(item.durationWeeks)} weeks` : 'Not listed'}</td><td><span>Start: {formatCalendarDate(asString(item.expectedStartDate), 'en-UG', 'medium') || 'Not listed'}</span><br /><span>End: {formatCalendarDate(asString(item.expectedEndDate), 'en-UG', 'medium') || 'Not listed'}</span></td><td>{formatCalendarDate(asString(item.applicationDeadline), 'en-UG', 'medium') || 'Not listed'}</td><td>{String(item.slots ?? 0)}</td><td><Tag tone={item.status === 'published' ? 'success' : 'warning'}>{displayStatus(item.status)}</Tag></td><td><div className="cluster"><Button size="small" onClick={() => void beginEditListing(item)}>Edit</Button>{item.status !== 'archived' && <Button size="small" variant="secondary" onClick={() => void archiveListing(item)}>Archive</Button>}<Button size="small" variant="danger" onClick={() => void deleteListing(item)}>Delete</Button></div></td></tr>)}</tbody></table></div>{filteredListings.length === 0 && <EmptyState title="No listings found">Create a draft listing or adjust your search.</EmptyState>}</Card>
    </section>;
  }

  function renderOperations() {
    return <section className="stack">
      <div><h2>Applications and placement progress</h2><p className="muted small">Review applications and see active placements. Accepting an application creates a placement record.</p></div>
      <Card><h3>Application review</h3>{data.applications.length ? <div className="table-wrap"><table><thead><tr><th>Application</th><th>Student</th><th>Listing</th><th>Status</th><th>Decision</th></tr></thead><tbody>{data.applications.map((item) => <tr key={item.id}><td>{item.id}<br /><span className="muted small">{dateLabel(item.createdAt)}</span></td><td>{asString(item.studentName, asString(item.studentUid))}</td><td>{asString(item.internshipTitle, asString(item.internshipId))}</td><td><Tag>{displayStatus(item.status)}</Tag></td><td><div className="form-stack"><label>Review note<textarea rows={2} maxLength={1000} value={reviewNotes[item.id] ?? ''} onChange={(e) => setReviewNotes({ ...reviewNotes, [item.id]: e.target.value })} /></label><div className="cluster">{['underReview', 'shortlisted', 'rejected', 'accepted'].map((decision) => <Button key={decision} size="small" variant={decision === 'rejected' ? 'danger' : decision === 'accepted' ? 'primary' : 'secondary'} disabled={!['applied', 'underReview', 'shortlisted'].includes(asString(item.status))} onClick={() => { if (window.confirm(`${displayStatus(decision)} this application?${decision === 'accepted' ? ' This creates a placement record.' : ''}`)) void runCallable('reviewApplication', { applicationId: item.id, status: decision, note: reviewNotes[item.id] ?? '' }, `Application marked ${displayStatus(decision).toLowerCase()}.`); }}>{displayStatus(decision)}</Button>)}</div></div></td></tr>)}</tbody></table></div> : <EmptyState title="No applications yet">Applications will appear here after students submit an application to a published listing.</EmptyState>}</Card>
      <div className="grid grid--two"><Card><h3>Logbook entries awaiting review</h3>{data.logbookEntries.filter((item) => item.status === 'pending').length ? <div className="table-wrap"><table><thead><tr><th>Entry</th><th>Student</th><th>Week / hours</th><th>Review</th></tr></thead><tbody>{data.logbookEntries.filter((item) => item.status === 'pending').map((item) => <tr key={item.id}><td><strong>{asString(item.topic, item.id)}</strong><br /><span className="muted small">{asString(item.tasks)}</span></td><td>{asString(item.studentUid)}</td><td>Week {String(item.week ?? '—')} · {String(item.hours ?? '—')} hrs</td><td><label>Note<textarea rows={2} maxLength={1000} value={reviewNotes[`log-${item.id}`] ?? ''} onChange={(e) => setReviewNotes({ ...reviewNotes, [`log-${item.id}`]: e.target.value })} /></label><Button size="small" variant="secondary" className="mt-8" onClick={() => { if (window.confirm('Return this entry to the student for correction? Admins cannot sign on behalf of supervisors.')) void runCallable('reviewLogbookEntry', { entryId: item.id, decision: 'returned', note: reviewNotes[`log-${item.id}`] ?? '' }, 'Entry returned for correction.'); }}>Return for correction</Button></td></tr>)}</tbody></table></div> : <EmptyState title="No pending entries">No logbook entries are currently awaiting review.</EmptyState>}<p className="form-hint">Admins may return entries, but only the assigned supervisor may sign them.</p></Card>
        <Card><h3>Placement progress</h3>{data.placements.length ? <div className="table-wrap"><table><thead><tr><th>Placement</th><th>Student</th><th>Supervisor assignment</th><th>Status</th></tr></thead><tbody>{data.placements.map((item) => {
          const eligibleSupervisors = data.users.filter((userRow) => typeof item.organizationId === 'string' && Boolean(item.organizationId) && userRow.role === 'hostSupervisor' && userRow.status === 'active' && userRow.organizationId === item.organizationId && data.organizations.some((organization) => organization.id === userRow.organizationId && organization.status === 'verified'));
          const reasonKey = `placement-${item.id}`;
          const reason = (reviewNotes[reasonKey] ?? '').trim();
          const submitStatus = (status: 'completed' | 'cancelled' | 'archived') => {
            if (status !== 'completed' && !reason) { setActionErrorText('Enter a reason before cancelling or archiving a placement.'); return; }
            if (window.confirm(`${displayStatus(status)} this placement?`)) void runCallable('setPlacementStatus', { placementId: item.id, status, reason }, `Placement ${displayStatus(status).toLowerCase()}.`);
          };
          return <tr key={item.id}><td>{asString(item.internshipTitle, asString(item.id))}</td><td>{asString(item.studentUid)}</td><td><label className="inline-label" htmlFor={`supervisor-${item.id}`}><span className="sr-only">Supervisor assigned to placement {item.id}</span><select id={`supervisor-${item.id}`} value={asString(item.supervisorUid)} onChange={(event) => {
            const supervisorUid = event.target.value || null;
            if (supervisorUid === (asString(item.supervisorUid) || null)) return;
            const supervisor = supervisorUid ? eligibleSupervisors.find((userRow) => userRow.id === supervisorUid) : undefined;
            const label = supervisor ? `Assign ${currentUserLabel(supervisor)}` : 'Clear the supervisor assignment';
            if (window.confirm(`${label} for this placement?`)) void runCallable('assignPlacementSupervisor', { placementId: item.id, supervisorUid, reason }, supervisor ? 'Placement supervisor assigned.' : 'Placement supervisor cleared.');
          }}><option value="">Not assigned</option>{eligibleSupervisors.map((supervisor) => <option key={supervisor.id} value={supervisor.id}>{currentUserLabel(supervisor)} · {asString(supervisor.organizationId)}</option>)}</select></label><label className="sr-only" htmlFor={`placement-reason-${item.id}`}>Placement action reason</label><textarea id={`placement-reason-${item.id}`} rows={2} maxLength={2000} value={reviewNotes[reasonKey] ?? ''} onChange={(event) => setReviewNotes({ ...reviewNotes, [reasonKey]: event.target.value })} placeholder="Reason for change or closure" /></td><td><Tag>{displayStatus(item.status)}</Tag><div className="cluster mt-8">{item.status === 'active' && <><Button size="small" variant="secondary" onClick={() => submitStatus('completed')}>Complete</Button><Button size="small" variant="danger" onClick={() => submitStatus('cancelled')}>Cancel</Button></>}{['completed', 'cancelled'].includes(asString(item.status)) && <Button size="small" variant="secondary" onClick={() => submitStatus('archived')}>Archive</Button>}</div><span className="muted small">{item.completedAt ? `Completed ${dateLabel(item.completedAt)}` : item.cancelledAt ? `Cancelled ${dateLabel(item.cancelledAt)}` : item.archivedAt ? `Archived ${dateLabel(item.archivedAt)}` : 'Active placement'}</span></td></tr>;
        })}</tbody></table></div> : <EmptyState title="No placements yet">Accepted applications will create placement records.</EmptyState>}<p className="form-hint">Only active supervisors linked to a verified, matching host organisation can be assigned.</p></Card></div>
    </section>;
  }

  function renderUsers() {
    const term = search.trim().toLocaleLowerCase();
    const filteredAdminAccounts = adminAccounts.filter((account) => !term || `${account.displayName} ${account.email} ${account.uid} ${account.profileRole ?? ''} ${account.status} ${account.isAdmin ? 'admin' : 'user'}`.toLocaleLowerCase().includes(term));
    const eligibleRows = filteredUsers.filter((row) => !isProtectedAdminRow(row, adminAccounts) && row.role !== 'platformAdmin' && row.id !== verifiedAdmin?.uid && ['active', 'suspended'].includes(asString(row.status)));
    const selectableIds = eligibleRows.slice(0, MAX_BULK_ACCOUNT_UPDATES).map((row) => row.id);
    const allSelectableChecked = selectableIds.length > 0 && selectableIds.every((id) => selectedUserIds.includes(id));
    const selectedActiveCount = eligibleRows.filter((row) => selectedUserIds.includes(row.id) && row.status === 'active').length;
    const selectedSuspendedCount = eligibleRows.filter((row) => selectedUserIds.includes(row.id) && row.status === 'suspended').length;
    return <section className="stack"><div><h2>User profiles and access</h2><p className="muted small">Link each user to a verified host organisation or institution first, then assign the matching supervisor or coordinator role. Administrator access is assigned after the Supabase email has been verified.</p></div><label className="admin-search" htmlFor="admin-user-search">Search users<input id="admin-user-search" type="search" value={search} onChange={(event) => { setSelectedUserIds([]); setSearch(event.target.value); }} placeholder="Name, email, account ID, role, or status" /></label>
      <Card><div className="cluster cluster--between"><div><h3>Administrator access</h3><p className="muted small">Protected administrator identities cannot be revoked or edited in this dashboard. Their initial access still requires a confirmed Supabase email and an authorized administrator grant.</p></div><Tag tone="accent">Verified</Tag></div>{adminAccounts.length ? <div className="table-wrap"><table><thead><tr><th>Registered account</th><th>Account ID</th><th>Access</th><th>Profile status</th><th>Action</th></tr></thead><tbody>{filteredAdminAccounts.map((account) => <tr key={account.uid}><td><strong>{account.displayName || account.email || account.uid}</strong><br /><span className="muted small">{account.email || 'No email'}{account.emailVerified ? ' · verified' : ' · unverified'}</span></td><td>{account.uid}</td><td>{isProtectedAdminIdentity(account) ? <Tag tone="accent">{account.isAdmin ? 'Protected full admin' : 'Protected identity'}</Tag> : account.isAdmin ? <Tag tone="accent">Admin</Tag> : <Tag>Standard account</Tag>}</td><td><Tag tone={account.status === 'active' ? 'success' : 'warning'}>{displayStatus(account.status)}</Tag></td><td>{isProtectedAdminIdentity(account) ? <Tag tone="accent">Protected</Tag> : !isMainAdmin ? <span className="muted small">Main Administrator only</span> : <Button size="small" variant={account.isAdmin ? 'danger' : 'secondary'} disabled={account.uid === verifiedAdmin?.uid} onClick={() => { const next = !account.isAdmin; if (window.confirm(`${next ? 'Grant administrator access to' : 'Revoke administrator access from'} ${account.displayName || account.email || account.uid}?`)) void runCallable('setAdminAccess', { uid: account.uid, admin: next }, next ? 'Administrator access granted.' : 'Administrator access revoked.'); }}>{account.isAdmin ? 'Revoke admin' : 'Grant admin'}</Button>}</td></tr>)}</tbody></table></div> : <EmptyState title="No registered accounts found">No registered administrator accounts are available to show.</EmptyState>}{adminAccounts.length > 0 && filteredAdminAccounts.length === 0 && <EmptyState title="No matching accounts">Adjust the search to find an account.</EmptyState>}<p className="form-hint">Administrator access can only be changed by a Main Administrator. You cannot grant or remove your own administrator access. A protected account that is suspended can only be reactivated.</p></Card>
      <Card className="stack"><div className="cluster cluster--between"><label><input type="checkbox" aria-label="Select first 20 eligible visible accounts" checked={allSelectableChecked} disabled={!selectableIds.length || bulkStatusBusy} onChange={() => setSelectedUserIds(allSelectableChecked ? selectedUserIds.filter((id) => !selectableIds.includes(id)) : [...new Set([...selectedUserIds, ...selectableIds])].slice(0, MAX_BULK_ACCOUNT_UPDATES))} /> Select first {MAX_BULK_ACCOUNT_UPDATES} eligible visible accounts</label><span className="muted small">{selectedUserIds.length} selected · limit {MAX_BULK_ACCOUNT_UPDATES}</span></div><div className="cluster"><Button size="small" variant="danger" disabled={bulkStatusBusy || selectedActiveCount === 0} onClick={() => void bulkSetAccountStatus('suspended', eligibleRows)}>{bulkStatusBusy ? 'Applying…' : `Suspend selected (${selectedActiveCount})`}</Button><Button size="small" variant="secondary" disabled={bulkStatusBusy || selectedSuspendedCount === 0} onClick={() => void bulkSetAccountStatus('active', eligibleRows)}>{bulkStatusBusy ? 'Applying…' : `Reactivate selected (${selectedSuspendedCount})`}</Button></div><p className="form-hint">Only active or suspended standard accounts are selectable. Platform administrator, protected, and your own identities remain excluded. Each status change is separately authorized and audited; a partial result is reported explicitly.</p></Card>
      <Card><div className="table-wrap"><table><thead><tr><th>Select</th><th>User</th><th>Account ID</th><th>Role</th><th>Verified affiliation</th><th>Status</th><th>Account action</th></tr></thead><tbody>{filteredUsers.map(roleStatusRow)}</tbody></table></div>{filteredUsers.length === 0 && <EmptyState title="No user profiles found">Profiles appear after users complete verified-email registration.</EmptyState>}<p className="form-hint">This is the current action queue. Use Reports &amp; search for complete server-paginated user records and exact totals.</p></Card></section>;
  }

  function renderPartners() {
    const records = networkKind === 'organization' ? data.organizations : data.institutions;
    return <section className="stack"><div className="section-heading"><div><h2>Partner organisations and institutions</h2><p className="muted small">Organisations must be verified before they can be linked to accounts. Unverified records remain private.</p></div><Button variant="primary" onClick={() => { setNetworkDraft({ name: '', town: '', region: 'Central', contactEmail: '', website: '', status: 'pending', verificationNote: '' }); setEditingNetworkId(''); setEditingNetworkStatus(''); setNetworkFormOpen(true); }}>Add {networkKind === 'organization' ? 'host organisation' : 'institution'}</Button></div>
      <label>Record type<select value={networkKind} onChange={(event) => { setNetworkKind(event.target.value as NetworkKind); setEditingNetworkId(''); setEditingNetworkStatus(''); setNetworkFormOpen(false); setNetworkDraft({ name: '', town: '', region: 'Central', contactEmail: '', website: '', status: 'pending', verificationNote: '' }); }}><option value="organization">Host organisations</option><option value="institution">Institutions</option></select></label>
      {networkFormOpen ? <Card className="admin-editor"><div className="cluster cluster--between"><h3>{editingNetworkId ? 'Edit affiliation record' : 'New affiliation record'}</h3><Button size="small" variant="quiet" onClick={() => { setNetworkDraft({ name: '', town: '', region: 'Central', contactEmail: '', website: '', status: 'pending', verificationNote: '' }); setEditingNetworkId(''); setEditingNetworkStatus(''); setNetworkFormOpen(false); }}>Close form</Button></div><form className="form-stack" onSubmit={saveNetwork}><label>Name<input required maxLength={180} value={networkDraft.name} onChange={(event) => setNetworkDraft({ ...networkDraft, name: event.target.value })} /></label><div className="form-row"><label>Town or district<input required maxLength={100} value={networkDraft.town} onChange={(event) => setNetworkDraft({ ...networkDraft, town: event.target.value })} /></label><label>Region<select value={networkDraft.region} onChange={(event) => setNetworkDraft({ ...networkDraft, region: event.target.value })}>{['Central', 'Eastern', 'Northern', 'Western'].map((region) => <option key={region}>{region}</option>)}</select></label></div><label>Contact email<input type="email" maxLength={254} value={networkDraft.contactEmail} onChange={(event) => setNetworkDraft({ ...networkDraft, contactEmail: event.target.value })} /></label>{networkKind === 'institution' && <label>Public website<input type="url" maxLength={500} value={networkDraft.website} onChange={(event) => setNetworkDraft({ ...networkDraft, website: event.target.value })} placeholder="https://example.org" /></label>}<label>Verification status<select value={networkDraft.status} onChange={(event) => setNetworkDraft({ ...networkDraft, status: event.target.value })}><option value="pending">Pending review</option><option value="verified">Verified</option><option value="rejected">Rejected</option></select></label><label>Verification note<textarea rows={3} maxLength={1500} value={networkDraft.verificationNote} onChange={(event) => setNetworkDraft({ ...networkDraft, verificationNote: event.target.value })} placeholder="Explain the decision; required when rejecting" /></label><p className="form-hint">Only verified institutions and host organisations appear publicly and receive their authoritative badge. Decisions are recorded and stale decisions are rejected.</p><Button type="submit" variant="primary">Save record</Button></form></Card> : null}
      <Card><div className="table-wrap"><table><thead><tr><th>Name</th><th>Location</th><th>Contact</th><th>Status</th><th>Action</th></tr></thead><tbody>{records.map((item) => <tr key={item.id}><td><strong>{asString(item.name)}</strong><br /><span className="muted small">{item.id}</span></td><td>{asString(item.town)} · {asString(item.region)}</td><td>{asString(item.contactEmail, '—')}{networkKind === 'institution' && asString(item.website) && <><br /><a href={asString(item.website)} target="_blank" rel="noreferrer">Website</a></>}</td><td><Tag tone={item.status === 'verified' ? 'success' : item.status === 'rejected' ? 'warning' : 'neutral'}>{displayStatus(item.status)}</Tag>{asString(item.verificationNote) && <p className="muted small">{asString(item.verificationNote)}</p>}</td><td><Button size="small" onClick={() => { setNetworkDraft({ name: asString(item.name), town: asString(item.town), region: asString(item.region, 'Central'), contactEmail: asString(item.contactEmail), website: asString(item.website), status: asString(item.status, 'pending'), verificationNote: asString(item.verificationNote) }); setEditingNetworkId(item.id); setEditingNetworkStatus(asString(item.status, 'pending')); setNetworkFormOpen(true); }}>Edit / verify</Button></td></tr>)}</tbody></table></div>{records.length === 0 && <EmptyState title={`No ${networkKind === 'organization' ? 'organisations' : 'institutions'} yet`}>Create a record, verify it, then link users in the Users section.</EmptyState>}</Card>
    </section>;
  }

  function renderSkills() {
    return <section className="stack"><div><h2>Skills and supervisor endorsements</h2><p className="muted small">Review student practice scores and supervisor endorsements here. Administrators cannot endorse skills on a supervisor’s behalf.</p></div><Card>{data.skills.length ? <div className="table-wrap"><table><thead><tr><th>Student</th><th>Skill</th><th>Practice estimate</th><th>Endorsements</th></tr></thead><tbody>{data.skills.map((item) => { const endorsements = Array.isArray(item.endorsements) ? item.endorsements as Record<string, unknown>[] : []; return <tr key={`${item.studentUid}-${item.skillId}`}><td>{asString(data.users.find((userRow) => userRow.id === item.studentUid)?.displayName, asString(data.users.find((userRow) => userRow.id === item.studentUid)?.email, asString(item.studentUid)))}</td><td><strong>{asString(item.name)}</strong></td><td>{String(item.practicePercent ?? 0)}%</td><td>{endorsements.length ? endorsements.map((endorsement, index) => <div className="activity-row" key={`${asString(endorsement.placementId)}-${index}`}><strong>{asString(endorsement.note)}</strong><span className="muted small">Supervisor {asString(endorsement.supervisorUid)} · placement {asString(endorsement.placementId)}</span><time className="muted small">{dateLabel(endorsement.createdAt)}</time></div>) : <span className="muted">No verified endorsements</span>}</td></tr>; })}</tbody></table></div> : <EmptyState title="No student skills found">Student practice scores and supervisor endorsements will appear here as they are added.</EmptyState>}<p className="form-hint">Showing up to 200 student skill entries and up to 20 endorsements per skill. Students’ CVs and reports remain private.</p></Card></section>;
  }

  function renderContent() {
    const items = data[contentCollection];
    return <section className="stack"><div className="section-heading"><div><h2>Manage public content</h2><p className="muted small">Draft content is private. Publishing makes approved content visible on the matching public page.</p></div><Button variant="primary" onClick={() => { setContentDraft({ ...contentDefaults[contentCollection] }); setEditingContentId(''); }}>Create {contentCollection === 'faqs' ? 'FAQ' : contentCollection.slice(0, -1)}</Button></div>
      <label>Content type<select value={contentCollection} onChange={(event) => { setContentCollection(event.target.value as ContentCollection); setContentDraft(null); setEditingContentId(''); }}>{(['events', 'resources', 'faqs', 'templates', 'news', 'testimonials'] as ContentCollection[]).map((name) => <option key={name} value={name}>{name[0].toUpperCase() + name.slice(1)}</option>)}</select></label>
      {contentDraft && <Card className="admin-editor"><div className="cluster cluster--between"><h3>{editingContentId ? 'Edit content' : 'New content'}</h3><Button size="small" variant="quiet" onClick={() => setContentDraft(null)}>Close form</Button></div><form className="form-stack" onSubmit={saveContent}>{contentFields[contentCollection].map((field) => <label key={field.name}>{field.label}{field.multiline ? <textarea required maxLength={field.name === 'body' || field.name === 'answer' ? 10000 : 3000} rows={5} value={contentDraft[field.name] ?? ''} onChange={(event) => setContentDraft({ ...contentDraft, [field.name]: event.target.value })} /> : <input required type={field.type ?? 'text'} value={contentDraft[field.name] ?? ''} onChange={(event) => setContentDraft({ ...contentDraft, [field.name]: event.target.value })} />}</label>)}<label>Publication status<select value={contentDraft.status} onChange={(event) => setContentDraft({ ...contentDraft, status: event.target.value })}>{['draft', 'published', 'archived'].map((status) => <option key={status} value={status}>{displayStatus(status)}</option>)}</select></label><Button type="submit" variant="primary">{editingContentId ? 'Save content' : 'Create content'}</Button></form></Card>}
      <Card><div className="table-wrap"><table><thead><tr><th>Content</th><th>Category / location</th><th>Status</th><th>Updated</th><th>Actions</th></tr></thead><tbody>{items.map((item) => { const title = asString(item.title, asString(item.question)); const editValues: Record<string, string> = { ...contentDefaults[contentCollection] }; for (const key of Object.keys(editValues)) editValues[key] = asString(item[key], key === 'startAt' ? '' : editValues[key]); if (contentCollection === 'events' && editValues.startAt) editValues.startAt = new Date(editValues.startAt).toISOString().slice(0, 16); return <tr key={item.id}><td><strong>{title}</strong><br /><span className="muted small">{asString(item.body, asString(item.answer, asString(item.description))).slice(0, 90)}</span></td><td>{asString(item.category, asString(item.venue))}</td><td><Tag tone={item.status === 'published' ? 'success' : 'warning'}>{displayStatus(item.status)}</Tag></td><td>{dateLabel(item.updatedAt)}</td><td><div className="cluster"><Button size="small" onClick={() => { setContentDraft({ ...editValues, status: asString(item.status, 'draft') }); setEditingContentId(item.id); }}>Edit</Button><Button size="small" variant="danger" onClick={() => { if (window.confirm(`Delete “${title}”? This cannot be undone.`)) void runCallable('deletePublicContent', { collection: contentCollection, id: item.id }, 'Content deleted.'); }}>Delete</Button></div></td></tr>; })}</tbody></table></div>{items.length === 0 && <EmptyState title={`No ${contentCollection} yet`}>Create a draft, review it, and publish when it is ready for the public site.</EmptyState>}</Card>
    </section>;
  }

  function renderSiteSettings() {
    const source = data.siteSettings ?? defaultSiteSettings;
    let whatsAppSettings: Record<string, unknown> = source;
    try {
      const parsed: unknown = siteSettingsDraft ? JSON.parse(siteSettingsDraft) : source;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) whatsAppSettings = parsed as Record<string, unknown>;
    } catch { /* Keep the last stored controls usable while the JSON editor is being corrected. */ }
    const updateWhatsAppSetting = (key: 'whatsappNumber' | 'whatsappMessage' | 'status', value: string) => {
      let next: Record<string, unknown> = { ...source };
      try {
        const parsed: unknown = siteSettingsDraft ? JSON.parse(siteSettingsDraft) : source;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) next = { ...parsed as Record<string, unknown> };
      } catch { /* Start from the last saved settings if the JSON text is currently invalid. */ }
      next[key] = value;
      setSiteSettingsDraft(JSON.stringify(next, null, 2));
    };
    const phone = typeof whatsAppSettings.whatsappNumber === 'string' ? whatsAppSettings.whatsappNumber : '';
    const greeting = typeof whatsAppSettings.whatsappMessage === 'string' ? whatsAppSettings.whatsappMessage : defaultSiteSettings.whatsappMessage;
    const normalizedPhone = normalizeWhatsAppNumber(phone);
    const previewUrl = whatsappChatUrl(phone, greeting);
    const socialLinks = Array.isArray(whatsAppSettings.socialLinks) ? whatsAppSettings.socialLinks.filter((item): item is SiteSocialLink => Boolean(item && typeof item === 'object' && typeof (item as SiteSocialLink).platform === 'string' && typeof (item as SiteSocialLink).url === 'string')).map((item, index) => ({ platform: item.platform, url: item.url, enabled: item.enabled !== false, order: item.order ?? index, placements: item.placements ?? ['footer'] })) : [];
    const updateSocialLinks = (nextLinks: SiteSocialLink[]) => {
      let next: Record<string, unknown> = { ...source };
      try { const parsed: unknown = siteSettingsDraft ? JSON.parse(siteSettingsDraft) : source; if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) next = { ...parsed as Record<string, unknown> }; } catch { /* Keep the last saved settings while JSON is being corrected. */ }
      next.socialLinks = nextLinks;
      setSiteSettingsDraft(JSON.stringify(next, null, 2));
    };
    const addSocialLink = () => updateSocialLinks([...socialLinks, { platform: 'website', url: '', enabled: true, order: socialLinks.length, placements: ['footer'] }]);
    const publicationStatus = whatsAppSettings.status === 'draft' || whatsAppSettings.status === 'archived' || whatsAppSettings.status === 'published' ? whatsAppSettings.status : 'draft';
    return <section className="stack"><div><h2>Manage public site settings</h2><p className="muted small">Edit the brand, navigation, homepage, regional copy, resources, legal pages, and footer from one validated settings record. Draft and archived versions stay private; publishing requires confirmation.</p></div>
      <Card className="admin-editor"><form className="form-stack" onSubmit={saveSiteSettings}><h3>Footer social links</h3><p className="muted small">Add up to twelve HTTPS social links. Select a platform and enter its destination URL; the public footer automatically supplies the recognisable platform icon and accessible name after publishing.</p><div className="stack stack--tight">{socialLinks.map((item, index) => <div className="social-editor-row" key={`${item.platform}-${index}`}><label>Platform<select value={item.platform} onChange={(event) => updateSocialLinks(socialLinks.map((link, linkIndex) => linkIndex === index ? { ...link, platform: event.target.value as SocialPlatform } : link))}>{socialPlatforms.map((platform) => <option key={platform} value={platform}>{socialPlatformLabels[platform]}</option>)}</select></label><label>Destination URL<input required type="url" pattern="https://.*" value={item.url} onChange={(event) => updateSocialLinks(socialLinks.map((link, linkIndex) => linkIndex === index ? { ...link, url: event.target.value } : link))} placeholder="https://example.com/your-page" /></label><label>Order<input type="number" min="0" max="999" value={item.order ?? index} onChange={(event) => updateSocialLinks(socialLinks.map((link, linkIndex) => linkIndex === index ? { ...link, order: Number(event.target.value) } : link))} /></label><label className="checkbox-label"><input type="checkbox" checked={item.enabled !== false} onChange={(event) => updateSocialLinks(socialLinks.map((link, linkIndex) => linkIndex === index ? { ...link, enabled: event.target.checked } : link))} /> Enabled</label><label>Placements<select multiple value={item.placements ?? ['footer']} onChange={(event) => updateSocialLinks(socialLinks.map((link, linkIndex) => linkIndex === index ? { ...link, placements: [...event.target.selectedOptions].map((option) => option.value as typeof socialPlacements[number]) } : link))}>{socialPlacements.map((placement) => <option key={placement} value={placement}>{placement[0].toUpperCase() + placement.slice(1)}</option>)}</select></label><Button type="button" size="small" variant="danger" onClick={() => updateSocialLinks(socialLinks.filter((_, linkIndex) => linkIndex !== index))}>Remove</Button></div>)}{socialLinks.length === 0 && <p className="form-hint">No social links configured. Add one to show it in the public footer.</p>}</div><div className="cluster"><Button type="button" size="small" variant="secondary" disabled={socialLinks.length >= 12} onClick={addSocialLink}>Add social link</Button></div><h3>WhatsApp floating button</h3><p className="muted small">The public button uses the published number. Enter an international number with an optional +, spaces, parentheses, or hyphens (for Uganda, +256 700 123 456); leave it blank to hide the button.</p><div className="form-row"><label>WhatsApp number<input type="tel" inputMode="tel" autoComplete="off" maxLength={40} value={phone} onChange={(event) => updateWhatsAppSetting('whatsappNumber', event.target.value)} placeholder="+256 700 123 456" /></label><label>Prefilled message<input maxLength={500} value={greeting} onChange={(event) => updateWhatsAppSetting('whatsappMessage', event.target.value)} /></label><label>Publication status<select aria-label="Site settings publication status" value={publicationStatus} onChange={(event) => updateWhatsAppSetting('status', event.target.value)}><option value="draft">Draft (private)</option><option value="published">Published (public)</option><option value="archived">Archived (private)</option></select></label></div><p className="form-hint" role="status">{normalizedPhone ? <>Saved destination number: <strong>+{normalizedPhone}</strong>{previewUrl && <> · <a href={previewUrl} target="_blank" rel="noopener noreferrer">Open preview</a></>}</> : phone.trim() ? 'This number is not valid yet. Use 8–15 international digits, including the country code.' : 'No WhatsApp contact is configured; the public button is hidden.'}</p><label>Site settings JSON<textarea required rows={32} value={siteSettingsDraft || JSON.stringify(mergeSiteSettings(source), null, 2)} onChange={(event) => setSiteSettingsDraft(event.target.value)} spellCheck={false} /></label><p className="form-hint">The server validates every field, internal link, social URL, region, legal section, and publication status before saving. The public API exposes only the published projection.</p><div className="cluster"><Button type="submit" variant="primary">Save site settings</Button><Button type="button" variant="secondary" onClick={() => setSiteSettingsDraft(JSON.stringify(defaultSiteSettings, null, 2))}>Load defaults</Button></div></form></Card>
    </section>;
  }

  function renderFeatureManagement() {
    const source = data.siteSettings ?? defaultSiteSettings;
    const features = Array.isArray(source.features) ? source.features : defaultSiteSettings.features;
    const saveFeature = async (feature: (typeof defaultSiteSettings.features)[number], enabled: boolean) => {
      if (feature.protected) { setActionErrorText('Essential authentication, security and compliance features cannot be disabled.'); return; }
      const next = mergeSiteSettings({ ...source, features: features.map((item) => item.key === feature.key ? { ...item, enabled } : item) });
      await runCallable('saveSiteSettings', { data: next }, `${feature.label} ${enabled ? 'enabled' : 'disabled'}.`);
    };
    return <section className="stack"><div><h2>Feature management</h2><p className="muted small">Enable or disable eligible public features from the same audited site-settings record. Protected authentication, security and compliance controls are always enabled.</p></div><Card className="stack">{features.map((feature) => <div className="cluster cluster--between" key={feature.key}><div><strong>{feature.label}</strong><p className="muted small">{feature.description}</p><code>{feature.key}</code></div><label className="checkbox-label"><input type="checkbox" checked={feature.enabled} disabled={feature.protected} onChange={(event) => void saveFeature(feature, event.target.checked)} /> {feature.protected ? 'Protected' : feature.enabled ? 'Enabled' : 'Disabled'}</label></div>)}</Card><Card><p className="form-hint">Feature changes are persisted, validated server-side, and audited. Public visitors only receive the published feature configuration.</p></Card></section>;
  }

  function renderEnquiries() {
    return <section className="stack"><div><h2>Contact and partnership enquiries</h2><p className="muted small">Submitted contact details are visible only to authorized administrators.</p></div><Card>{data.enquiries.length ? <div className="table-wrap"><table><thead><tr><th>Enquiry</th><th>Contact</th><th>Message</th><th>Status</th><th>Update</th></tr></thead><tbody>{data.enquiries.map((item) => <tr key={item.id}><td><strong>{displayStatus(item.kind)}</strong><br /><span className="muted small">{dateLabel(item.createdAt)}</span></td><td>{asString(item.name, asString(item.contactName))}<br /><a href={`mailto:${asString(item.email)}`}>{asString(item.email)}</a>{typeof item.institution === 'string' && <><br />{asString(item.institution)} · {asString(item.town)}</>}</td><td>{asString(item.message, asString(item.interest))}</td><td><Tag tone={item.status === 'resolved' ? 'success' : 'warning'}>{displayStatus(item.status)}</Tag></td><td><select aria-label={`Update enquiry ${item.id}`} value={asString(item.status, 'new')} onChange={(event) => void runCallable('resolveEnquiry', { id: item.id, status: event.target.value }, 'Enquiry status updated.')}><option value="new">New</option><option value="inProgress">In progress</option><option value="resolved">Resolved</option></select></td></tr>)}</tbody></table></div> : <EmptyState title="No enquiries received">Submitted contact and partnership requests will appear here.</EmptyState>}</Card></section>;
  }

  async function loadAdminReport(cursor?: string) {
    if (!verified) return;
    setReportLoading(true);
    setLoadError('');
    try {
      const result = await callAdminApi<{ records: Row[]; nextCursor: string | null; scanned: number; total: number; filteredTotal: number; pageSize: number; sortBy: string; sortDir: string }>('adminQueryRecords', {
        collection: reportCollection, ...reportFilters, ...(cursor ? { cursor } : {}), pageSize: 25,
      });
      setReportRows(result.records);
      setReportCurrentCursor(cursor || '');
      setReportCursor(result.nextCursor);
      setReportMeta({ scanned: result.scanned, total: result.total, filteredTotal: result.filteredTotal, pageSize: result.pageSize, sortBy: result.sortBy, sortDir: result.sortDir });
    } catch (cause) { setActionErrorText(actionError(cause)); }
    finally { setReportLoading(false); }
  }
  async function exportReportCsv() {
    if (!reportRows.length || reportExportLoading) return;
    const collection = reportCollection;
    const filters = { ...reportFilters };
    setReportExportLoading(true);
    setReportExportScanned(0);
    setActionErrorText('');
    try {
      const exportRows: Row[] = [];
      let cursor: string | undefined;
      let expectedTotal: number | undefined;
      let expectedFilteredTotal: number | undefined;
      do {
        const result = await callAdminApi<{ records: Row[]; nextCursor: string | null; total: number; filteredTotal: number }>('adminQueryRecords', {
          collection, ...filters, ...(cursor ? { cursor } : {}), pageSize: 100,
        });
        if (expectedTotal === undefined) {
          expectedTotal = result.total; expectedFilteredTotal = result.filteredTotal;
          setReportMeta((current) => ({ ...current, total: result.total, filteredTotal: result.filteredTotal }));
        }
        else if (result.total !== expectedTotal || result.filteredTotal !== expectedFilteredTotal) throw new Error('The matching record count changed during export. Run the report again and retry.');
        exportRows.push(...result.records);
        setReportExportScanned(exportRows.length);
        cursor = result.nextCursor || undefined;
        if (expectedFilteredTotal !== undefined && exportRows.length > expectedFilteredTotal) throw new Error('The result set changed during export. Run the report again and retry.');
      } while (cursor);
      if (exportRows.length !== expectedFilteredTotal) throw new Error('The export did not include every matching record. Run the report again and retry.');
      const fields = Array.from(new Set(exportRows.flatMap((row) => Object.keys(row).filter((key) => !/cv|document|private|storage|token|secret/i.test(key)))));
      const csv = ['\uFEFF' + fields.map(csvCell).join(','), ...exportRows.map((row) => fields.map((key) => csvCell(row[key])).join(','))].join('\r\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url; anchor.download = `internshipnodes-${collection}-filtered.csv`; anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch (cause) { setActionErrorText(actionError(cause)); }
    finally { setReportExportLoading(false); }
  }
  function renderReports() {
    return <section className="stack"><div><h2>Platform reports and record search</h2><p className="muted small">Search and filter records on the server by date, status, region, sort field, and direction. Results are paged in groups of 25 with exact filtered totals. CSV export retrieves every matching page and omits private document and storage fields.</p></div>
      <Card className="stack"><div className="form-row"><label>Record type<select value={reportCollection} onChange={(event) => { setReportCollection(event.target.value); setReportRows([]); setReportCursor(null); setReportHistory([]); }}><option value="users">Students and accounts</option><option value="organizations">Host organisations</option><option value="institutions">Institutions</option><option value="placementRequests">Placement requests</option><option value="internships">Listings</option><option value="applications">Applications</option><option value="placements">Placements</option><option value="logbookEntries">Logbook entries</option><option value="enquiries">Enquiries</option><option value="auditLogs">Audit records</option></select></label><label>Search<input value={reportFilters.q} maxLength={120} onChange={(event) => setReportFilters({ ...reportFilters, q: event.target.value })} placeholder="Name, location, title, or ID" /></label></div>
        <div className="form-row"><label>Status<input value={reportFilters.status} maxLength={40} onChange={(event) => setReportFilters({ ...reportFilters, status: event.target.value })} placeholder="Any status" /></label><label>Region<select value={reportFilters.region} onChange={(event) => setReportFilters({ ...reportFilters, region: event.target.value })}><option value="">All regions</option>{['Central', 'Eastern', 'Northern', 'Western'].map((region) => <option key={region}>{region}</option>)}</select></label></div>
        <div className="form-row"><label>Created from<input type="date" value={reportFilters.from} onChange={(event) => setReportFilters({ ...reportFilters, from: event.target.value ? `${event.target.value}T00:00:00.000Z` : '' })} /></label><label>Created through<input type="date" value={reportFilters.to.slice(0, 10)} onChange={(event) => setReportFilters({ ...reportFilters, to: event.target.value ? `${event.target.value}T23:59:59.999Z` : '' })} /></label><label>Sort field<select value={reportFilters.sortBy} onChange={(event) => setReportFilters({ ...reportFilters, sortBy: event.target.value })}><option value="created_at">Created</option><option value="name">Name</option><option value="title">Title</option><option value="status">Status</option></select></label><label>Direction<select value={reportFilters.sortDir} onChange={(event) => setReportFilters({ ...reportFilters, sortDir: event.target.value })}><option value="desc">Descending</option><option value="asc">Ascending</option></select></label></div>
        <div className="cluster"><Button variant="primary" disabled={reportLoading || reportExportLoading} onClick={() => { setReportHistory([]); void loadAdminReport(); }}>{reportLoading ? 'Searching…' : 'Run report'}</Button><Button variant="secondary" disabled={!reportRows.length || reportLoading || reportExportLoading} onClick={() => void exportReportCsv()}>{reportExportLoading ? `Exporting ${reportExportScanned} of ${reportMeta.filteredTotal}…` : 'Export all matching records (CSV)'}</Button></div>
      </Card>
      {(reportRows.length > 0 || reportCursor) && <Card><p className="form-hint">{reportRows.length} records shown · {reportMeta.filteredTotal} matching of {reportMeta.total} total records. CSV export includes all matching pages and confirms the exact filtered count.</p><div className="table-wrap"><table><thead><tr><th>Record</th><th>Status / role</th><th>Region</th><th>Created</th><th>ID</th></tr></thead><tbody>{reportRows.map((row) => <tr key={row.id}><td><strong>{asString(row.displayName, asString(row.name, asString(row.title, asString(row.internshipTitle, asString(row.topic, asString(row.action, asString(row.email, row.id)))))))}</strong></td><td>{displayStatus(row.status ?? row.role ?? row.kind ?? '—')}</td><td>{asString(row.region, '—')}</td><td>{dateLabel(row.createdAt)}</td><td>{row.id}</td></tr>)}</tbody></table></div><div className="cluster cluster mt-12"><Button size="small" variant="secondary" disabled={!reportHistory.length || reportLoading || reportExportLoading} onClick={() => { const previous = reportHistory.at(-1); setReportHistory((history) => history.slice(0, -1)); void loadAdminReport(previous || undefined); }}>Previous page</Button><Button size="small" variant="secondary" disabled={!reportCursor || reportLoading || reportExportLoading} onClick={() => { const currentCursor = reportCursor; if (currentCursor) setReportHistory((history) => [...history, reportCurrentCursor]); void loadAdminReport(currentCursor || undefined); }}>Next page</Button></div></Card>}
      {!reportRows.length && !reportCursor && !reportLoading && <EmptyState title="No report results">Run a report to search records with server-side filters. CSV includes all matching records and omits private document/storage fields.</EmptyState>}
    </section>;
  }
  function renderAudit() {
    return <AdminAuditCenter />;
  }

  const sectionContent: Record<Section, () => React.ReactNode> = { overview: () => <>{renderOverview()}<StudentServiceAdminQueue /></>, referenceWorkspace: () => <AdminReferenceWorkspace data={data} />, reports: renderReports, health: () => <AdminOperationalHealth />, logbookOversight: () => <AdminLogbookOversight verified={verified} />, universityOversight: () => <AdminOperationalCenter category="supervision" />, assessmentOversight: () => <AdminOperationalCenter category="assessments" />, notificationOperations: () => <AdminOperationalCenter category="notifications" />, integrationOperations: () => <AdminOperationalCenter category="integrations" />, hostWorkflows: () => <AdminWorkflowQueues />, placementRequests: renderPlacementRequests, internships: renderInternships, operations: renderOperations, users: renderUsers, partners: renderPartners, skills: renderSkills, content: renderContent, legalPolicies: () => <AdminLegalPoliciesPage />, media: () => <AdminMediaLibrary />, email: () => <AdminEmailManagement />, sitePages: () => <AdminSitePagesPanel />, siteSettings: renderSiteSettings, featureManagement: renderFeatureManagement, enquiries: renderEnquiries, audit: renderAudit };
  const meta = sectionMeta[section];
  const reviewCount = data.users.filter((item) => item.status === 'pending' && ['hostSupervisor', 'universityCoordinator'].includes(asString(item.role))).length;
  return <AdminWorkspace
    active={section}
    sections={sections}
    onSelect={(id) => { const nextSection = id as Section; setSection(nextSection); setSearchParams((current) => { const next = new URLSearchParams(current); next.set('section', nextSection); return next; }, { replace: true }); setSearch(''); setActionErrorText(''); }}
    eyebrow={meta.eyebrow}
    title={section === 'overview' ? 'Command centre' : sections.find((item) => item.id === section)?.label || 'Operations'}
    description={meta.description}
    email={verifiedAdmin?.email || user?.email || ''}
    refreshing={loading}
    onRefresh={() => void reload()}
    counts={{ overview: reviewCount }}
  >
    <div className="flex items-start gap-3 rounded-xl border bg-card p-4 text-sm">
      <ShieldCheck className="mt-0.5 size-4 shrink-0 text-verify-inst" aria-hidden />
      <p><strong className="font-medium">Admin controls.</strong> <span className="text-muted-foreground">Only authorized administrators can change accounts and listings. Every action is audited.</span></p>
    </div>
    {loading && <p role="status" aria-live="polite" className="flex items-center gap-2 text-sm text-muted-foreground"><Spinner /> Loading the latest admin records…</p>}
    {loadError && <InlineError title="Could not load admin records." description={loadError} action={<Button size="small" onClick={() => void reload()}>Try again</Button>} />}
    {actionErrorText && <InlineError title="Action not completed" description={actionErrorText} action={<Button size="small" variant="quiet" onClick={() => setActionErrorText('')}>Dismiss</Button>} />}
    {sectionContent[section]()}
    <p className="text-xs leading-relaxed text-muted-foreground">Headline statistics are loaded from authorized server responses. Complete collection search, sorting, pagination, and exact totals are available under Reports &amp; search.</p>
  </AdminWorkspace>;
}
