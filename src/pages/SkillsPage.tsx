import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { collection, doc, getDocs, serverTimestamp, setDoc } from 'firebase/firestore';
import { Button, Card, EmptyState, PageHeading, ProgressBar, Tag, useToast } from '../components/ui';
import { starterSkills, type Skill } from '../data/content';
import { useLocalStorage } from '../lib/storage';
import { useAuth } from '../lib/AuthContext';
import { db, firebaseConfigured } from '../lib/firebase';

type Endorsement = { id: string; note: string; createdAt?: { toDate?: () => Date } };
type LiveSkill = Skill & { id: string; endorsements: Endorsement[] };

function slug(name: string) {
  return name.toLocaleLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 80);
}

export function SkillsPage() {
  const [skills, setSkills] = useLocalStorage<Skill[]>('skills-progress', starterSkills);
  const [liveSkills, setLiveSkills] = useState<LiveSkill[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const showToast = useToast();
  const { user, profile } = useAuth();

  const load = useCallback(async () => {
    if (!db || !user || profile?.role !== 'student' || profile.status !== 'active') return;
    setLoading(true);
    setError('');
    try {
      const snapshot = await getDocs(collection(db, 'users', user.uid, 'skills'));
      const records = await Promise.all(snapshot.docs.map(async (item) => {
        const endorsements = await getDocs(collection(db!, 'users', user.uid, 'skills', item.id, 'endorsements'));
        return {
          id: item.id,
          name: String(item.get('name') ?? item.id),
          level: Number(item.get('practicePercent') ?? 0),
          endorsed: !endorsements.empty,
          endorsements: endorsements.docs.map((endorsement) => ({
            id: endorsement.id,
            note: String(endorsement.get('note') ?? ''),
            createdAt: endorsement.get('createdAt') as Endorsement['createdAt'],
          })),
        };
      }));
      setLiveSkills(records);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Skills could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, [user, profile]);

  useEffect(() => {
    if (firebaseConfigured) void load();
  }, [load]);

  function addPreviewPractice(skillName: string) {
    setSkills((current) => current.map((skill) => skill.name === skillName
      ? { ...skill, level: Math.min(100, skill.level + 5) }
      : skill));
    showToast(`Practice progress updated locally for ${skillName} (+5, up to 100%).`);
  }

  async function updateLivePractice(skill: LiveSkill) {
    if (!db || !user) return;
    setSaving(true);
    setError('');
    try {
      const practicePercent = Math.min(100, skill.level + 5);
      await setDoc(doc(db, 'users', user.uid, 'skills', skill.id), {
        name: skill.name,
        practicePercent,
        updatedAt: serverTimestamp(),
      }, { merge: true });
      setLiveSkills((current) => current.map((item) => item.id === skill.id ? { ...item, level: practicePercent } : item));
      showToast(`Practice estimate updated for ${skill.name}.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Practice progress could not be saved.');
    } finally {
      setSaving(false);
    }
  }

  async function addStarterSkills() {
    if (!db || !user) return;
    setSaving(true);
    setError('');
    try {
      await Promise.all(starterSkills.map((skill) => setDoc(doc(db!, 'users', user.uid, 'skills', slug(skill.name)), {
        name: skill.name,
        practicePercent: 0,
        updatedAt: serverTimestamp(),
      }, { merge: true })));
      showToast('Starter skills added at 0% so you can record your own practice estimate.');
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Starter skills could not be added.');
    } finally {
      setSaving(false);
    }
  }

  if (firebaseConfigured) {
    if (!user) return <Card className="notice-card"><PageHeading eyebrow="Skills portfolio" title="Sign in to track your skills" description="Your practice estimates and supervisor endorsements are private to your account." /><Link className="button button--primary" to="/login">Sign in</Link></Card>;
    if (!profile || profile.status !== 'active' || profile.role !== 'student') return <Card role="status"><PageHeading eyebrow="Skills portfolio" title="Student account required" description="The skills practice portfolio is available to active student accounts." /></Card>;
    return <>
      <PageHeading eyebrow="Practice · reflect · grow" title="Skills portfolio" description="Track your own practical learning and view endorsements from an assigned host supervisor." />
      {loading && <p className="form-hint" role="status" aria-live="polite">Loading your private skills…</p>}
      {error && <p className="form-alert" role="alert">{error} <Button size="small" onClick={() => void load()}>Try again</Button></p>}
      <Card className="notice-card"><p className="strong">Practice estimates are self-assessments</p><p className="muted small">Your percentages are private practice estimates, not assessment results. Verified endorsements are recorded only by your assigned supervisor.</p></Card>
      <section className="section" aria-labelledby="skills-list-title">
        <div className="section-heading"><div><h2 id="skills-list-title">Skills in focus</h2><p className="muted small">Add the starter set at 0%, then increase each estimate as you practise.</p></div><Tag>{liveSkills.length} skills</Tag></div>
        {liveSkills.length === 0 && !loading ? <Card><EmptyState title="No skills in your portfolio yet">Add the starter skills to your account. They begin at 0%; no sample progress or endorsement state is copied.</EmptyState><Button variant="primary" disabled={saving} onClick={() => void addStarterSkills()}>{saving ? 'Adding…' : 'Add starter skills'}</Button></Card> : <div className="grid">{liveSkills.map((skill) => <Card key={skill.id}><div className="cluster cluster--between"><h3>{skill.name}</h3><Tag tone={skill.endorsed ? 'success' : 'neutral'}>{skill.endorsed ? 'Supervisor-endorsed' : 'Not endorsed'}</Tag></div><div style={{ marginTop: 18 }}><ProgressBar value={skill.level} label="Practice estimate" /></div><p className="muted small" style={{ marginTop: 12 }}>This is your personal practice estimate, not an assessment result.</p>{skill.endorsements.map((endorsement) => <div className="detail-block" key={endorsement.id}><strong>Verified supervisor note</strong><p>{endorsement.note}</p></div>)}<Button type="button" variant="primary" style={{ marginTop: 16 }} onClick={() => void updateLivePractice(skill)} disabled={saving || skill.level >= 100}>{skill.level >= 100 ? 'Practice estimate complete' : 'Add +5 practice progress'}</Button></Card>)}</div>}
      </section>
      <section className="section"><Card className="card--yellow"><p className="eyebrow">Keep it grounded</p><h3>Reflect on what you have practised</h3><p className="small" style={{ marginTop: 8 }}>A genuine skill endorsement must come from a real supervisor assigned to your placement.</p></Card></section>
    </>;
  }

  return <>
    <PageHeading eyebrow="Practice · reflect · grow" title="Skills portfolio" description="Track practical skills developed during field attachment and reflect on the experience you are building across Uganda." />
    <Card className="notice-card"><div className="cluster cluster--between"><div><p className="strong">Preview-only local practice estimate</p><p className="muted small">Changes are saved only in this browser. Endorsement controls are simulations, not real supervisor verification or credentials.</p></div><Tag tone="warning">Not verified</Tag></div></Card>
    <section className="section" aria-labelledby="skills-list-title"><div className="section-heading"><div><h2 id="skills-list-title">Skills in focus</h2><p className="muted small">Use practice progress to update a sample self-assessment.</p></div><Tag>{skills.length} skills</Tag></div>
      {skills.length === 0 ? <Card><div className="empty-state"><span className="empty-state__mark" aria-hidden="true">—</span><h3>No skills to display</h3><p className="muted">There are no local sample skills saved in this browser.</p></div></Card> : <div className="grid">{skills.map((skill) => <Card key={skill.name}><div className="cluster cluster--between"><h3>{skill.name}</h3><Tag tone={skill.endorsed ? 'success' : 'neutral'}>{skill.endorsed ? 'Sample marked endorsed' : 'Not endorsed'}</Tag></div><div style={{ marginTop: 18 }}><ProgressBar value={skill.level} label="Practice estimate" /></div><p className="muted small" style={{ marginTop: 12 }}>This percentage is a personal practice estimate, not an assessment result. Any endorsement shown here is only a local sample state.</p><Button type="button" variant="primary" style={{ marginTop: 16 }} onClick={() => addPreviewPractice(skill.name)} disabled={skill.level >= 100}>{skill.level >= 100 ? 'Practice estimate complete' : 'Add +5 practice progress'}</Button></Card>)}</div>}
    </section>
    <section className="section" aria-label="Skills guidance"><Card className="card--yellow"><p className="eyebrow">Keep it grounded</p><h3>Reflect on what you have practised</h3><p className="small" style={{ marginTop: 8 }}>Choose progress that honestly represents your learning. A genuine skill endorsement should come from a real supervisor outside this preview.</p></Card></section>
  </>;
}
