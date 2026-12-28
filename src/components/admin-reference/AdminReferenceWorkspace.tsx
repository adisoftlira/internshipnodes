import { useEffect, useMemo, useRef, useState } from 'react';
import { BarChart3, CheckCircle2, Command, Database, FileText, Inbox, LayoutDashboard, Search, ShieldCheck, Users, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Card, EmptyState, Tag } from '../ui';

type Row = Record<string, unknown> & { id: string };
type ReferenceData = {
  users: Row[];
  internships: Row[];
  applications: Row[];
  placements: Row[];
  organizations: Row[];
  institutions: Row[];
  placementRequests: Row[];
  auditLogs: Row[];
  metrics: Record<string, { total: number; byStatus: Record<string, number> }>;
};

const pages = [
  { id: 'dashboard', label: 'Command centre', icon: LayoutDashboard, section: 'overview', description: 'Live platform totals and operational queues.' },
  { id: 'users', label: 'Users', icon: Users, section: 'users', description: 'Account records from the protected admin API.' },
  { id: 'placements', label: 'Placements', icon: FileText, section: 'internships', description: 'Published and draft opportunity records.' },
  { id: 'placement-requests', label: 'Placement requests', icon: Inbox, section: 'placementRequests', description: 'Host requests reviewed under the existing production rules.' },
  { id: 'analytics', label: 'Analytics', icon: BarChart3, section: 'reports', description: 'Use server-backed reports; no fabricated trend series.' },
  { id: 'audit', label: 'Security & audit', icon: ShieldCheck, section: 'audit', description: 'Append-only audit records from the production API.' },
  { id: 'data', label: 'Data governance', icon: Database, section: 'reports', description: 'Import and retention operations require a backend contract.' },
];

function value(row: Row | undefined, key: string) {
  const item = row?.[key];
  return typeof item === 'string' || typeof item === 'number' ? String(item) : '—';
}

function Metric({ label, value: amount, detail }: { label: string; value: number; detail: string }) {
  return <div className="admin-reference__metric"><span>{label}</span><strong>{amount.toLocaleString()}</strong><small>{detail}</small></div>;
}

function ReferenceCommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const results = useMemo(() => pages.filter((page) => `${page.label} ${page.description}`.toLowerCase().includes(query.trim().toLowerCase())), [query]);
  useEffect(() => { if (open) { setQuery(''); setTimeout(() => inputRef.current?.focus(), 0); } }, [open]);
  if (!open) return null;
  return <div className="admin-reference__palette-backdrop" role="presentation" onMouseDown={(event) => { if (event.currentTarget === event.target) onClose(); }}>
    <div className="admin-reference__palette" role="dialog" aria-modal="true" aria-label="Admin reference command palette">
      <div className="admin-reference__palette-search"><Search size={16} aria-hidden /><input ref={inputRef} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search admin reference pages" maxLength={120} /><button type="button" onClick={onClose} aria-label="Close command palette"><X size={16} /></button></div>
      <div className="admin-reference__palette-list">{results.map((page) => <Link key={page.id} to={`/admin?section=${page.section}`} onClick={onClose}><page.icon size={15} aria-hidden /><span><strong>{page.label}</strong><small>{page.description}</small></span></Link>)}{!results.length && <p>No reference pages match this search.</p>}</div>
      <small className="admin-reference__palette-foot"><Command size={12} /> Navigation is limited to protected production admin sections.</small>
    </div>
  </div>;
}

function UnsupportedPage({ title, description }: { title: string; description: string }) {
  return <Card className="admin-reference__unavailable"><EmptyState title={`${title} is not connected`}>
    <p>{description}</p><p className="muted small">This reference view intentionally shows no records until a production API action and permission contract exists.</p>
  </EmptyState></Card>;
}

export function AdminReferenceWorkspace({ data }: { data: ReferenceData }) {
  const [paletteOpen, setPaletteOpen] = useState(false);
  const metrics = data.metrics;
  const queue = [
    ['Placement requests', metrics.placementRequests?.byStatus?.submitted ?? 0, 'placementRequests'],
    ['Applications', metrics.applications?.total ?? data.applications.length, 'operations'],
    ['Active users', metrics.users?.byStatus?.active ?? 0, 'users'],
    ['Audit records', data.auditLogs.length, 'audit'],
  ] as const;
  return <section className="admin-reference" aria-label="Admin reference workspace">
    <div className="admin-reference__toolbar"><div><p className="eyebrow">Transplanted reference UI</p><h2>Production admin workspace</h2><p className="muted">Shared dashboard patterns are available here without the extracted package’s seed adapter or preview identities.</p></div><button className="button button--secondary" type="button" onClick={() => setPaletteOpen(true)}><Search size={15} /> Search pages</button></div>
    <div className="admin-reference__metrics">{queue.map(([label, amount, section]) => <Link key={label} to={`/admin?section=${section}`}><Metric label={label} value={amount} detail="Live production response" /></Link>)}</div>
    <div className="admin-reference__grid"><Card><h3>Reference page modules</h3><p className="muted small">Every extracted page has a namespaced destination. Existing production sections remain the source of truth for actions and permissions.</p><div className="admin-reference__page-list">{pages.map((page) => <Link key={page.id} to={`/admin?section=${page.section}`}><page.icon size={16} aria-hidden /><span><strong>{page.label}</strong><small>{page.description}</small></span><Tag tone={page.section === 'placementRequests' ? 'accent' : 'neutral'}>{page.section === 'placementRequests' ? 'Live review' : 'Reference'}</Tag></Link>)}</div></Card><Card><h3>Live record sample</h3><p className="muted small">Rendered from the existing protected <code>dashboard</code> action; no local fallback rows are used.</p>{data.placementRequests.length ? <div className="admin-reference__records">{data.placementRequests.slice(0, 5).map((row) => <Link key={row.id} to="/admin?section=placementRequests"><span>{value(row, 'title')}</span><Tag tone="warning">{value(row, 'status')}</Tag></Link>)}</div> : <EmptyState title="No placement requests returned">The production API returned an empty queue.</EmptyState>}</Card></div>
    <UnsupportedPage title="Analytics, communications, automations and data governance" description="The extracted modules require contracts that are not present in the production app API. Their visual destinations are retained, but they do not invent metrics, jobs, messages, imports, or permissions." />
    <div className="admin-reference__notice"><CheckCircle2 size={16} aria-hidden /><span>Protected admin authentication, Supabase app-api calls, RLS, audit logging, and host placement-request review remain owned by the existing production implementation.</span></div>
    <ReferenceCommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
  </section>;
}
