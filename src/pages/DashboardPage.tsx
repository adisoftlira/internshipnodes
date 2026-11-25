import { useLocalStorage } from '../lib/storage';
import { Button, Card, MetricCard, PageHeading, Tag } from '../components/ui';
import { roleViews } from '../data/content';

type ViewId = (typeof roleViews)[number]['id'];

type DashboardStats = {
  intro: string;
  metrics: { label: string; value: string; note: string }[];
};

const previewStats: Record<ViewId, DashboardStats> = {
  student: {
    intro: 'A sample overview of placement progress and practical learning.',
    metrics: [
      { label: 'Current placement', value: '1', note: 'Sample active placement' },
      { label: 'Logbook entries', value: '3', note: '2 signed · 1 awaiting review' },
      { label: 'Hours recorded', value: '118', note: 'Of a sample 160-hour target' },
      { label: 'Applications', value: '4', note: 'Sample application count' },
    ],
  },
  host: {
    intro: 'A sample host overview focused on intern support and logbook review.',
    metrics: [
      { label: 'Interns', value: '12', note: 'Sample active placements' },
      { label: 'Logbooks submitted', value: '9', note: 'Sample review queue' },
      { label: 'Awaiting sign-off', value: '3', note: 'Sample entries needing review' },
      { label: 'Hours recorded', value: '1,084', note: 'Aggregate sample total' },
    ],
  },
  university: {
    intro: 'A sample coordinator overview across institutions and regions.',
    metrics: [
      { label: 'Students', value: '248', note: 'Sample cohort total' },
      { label: 'Placement rate', value: '82%', note: 'Sample cohort estimate' },
      { label: 'Overdue logbooks', value: '17', note: 'Sample follow-up queue' },
      { label: 'Host organisations', value: '26', note: 'Sample partner count' },
    ],
  },
  admin: {
    intro: 'A sample platform overview using high-level aggregate figures only.',
    metrics: [
      { label: 'Users', value: '1,240', note: 'Sample aggregate count' },
      { label: 'Hosts', value: '84', note: 'Sample organisations' },
      { label: 'Open slots', value: '37', note: 'Sample opportunity total' },
      { label: 'Placement rate', value: '82%', note: 'Sample aggregate estimate' },
    ],
  },
};

export function DashboardPage() {
  const [view, setView] = useLocalStorage<ViewId>('dashboard-view', 'student');
  const selectedView = roleViews.find((option) => option.id === view) ?? roleViews[0];
  const stats = previewStats[selectedView.id];

  return (
    <>
      <PageHeading
        eyebrow="Uganda · field attachment"
        title="Dashboard"
        description="A quick view of placement and learning progress, designed for students, host supervisors, coordinators, and platform teams."
        action={
          <label>
            <span>Preview dashboard as</span>
            <select
              aria-label="Choose a dashboard role view"
              value={selectedView.id}
              onChange={(event) => setView(event.target.value as ViewId)}
            >
              {roleViews.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
            </select>
          </label>
        }
      />

      <Card className="notice-card">
        <div className="cluster cluster--between">
          <div>
            <p className="strong">Frontend layout preview</p>
            <p className="muted small">These sample aggregate figures are for layout preview only. There are no connected accounts or live data, and changing the view does not sign in as a different user.</p>
          </div>
          <Tag tone="warning">Preview only</Tag>
        </div>
      </Card>

      <section className="section" aria-labelledby="dashboard-summary-title">
        <div className="section-heading">
          <div>
            <h2 id="dashboard-summary-title">{selectedView.label} overview</h2>
            <p className="muted small">{stats.intro}</p>
          </div>
          <Tag tone="neutral">Sample totals</Tag>
        </div>
        <div className="grid">
          {stats.metrics.map((metric) => (
            <MetricCard key={metric.label} label={metric.label} value={metric.value} note={metric.note} />
          ))}
        </div>
      </section>

      <section className="section grid grid--wide" aria-label="Dashboard guidance">
        <Card>
          <div className="cluster cluster--between">
            <h3>{selectedView.label} view</h3>
            <Tag tone="accent">Presentation option</Tag>
          </div>
          <p className="muted small" style={{ marginTop: 10 }}>{selectedView.note}</p>
          <p className="muted small" style={{ marginTop: 10 }}>Role views only change which example summary is shown. They do not create accounts, reveal personal records, or enable authenticated features.</p>
        </Card>
        <Card className="card--yellow">
          <p className="eyebrow">Across Uganda</p>
          <h3>Learn through local experience</h3>
          <p className="small" style={{ marginTop: 8 }}>Explore practical training opportunities and learning progress across Central, Eastern, Northern, and Western regions.</p>
          <Button type="button" variant="secondary" size="small" style={{ marginTop: 14 }} onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}>Back to overview</Button>
        </Card>
      </section>
    </>
  );
}
