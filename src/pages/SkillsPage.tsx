import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, Card, EmptyState, PageHeading, ProgressBar, Tag, useToast } from '../components/ui';
import { starterSkills, type Skill } from '../data/content';
import { useLocalStorage } from '../lib/storage';
import { useAuth } from '../lib/AuthContext';
import { callApi } from '../lib/api';
import { supabaseConfigured } from '../lib/supabase';

type Endorsement = { id: string; note: string; createdAt?: string | null };
type LiveSkill = Skill & { id: string; endorsements: Endorsement[] };
function slug(name: string) { return name.toLocaleLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 80); }

export function SkillsPage() {
  const [skills, setSkills] = useLocalStorage<Skill[]>('skills-progress', starterSkills);
  const [liveSkills, setLiveSkills] = useState<LiveSkill[]>([]);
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
      const result = await callApi<{ records: LiveSkill[] }>('getMySkills');
      setLiveSkills(result.records);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Skills could not be loaded.');
    } finally { setLoading(false); }
  }, [user, profile]);

  useEffect(() => { if (supabaseConfigured) void load(); }, [load]);

  function addPreviewPractice(skillName: string) {
    setSkills((current) => current.map((skill) => skill.name === skillName ? { ...skill, level: Math.min(100, skill.level + 5) } : skill));
    showToast(`Practice progress updated locally for ${skillName} (+5, up to 100%).`);
  }

  async function updateLivePractice(skill: LiveSkill) {
    setSaving(true);
    setError('');
    try {
      const practicePercent = Math.min(100, skill.level + 5);
      await callApi('saveMySkill', { skillId: skill.id, name: skill.name, practicePercent });
      setLiveSkills((current) => current.map((item) => item.id === skill.id ? { ...item, level: practicePercent } : item));
      showToast(`Practice estimate updated for ${skill.name}.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Practice progress could not be saved.');
    } finally { setSaving(false); }
  }

  async function addStarterSkills() {
    setSaving(true);
    setError('');
    try {
      await callApi('addStarterSkills', { skills: starterSkills.map((skill) => ({ id: slug(skill.name), name: skill.name })) });
      showToast('Starter skills added at 0% so you can record your own practice estimate.');
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Starter skills could not be added.');
    } finally { setSaving(false); }
  }

  if (supabaseConfigured) {
    if (!user) return <Card className="notice-card"><PageHeading eyebrow="Skills portfolio" title="Sign in to track your skills" description="Your practice estimates and supervisor endorsements are private to your account." /><Link className="button button--primary" to="/login">Sign in</Link></Card>;
    if (!profile || profile.status !== 'active' || profile.role !== 'student') return <Card role="status"><PageHeading eyebrow="Skills portfolio" title="Student account required" description="The skills practice portfolio is available to active student accounts." /></Card>;
    return <>
      <PageHeading eyebrow="Practice · reflect · grow" title="Skills portfolio" description="Track your own practical learning and view endorsements from an assigned host supervisor." />
      {loading && <p className="form-hint" role="status" aria-live="polite">Loading your private skills…</p>}
      {error && <p className="form-alert" role="alert">{error} <Button size="small" onClick={() => void load()}>Try again</Button></p>}
      <Card className="notice-card"><p className="strong">Practice estimates are self-assessments</p><p className="muted small">Your percentages are private practice estimates, not assessment results. Verified endorsements are recorded only by your assigned supervisor.</p></Card>
      <section className="section" aria-labelledby="skills-list-title"><div className="section-heading"><div><h2 id="skills-list-title">Skills in focus</h2><p className="muted small">Add the starter set at 0%, then increase each estimate as you practise.</p></div><Tag>{liveSkills.length} skills</Tag></div>
        {liveSkills.length === 0 && !loading ? <Card><EmptyState title="No skills in your portfolio yet">Your starter skills begin at 0%, with no previous progress or supervisor endorsements.</EmptyState><Button variant="primary" disabled={saving} onClick={() => void addStarterSkills()}>{saving ? 'Adding…' : 'Add starter skills'}</Button></Card> : <div className="grid">{liveSkills.map((skill) => <Card key={skill.id}><div className="cluster cluster--between"><h3>{skill.name}</h3><Tag tone={skill.endorsements.length ? 'success' : 'neutral'}>{skill.endorsements.length ? 'Supervisor-endorsed' : 'Not endorsed'}</Tag></div><div style={{ marginTop: 18 }}><ProgressBar value={skill.level} label="Practice estimate" /></div><p className="muted small" style={{ marginTop: 12 }}>This is your personal practice estimate, not an assessment result.</p>{skill.endorsements.map((endorsement) => <div className="detail-block" key={endorsement.id}><strong>Verified supervisor note</strong><p>{endorsement.note}</p></div>)}<Button type="button" variant="primary" style={{ marginTop: 16 }} onClick={() => void updateLivePractice(skill)} disabled={saving || skill.level >= 100}>{skill.level >= 100 ? 'Practice estimate complete' : 'Add +5 practice progress'}</Button></Card>)}</div>}
      </section>
      <section className="section"><Card className="card--yellow"><p className="eyebrow">Keep it grounded</p><h3>Reflect on what you have practised</h3><p className="small" style={{ marginTop: 8 }}>A genuine skill endorsement must come from a real supervisor assigned to your placement.</p></Card></section>
    </>;
  }

  return <>
    <PageHeading eyebrow="Practice · reflect · grow" title="Skills portfolio" description="Track practical skills developed during field attachment and reflect on the experience you are building across Uganda." />
    <Card className="notice-card"><div className="cluster cluster--between"><div><p className="strong">Practice scores</p><p className="muted small">Practice scores are saved on this device. Endorsements shown here are examples, not supervisor approval.</p></div><Tag tone="warning">Not verified</Tag></div></Card>
    <section className="section" aria-labelledby="skills-list-title"><div className="section-heading"><div><h2 id="skills-list-title">Skills in focus</h2><p className="muted small">Update your practice score as you build each skill.</p></div><Tag>{skills.length} skills</Tag></div>
      {skills.length === 0 ? <Card><div className="empty-state"><span className="empty-state__mark" aria-hidden="true">—</span><h3>No skills to display</h3><p className="muted">Your practice list is empty.</p></div></Card> : <div className="grid">{skills.map((skill) => <Card key={skill.name}><div className="cluster cluster--between"><h3>{skill.name}</h3><Tag tone={skill.endorsed ? 'success' : 'neutral'}>{skill.endorsed ? 'Example endorsement' : 'Not endorsed'}</Tag></div><div style={{ marginTop: 18 }}><ProgressBar value={skill.level} label="Practice estimate" /></div><p className="muted small" style={{ marginTop: 12 }}>This percentage is a personal practice estimate, not an assessment result. Any endorsement shown here is for illustration only; it has not been approved by a supervisor.</p><Button type="button" variant="primary" style={{ marginTop: 16 }} onClick={() => addPreviewPractice(skill.name)} disabled={skill.level >= 100}>{skill.level >= 100 ? 'Practice estimate complete' : 'Add +5 practice progress'}</Button></Card>)}</div>}
    </section>
    <section className="section" aria-label="Skills guidance"><Card className="card--yellow"><p className="eyebrow">Keep it grounded</p><h3>Reflect on what you have practised</h3><p className="small" style={{ marginTop: 8 }}>Choose a score that reflects your learning. Only your supervisor can endorse your skills.</p></Card></section>
  </>;
}
