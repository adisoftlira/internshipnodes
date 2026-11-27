import { Link } from 'react-router-dom';
import { Card, MetricCard, Tag } from '../components/ui';
import { placements, regions } from '../data/content';
import { usePublishedRecords } from '../lib/usePublishedRecords';
import { useSitePage } from '../lib/siteContent';

 type Listing = { id: string; title?: string; role: string; host: string; town: string; region: string; slots: number };
const prototypeListings: Listing[] = placements.map((item) => ({ ...item, id: String(item.id), title: item.role }));

const quickLinks = [
  { to: '/logbook', title: 'Digital logbook', detail: 'Keep weekly learning and tasks in one place.' },
  { to: '/dashboard', title: 'Dashboard', detail: 'A snapshot of placement progress and tools.' },
  { to: '/skills', title: 'Skills', detail: 'Reflect on the skills you are building.' },
  { to: '/cv', title: 'CV guidance', detail: 'Prepare a clear CV for Ugandan employers.' },
  { to: '/report', title: 'Report help', detail: 'Explore a practical internship report outline.' },
];

export function HomePage() {
  const { records: published, loading, isPrototype } = usePublishedRecords<Listing>('internships', prototypeListings);
  const { page } = useSitePage('home');
  const availableSlots = published.reduce((total, placement) => total + Number(placement.slots || 0), 0);

  return (
    <>
      {page.announcement && <aside className="notice-card" aria-label="Announcement" style={{ marginBottom: 18 }}>{page.announcement}</aside>}
      <section className="hero" aria-labelledby="home-title">
        <div className="hero-copy">
          <p className="eyebrow">{page.eyebrow}</p>
          <h1 id="home-title">{page.title}</h1>
          <p className="muted">{page.description}</p>
          <div className="hero-actions"><Link className="button button--primary" to="/internships">Explore internships</Link><Link className="button button--secondary" to="/signup">Join as a student or organization</Link><Link className="button button--quiet" to="/resources">Browse resources</Link></div>
          {isPrototype && <p className="form-hint" style={{ marginTop: 16 }}>These listings are examples, not current opportunities. Check back for live listings.</p>}
        </div>
        <nav className="hero-stack" aria-label="Student tools">
          <Link to="/internships"><div>Internships<span>Browse published opportunities across Uganda</span></div><span className="hero-arrow" aria-hidden="true">↗</span></Link>
          <Link to="/resources"><div>Student resources<span>Templates, guidance, and answers</span></div><span className="hero-arrow" aria-hidden="true">↗</span></Link>
          <Link to="/logbook"><div>Digital logbook<span>Capture what you learn each week</span></div><span className="hero-arrow" aria-hidden="true">↗</span></Link>
        </nav>
      </section>
      <section aria-labelledby="coverage-title">
        <div className="section-heading"><div><p className="eyebrow">Four regions, one starting point</p><h2 id="coverage-title">Opportunities across Uganda</h2><p className="muted small">{loading ? 'Loading published listings…' : isPrototype ? 'Example placement listings are shown here, not current opportunities.' : 'Current published placement listings.'}</p></div><Link className="button button--quiet button--small" to="/internships">View all internships</Link></div>
        <div className="grid">{regions.map((region) => { const count = published.filter((placement) => placement.region === region.name).length; return <Card key={region.name} className="card--accent"><div className="cluster cluster--between"><h3>{region.name}</h3><Tag tone="warning">{count} {count === 1 ? 'listing' : 'listings'}</Tag></div><p className="muted small" style={{ marginTop: 10 }}>{region.towns}</p></Card>; })}</div>
        <div className="grid section"><MetricCard label="Regions represented" value={regions.length} note="Central, Eastern, Northern, and Western" /><MetricCard label="Published opportunities" value={published.length} note="Live listings available to browse" /><MetricCard label="Available slots" value={availableSlots} note="As represented in published listings" /></div>
      </section>
      <section className="section" aria-labelledby="tools-title"><div className="section-heading"><div><p className="eyebrow">Prepare for the whole experience</p><h2 id="tools-title">Tools for your attachment journey</h2><p className="muted">Quick access to planning, progress, and career resources.</p></div><Link className="button button--secondary button--small" to="/resources">All resources</Link></div><div className="grid">{quickLinks.map((item) => <Card key={item.to}><h3>{item.title}</h3><p className="muted small" style={{ marginTop: 8 }}>{item.detail}</p><Link className="button button--quiet button--small" to={item.to} style={{ marginTop: 14 }}>Open {item.title.toLowerCase()} <span aria-hidden="true">→</span></Link></Card>)}</div></section>
    </>
  );
}
