import { AuthLink } from '../components/AuthLink';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Button, Card, EmptyState, PageHeading, ProgressBar, Tag, useToast } from '../components/ui';
import { starterSkills, type Skill } from '../data/content';
import { useLocalStorage } from '../lib/storage';
import { useAuth } from '../lib/AuthContext';
import { callApi } from '../lib/api';
import { supabaseConfigured } from '../lib/supabase';
import { WorkspaceHeader } from '../components/WorkspaceLayout';
import { PageBody } from '../components/shared/panels';

type Endorsement = { id: string; note: string; createdAt?: string | null; supervisorId?: string };
type PortfolioSkill = {
  id: string; name: string; category: string; description: string; evidenceUrl: string | null;
  practicePercent: number; status: 'selfReported' | 'submittedForAssessment' | 'assessed' | 'endorsed' | 'changesRequested';
  reviewFeedback?: string | null; endorsements: Endorsement[];
};
type PlacementOption = { id: string; title: string };
type SkillsResult = { records: PortfolioSkill[]; placements: PlacementOption[] };
type SkillDraft = { id: string; name: string; category: string; description: string; evidenceUrl: string; practicePercent: string };
const emptyDraft: SkillDraft = { id: '', name: '', category: 'Professional skills', description: '', evidenceUrl: '', practicePercent: '0' };
const suggestedCategories = ['Technical skills', 'Communication', 'Teamwork', 'Leadership', 'Problem-solving', 'Time management', 'Professional skills'];
const statusLabels: Record<PortfolioSkill['status'], string> = {
  selfReported: 'Self-reported', submittedForAssessment: 'Submitted for assessment', assessed: 'Assessed by supervisor', endorsed: 'Supervisor-endorsed', changesRequested: 'Changes requested',
};

