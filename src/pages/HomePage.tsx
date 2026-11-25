import { Link } from 'react-router-dom';
import { Card, MetricCard, Tag } from '../components/ui';
import { placements, regions } from '../data/content';

const quickLinks = [
  { to: '/logbook', title: 'Digital logbook', detail: 'Keep weekly learning and tasks in one place.' },
  { to: '/dashboard', title: 'Dashboard', detail: 'A snapshot of placement and progress tools.' },
  { to: '/skills', title: 'Skills', detail: 'Reflect on the skills you are building.' },
  { to: '/cv', title: 'CV guidance', detail: 'Prepare a clear CV for Ugandan employers.' },
  { to: '/report', title: 'Report help', detail: 'Explore a practical internship report outline.' },
];

export function HomePage() {
  const availableSlots = placements.reduce((total, placement) => total + placement.slots, 0);

  return (
    <>
      <section className="hero" aria-labelledby="home-title">
        <div className="hero-copy">
          <p className="eyebrow">Practical experience, within reach</p>
          <h1 id="home-title">Attachment that builds careers across Uganda.</h1>
          <p className="muted">
            Explore field attachment opportunities, find useful student resources, and make each week of
            practical experience count—from Kampala to Gulu, Jinja to Mbarara.
          </p>
          <div className="hero-actions">
            <Link className="button button--primary" to="/internships">Explore internships</Link>
            <Link className="button button--secondary" to="/resources">Browse resources</Link>
          </div>
          <p className="form-hint" style={{ marginTop: 16 }}>
            Frontend prototype: page interactions are simulated; account and application services are not connected.
          </p>
        </div>
        <nav className="hero-stack" aria-label="Student tools">
          <Link to="/internships"><div>Internships<span>Browse opportunities across Uganda</span></div><span className="hero-arrow" aria-hidden="true">↗</span></Link>
          <Link to="/resources"><div>Student resources<span>Templates, guidance, and answers</span></div><span className="hero-arrow" aria-hidden="true">↗</span></Link>
          <Link to="/logbook"><div>Digital logbook<span>Capture what you learn each week</span></div><span className="hero-arrow" aria-hidden="true">↗</span></Link>
        </nav>
      </section>

      <section aria-labelledby="coverage-title">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Four regions, one starting point</p>
            <h2 id="coverage-title">Opportunities across Uganda</h2>
            <p className="muted small">Sample placement listings currently represented in this prototype.</p>
          </div>
          <Link className="button button--quiet button--small" to="/internships">View all internships</Link>
        </div>
        <div className="grid">
          {regions.map((region) => {
            const count = placements.filter((placement) => placement.region === region.name).length;
            return (
              <Card key={region.name} className="card--accent">
                <div className="cluster cluster--between">
                  <h3>{region.name}</h3>
                  <Tag tone="warning">{count} {count === 1 ? 'listing' : 'listings'}</Tag>
                </div>
                <p className="muted small" style={{ marginTop: 10 }}>{region.towns}</p>
              </Card>
            );
          })}
        </div>
        <div className="grid section">
          <MetricCard label="Regions represented" value={regions.length} note="Central, Eastern, Northern, and Western" />
          <MetricCard label="Sample opportunities" value={placements.length} note="Listings available to browse" />
          <MetricCard label="Available slots" value={availableSlots} note="As represented in sample listings" />
        </div>
      </section>

      <section className="section" aria-labelledby="tools-title">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Prepare for the whole experience</p>
            <h2 id="tools-title">Tools for your attachment journey</h2>
            <p className="muted">Quick access to planning, progress, and career resources.</p>
          </div>
          <Link className="button button--secondary button--small" to="/resources">All resources</Link>
        </div>
        <div className="grid">
          {quickLinks.map((item) => (
            <Card key={item.to}>
              <h3>{item.title}</h3>
              <p className="muted small" style={{ marginTop: 8 }}>{item.detail}</p>
              <Link className="button button--quiet button--small" to={item.to} style={{ marginTop: 14 }}>
                Open {item.title.toLowerCase()} <span aria-hidden="true">→</span>
              </Link>
            </Card>
          ))}
        </div>
      </section>
    </>
  );
}
