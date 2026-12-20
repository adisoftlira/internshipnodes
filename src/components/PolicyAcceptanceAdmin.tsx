import { useEffect, useState } from 'react';
import { Button, Card } from './ui';
import { callApi } from '../lib/api';

const roleOptions = ['student', 'hostSupervisor', 'universityCoordinator', 'institutionAdmin'] as const;
const workflowOptions = ['registration', 'academic_services_request', 'provider_assignment', 'general'] as const;
type Requirement = { documentId: string; title: string; workflow: typeof workflowOptions[number]; required: boolean; requireReacceptanceOnMaterialChange: boolean; affectedRoles: string[]; materialChangeDescription?: string | null };
type Overview = { outstanding: Array<{ userId: string; displayName: string; email: string; role: string; documentId: string; policyTitle: string; versionId: string; workflow: string }>; acceptances: Array<{ acceptedAt: string; workflow: string; user: { displayName: string; email: string; role: string } | null; documentId: string; versionId: string; acceptanceMethod: string }>; requirements: Requirement[] };

export function PolicyAcceptanceAdmin() {
  const [data, setData] = useState<Overview | null>(null);
  const [policyFilter, setPolicyFilter] = useState('');
  const [versionFilter, setVersionFilter] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('outstanding');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const load = async () => setData(await callApi<Overview>('adminLegalAcceptanceOverview'));
  useEffect(() => { void load().catch(() => setNotice('Acceptance overview could not be loaded.')); }, []);

  async function saveRequirement(rule: Requirement) {
    setBusy(true); setNotice('');
    try {
      await callApi('updateLegalPolicyRequirement', { documentId: rule.documentId, workflow: rule.workflow, required: rule.required, requireReacceptanceOnMaterialChange: rule.requireReacceptanceOnMaterialChange, affectedRoles: rule.affectedRoles, materialChangeDescription: rule.materialChangeDescription ?? '' });
      await load(); setNotice(`Saved acknowledgement settings for ${rule.title}.`);
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Settings could not be saved.'); }
    finally { setBusy(false); }
  }

  const versionOptions = [...new Set([...(data?.outstanding ?? []).map((row) => row.versionId), ...(data?.acceptances ?? []).map((row) => row.versionId)])];
  const roleOptionsInData = [...new Set([...(data?.outstanding ?? []).map((row) => row.role), ...(data?.acceptances ?? []).map((row) => row.user?.role ?? '')].filter(Boolean))];
  const outstanding = (data?.outstanding ?? []).filter((row) => (!policyFilter || row.documentId === policyFilter) && (!versionFilter || row.versionId === versionFilter) && (!roleFilter || row.role === roleFilter));
  const history = (data?.acceptances ?? []).filter((row) => (!policyFilter || row.documentId === policyFilter) && (!versionFilter || row.versionId === versionFilter) && (!roleFilter || row.user?.role === roleFilter));
  return <section className="stack" aria-labelledby="policy-acceptance-heading">
    <div><h2 id="policy-acceptance-heading">Acknowledgements and re-acceptance</h2><p className="muted small">Status is calculated from current published versions and server-recorded user acceptance. Email delivery is not treated as acceptance.</p></div>
    {notice && <p role="status" className="form-hint">{notice}</p>}
    <Card><div className="form-row"><label>Policy filter<select value={policyFilter} onChange={(event) => setPolicyFilter(event.target.value)}><option value="">All policies</option>{data?.requirements.map((rule) => <option key={rule.documentId} value={rule.documentId}>{rule.title}</option>)}</select></label><label>Version filter<select value={versionFilter} onChange={(event) => setVersionFilter(event.target.value)}><option value="">All versions</option>{versionOptions.map((version) => <option key={version} value={version}>{version}</option>)}</select></label><label>User role filter<select value={roleFilter} onChange={(event) => setRoleFilter(event.target.value)}><option value="">All roles</option>{roleOptionsInData.map((role) => <option key={role}>{role}</option>)}</select></label><label>Status view<select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="outstanding">Outstanding acknowledgements</option><option value="history">Acceptance history</option><option value="both">Both</option></select></label><Button type="button" onClick={() => void load()}>Refresh</Button></div></Card>
    {(statusFilter === 'outstanding' || statusFilter === 'both') && <Card><h3>Outstanding ({outstanding.length})</h3><div className="table-wrap"><table><thead><tr><th>User</th><th>Role</th><th>Policy</th><th>Version ID</th><th>Workflow</th></tr></thead><tbody>{outstanding.map((row) => <tr key={`${row.userId}:${row.documentId}`}><td>{row.displayName || row.email}<br /><span className="muted small">{row.email}</span></td><td>{row.role}</td><td>{row.policyTitle}</td><td><code>{row.versionId}</code></td><td>{row.workflow}</td></tr>)}</tbody></table>{!outstanding.length && <p className="muted">No outstanding acknowledgements for this filter.</p>}</div></Card>}
    {(statusFilter === 'history' || statusFilter === 'both') && <Card><h3>Acceptance history ({history.length})</h3><div className="table-wrap"><table><thead><tr><th>User</th><th>Policy / version</th><th>Workflow</th><th>Method</th><th>Accepted</th></tr></thead><tbody>{history.map((row, index) => <tr key={`${row.documentId}:${row.versionId}:${row.acceptedAt}:${index}`}><td>{row.user?.displayName || row.user?.email || 'Account removed'}<br /><span className="muted small">{row.user?.email}</span></td><td>{data?.requirements.find((rule) => rule.documentId === row.documentId)?.title || row.documentId}<br /><code>{row.versionId}</code></td><td>{row.workflow}</td><td>{row.acceptanceMethod}</td><td>{new Date(row.acceptedAt).toLocaleString()}</td></tr>)}</tbody></table>{!history.length && <p className="muted">No acceptance records for this filter.</p>}</div></Card>}
    <Card><h3>Requirement configuration</h3><p className="muted small">Choose which user roles and workflow require acknowledgement. Re-acceptance takes effect only when a newly published version is marked as a material change.</p><div className="stack">{data?.requirements.map((rule) => <RequirementEditor key={rule.documentId} rule={rule} disabled={busy} onSave={saveRequirement} />)}</div></Card>
  </section>;
}

function RequirementEditor({ rule, disabled, onSave }: { rule: Requirement; disabled: boolean; onSave: (rule: Requirement) => void }) {
  const [draft, setDraft] = useState(rule);
  useEffect(() => setDraft(rule), [rule]);
  const setRole = (role: string, checked: boolean) => setDraft({ ...draft, affectedRoles: checked ? [...new Set([...draft.affectedRoles, role])] : draft.affectedRoles.filter((item) => item !== role) });
  return <fieldset className="card stack stack--tight"><legend>{rule.title}</legend><div className="form-row"><label>Workflow<select value={draft.workflow} onChange={(event) => setDraft({ ...draft, workflow: event.target.value as Requirement['workflow'] })}>{workflowOptions.map((workflow) => <option key={workflow} value={workflow}>{workflow.replaceAll('_', ' ')}</option>)}</select></label><label className="checkbox-label"><input type="checkbox" checked={draft.required} onChange={(event) => setDraft({ ...draft, required: event.target.checked })} /> Required</label><label className="checkbox-label"><input type="checkbox" checked={draft.requireReacceptanceOnMaterialChange} onChange={(event) => setDraft({ ...draft, requireReacceptanceOnMaterialChange: event.target.checked })} /> Re-accept material changes</label></div><div className="cluster">{roleOptions.map((role) => <label className="checkbox-label" key={role}><input type="checkbox" checked={draft.affectedRoles.includes(role)} onChange={(event) => setRole(role, event.target.checked)} /> {role}</label>)}</div><label>Material-change explanation<input maxLength={1000} value={draft.materialChangeDescription ?? ''} onChange={(event) => setDraft({ ...draft, materialChangeDescription: event.target.value })} placeholder="Explain why users need to review an updated policy" /></label><Button type="button" disabled={disabled} onClick={() => onSave(draft)}>Save {rule.title} settings</Button></fieldset>;
}
