import { Link } from 'react-router-dom';
import { Card, MetricCard, Tag } from '../components/ui';
import { placements } from '../data/content';
import { usePublishedRecords } from '../lib/usePublishedRecords';
import { useSitePage } from '../lib/siteContent';
import { siteRegions } from '../lib/siteSettings';
import { usePublishedSiteSettings } from '../lib/usePublishedSiteSettings';

type Listing = { id: string; title?: string; role: string; host: string; town: string; region: string; slots: number };
const prototypeListings: Listing[] = placements.map((item) => ({ ...item, id: String(item.id), title: item.role }));

export function HomePage() {
  const { settings } = usePublishedSiteSettings();
  const { records: published, loading, isPrototype } = usePublishedRecords<Listing>('internships', prototypeListings);
  const { page } = useSitePage('home');
  const availableSlots = published.reduce((total, placement) => total + Number(placement.slots || 0), 0);
  const home = settings.home;
  return <>
    {page.announcement && <aside className="notice-card" aria-label="Announcement" style={{ marginBottom: 18 }}>{page.announcement}</aside>}
    <section className="hero" aria-labelledby="home-title"><div className="hero-copy"><p className="eyebrow">{page.eyebrow || home.eyebrow}</p><h1 id="home-title">{page.title || home.title}</h1><p className="muted">{page.description || home.description}</p><div className="hero-actions"><Link className="button button--primary" to={home.primaryCtaHref}>{home.primaryCtaLabel}</Link><Link className="button button--secondary" to={home.secondaryCtaHref}>{home.secondaryCtaLabel}</Link><Link className="button button--quiet" to={home.tertiaryCtaHref}>{home.tertiaryCtaLabel}</Link></div>{isPrototype && <p className="form-hint" style={{ marginTop: 16 }}>These listings are examples, not current opportunities. Check back for live listings.</p>}</div><nav className="hero-stack" aria-label={home.toolsTitle}><Link to="/internships"><div>Internships<span>Browse published opportunities across Uganda</span></div><span className="hero-arrow" aria-hidden="true">↗</span></Link><Link to="/resources"><div>Student resources<span>Templates, guidance, and answers</span></div><span className="hero-arrow" aria-hidden="true">↗</span></Link><Link to="/logbook"><div>Digital logbook<span>Capture what you learn each week</span></div><span className="hero-arrow" aria-hidden="true">↗</span></Link></nav></section>
    <section aria-labelledby="coverage-title"><div className="section-heading"><div><p className="eyebrow">{home.regionsEyebrow}</p><h2 id="coverage-title">{home.regionsTitle}</h2><p className="muted small">{loading ? 'Loading published listings…' : isPrototype ? 'Example placement listings are shown here, not current opportunities.' : home.regionsDescription}</p></div><Link className="button button--quiet button--small" to="/internships">View all internships</Link></div><div className="grid">{siteRegions.map((region) => { const count = published.filter((placement) => placement.region === region).length; return <Card key={region} className="card--accent"><div className="cluster cluster--between"><h3>{region}</h3><Tag tone="warning">{count} {count === 1 ? 'listing' : 'listings'}</Tag></div><p className="muted small" style={{ marginTop: 10 }}>{home.regions[region].towns}</p></Card>; })}</div><div className="grid section"><MetricCard label="Regions represented" value={siteRegions.length} note="Central, Eastern, Northern, and Western" /><MetricCard label="Published opportunities" value={published.length} note="Live listings available to browse" /><MetricCard label="Available slots" value={availableSlots} note="As represented in published listings" /></div></section>
    <section className="section" aria-labelledby="tools-title"><div className="section-heading"><div><p className="eyebrow">{home.toolsEyebrow}</p><h2 id="tools-title">{home.toolsTitle}</h2><p className="muted">{home.toolsDescription}</p></div><Link className="button button--secondary button--small" to="/resources">All resources</Link></div><div className="grid">{home.quickLinks.map((item) => <Card key={item.href + item.label}><h3>{item.label}</h3><p className="muted small" style={{ marginTop: 8 }}>{item.description}</p><Link className="button button--quiet button--small" to={item.href} style={{ marginTop: 14 }}>Open {item.label.toLowerCase()} <span aria-hidden="true">→</span></Link></Card>)}</div></section>
  </>;
}
