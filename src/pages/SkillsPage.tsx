import { Button, Card, PageHeading, ProgressBar, Tag, useToast } from '../components/ui';
import { starterSkills, type Skill } from '../data/content';
import { useLocalStorage } from '../lib/storage';

export function SkillsPage() {
  const [skills, setSkills] = useLocalStorage<Skill[]>('skills-progress', starterSkills);
  const showToast = useToast();

  function addPractice(skillName: string) {
    setSkills((current) => current.map((skill) => skill.name === skillName
      ? { ...skill, level: Math.min(100, skill.level + 5) }
      : skill));
    showToast(`Practice progress updated locally for ${skillName} (+5, up to 100%).`);
  }

  function simulateEndorsement(skillName: string) {
    setSkills((current) => current.map((skill) => skill.name === skillName ? { ...skill, endorsed: true } : skill));
    showToast(`Example endorsement state saved locally for ${skillName}; it is not verified.`);
  }

  function clearSimulation(skillName: string) {
    setSkills((current) => current.map((skill) => skill.name === skillName ? { ...skill, endorsed: false } : skill));
    showToast(`Local endorsement simulation cleared for ${skillName}.`);
  }

  return (
    <>
      <PageHeading
        eyebrow="Practice · reflect · grow"
        title="Skills portfolio"
        description="Track practical skills developed during field attachment and reflect on the experience you are building across Uganda."
      />

      <Card className="notice-card">
        <div className="cluster cluster--between">
          <div>
            <p className="strong">Progress is a local practice estimate</p>
            <p className="muted small">Changes are saved only in this browser. Endorsement controls are simulations, not real supervisor verification or credentials.</p>
          </div>
          <Tag tone="warning">Not verified</Tag>
        </div>
      </Card>

      <section className="section" aria-labelledby="skills-list-title">
        <div className="section-heading">
          <div>
            <h2 id="skills-list-title">Skills in focus</h2>
            <p className="muted small">Use practice progress to update a sample self-assessment.</p>
          </div>
          <Tag>{skills.length} skills</Tag>
        </div>
        {skills.length === 0 ? (
          <Card><div className="empty-state"><span className="empty-state__mark" aria-hidden="true">—</span><h3>No skills to display</h3><p className="muted">There are no local sample skills saved in this browser.</p></div></Card>
        ) : (
          <div className="grid">
            {skills.map((skill) => (
              <Card key={skill.name}>
                <div className="cluster cluster--between">
                  <h3>{skill.name}</h3>
                  <Tag tone={skill.endorsed ? 'success' : 'neutral'}>{skill.endorsed ? 'Sample marked endorsed' : 'Not endorsed'}</Tag>
                </div>
                <div style={{ marginTop: 18 }}>
                  <ProgressBar value={skill.level} label="Practice estimate" />
                </div>
                <p className="muted small" style={{ marginTop: 12 }}>This percentage is a personal practice estimate, not an assessment result. Any endorsement shown here is only a local sample state.</p>
                <div className="stack stack--tight" style={{ marginTop: 16 }}>
                  <Button type="button" variant="primary" onClick={() => addPractice(skill.name)} disabled={skill.level >= 100}>
                    {skill.level >= 100 ? 'Practice estimate complete' : 'Add +5 practice progress'}
                  </Button>
                  {skill.endorsed ? (
                    <Button type="button" variant="quiet" onClick={() => clearSimulation(skill.name)}>Clear local endorsement simulation</Button>
                  ) : (
                    <Button type="button" variant="secondary" onClick={() => simulateEndorsement(skill.name)}>Simulate endorsement</Button>
                  )}
                </div>
              </Card>
            ))}
          </div>
        )}
      </section>

      <section className="section" aria-label="Skills guidance">
        <Card className="card--yellow">
          <p className="eyebrow">Keep it grounded</p>
          <h3>Reflect on what you have practised</h3>
          <p className="small" style={{ marginTop: 8 }}>Choose progress that honestly represents your learning. A genuine skill endorsement should come from a real supervisor outside this preview.</p>
        </Card>
      </section>
    </>
  );
}