export function SkillsPage() {
  const [skills, setSkills] = useLocalStorage<Skill[]>('skills-progress', starterSkills);
  const [records, setRecords] = useState<PortfolioSkill[]>([]);
  const [placements, setPlacements] = useState<PlacementOption[]>([]);
  const [placementId, setPlacementId] = useState('');
  const [draft, setDraft] = useState<SkillDraft>(emptyDraft);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const showToast = useToast();
  const { user, profile } = useAuth();

  const load = useCallback(async () => {
    if (!user || profile?.role !== 'student' || profile.status !== 'active') return;
    setLoading(true);
    setError('');
    try {
      const result = await callApi<SkillsResult>('getMySkills');
      setRecords(result.records);
      setPlacements(result.placements);
      setPlacementId((current) => result.placements.some((placement) => placement.id === current) ? current : (result.placements[0]?.id ?? ''));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Skills could not be loaded.');
    } finally { setLoading(false); }
  }, [user, profile]);

  useEffect(() => { if (supabaseConfigured) void load(); }, [load]);
  const averageProgress = useMemo(() => records.length ? Math.round(records.reduce((sum, item) => sum + item.practicePercent, 0) / records.length) : 0, [records]);
  const pendingReview = records.filter((item) => item.status === 'submittedForAssessment').length;
  const endorsements = records.reduce((sum, item) => sum + item.endorsements.length, 0);

  function addPreviewPractice(skillName: string) {
    setSkills((current) => current.map((skill) => skill.name === skillName ? { ...skill, level: Math.min(100, skill.level + 5) } : skill));
    showToast(`Practice progress updated locally for ${skillName} (+5, up to 100%).`);
  }

  async function saveSkill(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setSaving(true); setError('');
    try {
      const result = await callApi<{ skill: PortfolioSkill }>('saveMySkill', {
        skillUid: draft.id || undefined, name: draft.name.trim(), category: draft.category.trim(), description: draft.description.trim(),
        evidenceUrl: draft.evidenceUrl.trim(), practicePercent: Number(draft.practicePercent),
      });
      setDraft(emptyDraft); await load(); showToast(`${result.skill.name} saved as a self-reported skill.`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Skill could not be saved.'); }
    finally { setSaving(false); }
  }

  async function submitSkill(skill: PortfolioSkill) {
    if (!placementId) return;
    setSaving(true); setError('');
    try { await callApi('submitMySkill', { skillUid: skill.id, placementId }); await load(); showToast(`${skill.name} submitted for supervisor assessment.`); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Skill could not be submitted.'); }
    finally { setSaving(false); }
  }

  async function removeSkill(skill: PortfolioSkill) {
    if (skill.status !== 'selfReported' || !window.confirm(`Remove “${skill.name}” from your skills portfolio? This cannot be undone.`)) return;
    setSaving(true); setError('');
    try { await callApi('deleteMySkill', { skillUid: skill.id }); await load(); showToast(`${skill.name} removed from your portfolio.`); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Skill could not be removed.'); }
    finally { setSaving(false); }
  }

  if (supabaseConfigured) {
    if (!user) return <Card className="notice-card"><PageHeading eyebrow="Skills portfolio" title="Sign in to track your skills" description="Your practice reflections and supervisor feedback are private to your account." /><AuthLink className="button button--primary" to="/login">Sign in</AuthLink></Card>;
    if (profile?.status !== 'active' || profile.role !== 'student') return <Card role="status"><PageHeading eyebrow="Skills portfolio" title="Student account required" description="The skills portfolio is available to active student accounts." /></Card>;
    return <>
      <WorkspaceHeader eyebrow="Practice · reflect · grow" title="Skills portfolio" description="Browse, describe, and track skills developed through your internship. Supervisors assess only skills submitted for their assigned placement." />
      <PageBody>
      {loading && <p className="form-hint" role="status" aria-live="polite">Loading your private skills…</p>}
      {error && <p className="form-alert" role="alert">{error} <Button size="small" onClick={() => void load()}>Try again</Button></p>}
      <Card className="notice-card"><p className="strong">Your skill estimate is not a professional certification.</p><p className="muted small">Your proficiency estimate and description are based on your own reflection. A supervisor endorsement records an observation from your assigned placement; it does not certify a professional qualification.</p></Card>
      <section className="section grid grid--three" aria-label="Skills progress summary">
        <Card><p className="eyebrow">Portfolio</p><strong>{records.length} skills</strong><p className="muted small">Across your chosen categories</p></Card>
        <Card><p className="eyebrow">Self-reported proficiency</p><strong>{averageProgress}% average</strong><ProgressBar value={averageProgress} label="Average self-reported proficiency" /></Card>
        <Card><p className="eyebrow">Supervisor feedback</p><strong>{endorsements} endorsement{endorsements === 1 ? '' : 's'}</strong><p className="muted small">{pendingReview} awaiting assessment</p></Card>
      </section>
      <section className="section" aria-labelledby="skill-editor-title"><Card className="stack">
        <div className="cluster cluster--between"><div><h2 id="skill-editor-title">{draft.id ? 'Edit a skill' : 'Add a skill'}</h2><p className="muted small">Categories are open-ended so you can add a discipline or capability that fits your work.</p></div>{draft.id && <Button size="small" variant="quiet" onClick={() => setDraft(emptyDraft)}>Cancel edit</Button>}</div>
        <form className="form-stack" onSubmit={saveSkill}>
          <div className="form-row"><label>Skill name<input required maxLength={160} value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} placeholder="e.g. Data analysis" /></label>
            <label>Category<input required list="skill-categories" maxLength={80} value={draft.category} onChange={(event) => setDraft({ ...draft, category: event.target.value })} /><datalist id="skill-categories">{suggestedCategories.map((category) => <option key={category} value={category} />)}</datalist></label></div>
          <label>How have you applied or practised this skill?<textarea rows={3} maxLength={4000} value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} placeholder="Describe a task, project, or situation from your internship." /></label>
          <div className="form-row"><label>Project or internship activity link (optional · HTTPS)<input type="url" maxLength={1000} value={draft.evidenceUrl} onChange={(event) => setDraft({ ...draft, evidenceUrl: event.target.value })} placeholder="https://…" /><span className="muted small">Use a shareable project or activity link; do not include confidential information.</span></label>
            <label>Your self-reported proficiency<input type="number" min={0} max={100} value={draft.practicePercent} onChange={(event) => setDraft({ ...draft, practicePercent: event.target.value })} /><span className="muted small">Optional 0–100 estimate, not a supervisor score.</span></label></div>
          <div><Button type="submit" variant="primary" disabled={saving}>{saving ? 'Saving…' : draft.id ? 'Save changes' : 'Add skill to portfolio'}</Button></div>
        </form>
      </Card></section>
      <section className="section" aria-labelledby="skills-list-title"><div className="section-heading"><div><h2 id="skills-list-title">Your skills</h2><p className="muted small">Edit self-reported skills or submit them to the supervisor on an active placement.</p></div><Tag>{records.length} skills</Tag></div>
        {records.length === 0 && !loading ? <Card><EmptyState title="Your portfolio is ready to grow">Add a skill above, choose a category, and describe how you have practised it.</EmptyState></Card> : <div className="grid">{records.map((skill) => {
          const editable = skill.status === 'selfReported' || skill.status === 'changesRequested';
          return <Card key={skill.id}>
            <div className="cluster cluster--between"><div><p className="eyebrow">{skill.category}</p><h3>{skill.name}</h3></div><Tag tone={skill.status === 'endorsed' ? 'success' : skill.status === 'changesRequested' ? 'warning' : skill.status === 'submittedForAssessment' ? 'warning' : 'neutral'}>{statusLabels[skill.status]}</Tag></div>
            {skill.description && <p className="mt-12">{skill.description}</p>}
            {skill.evidenceUrl && <p className="small"><a href={skill.evidenceUrl} target="_blank" rel="noreferrer">Open supporting evidence</a></p>}
            <div className="mt-18"><ProgressBar value={skill.practicePercent} label="Self-reported proficiency estimate" /></div>
            {skill.reviewFeedback && <div className="detail-block"><strong>Supervisor feedback</strong><p>{skill.reviewFeedback}</p></div>}
            {skill.endorsements.map((endorsement) => <div className="detail-block" key={endorsement.id}><strong>Supervisor observation · not a certification</strong><p>{endorsement.note}</p></div>)}
            <div className="cluster mt-16">{editable && <Button type="button" variant="secondary" onClick={() => setDraft({ id: skill.id, name: skill.name, category: skill.category, description: skill.description, evidenceUrl: skill.evidenceUrl ?? '', practicePercent: String(skill.practicePercent) })}>Edit</Button>}
              {editable && <label className="small">Submit for assessment<select aria-label={`Placement for ${skill.name}`} value={placementId} onChange={(event) => setPlacementId(event.target.value)} disabled={!placements.length}><option value="">{placements.length ? 'Choose active placement' : 'No active placement'}</option>{placements.map((placement) => <option key={placement.id} value={placement.id}>{placement.title}</option>)}</select></label>}
              {editable && <Button type="button" variant="primary" disabled={saving || !placements.length || !placementId} onClick={() => void submitSkill(skill)}>{saving ? 'Submitting…' : 'Submit for assessment'}</Button>}
              {skill.status === 'selfReported' && <Button type="button" variant="danger" disabled={saving} onClick={() => void removeSkill(skill)}>Remove</Button>}
            </div>
          </Card>;
        })}</div>}
      </section>
      <section className="section"><Card className="card--yellow"><p className="eyebrow">Keep it grounded</p><h3>Reflect on what you have practised</h3><p className="small mt-8">Only a supervisor assigned to the selected placement can assess or endorse your submitted skill. An endorsement records an observation; it does not certify a professional qualification.</p></Card></section>
      </PageBody>
    </>;
  }

  return <>
    <WorkspaceHeader eyebrow="Practice · reflect · grow" title="Skills portfolio" description="Track practical skills developed during field attachment and reflect on the experience you are building." />
    <PageBody>
    <Card className="notice-card"><p className="strong">Local preview only</p><p className="muted small">Practice scores on this preview are saved on this device. No supervisor assessment or endorsement is represented as verified.</p></Card>
    <section className="section" aria-labelledby="skills-list-title"><div className="section-heading"><div><h2 id="skills-list-title">Skills in focus</h2><p className="muted small">Update your local practice estimate as you build each skill.</p></div><Tag>{skills.length} skills</Tag></div>
      {skills.length === 0 ? <Card><EmptyState title="No skills to display">Your local practice list is empty.</EmptyState></Card> : <div className="grid">{skills.map((skill) => <Card key={skill.name}><h3>{skill.name}</h3><div className="mt-18"><ProgressBar value={skill.level} label="Practice estimate" /></div><Button type="button" variant="primary" className="mt-16" onClick={() => addPreviewPractice(skill.name)} disabled={skill.level >= 100}>{skill.level >= 100 ? 'Practice estimate complete' : 'Add +5 practice progress'}</Button></Card>)}</div>}
    </section>
    </PageBody>
  </>;
}
