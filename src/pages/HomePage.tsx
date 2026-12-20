import { AuthLink } from '../components/AuthLink';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Button, Card, Tag, useToast } from '../components/ui';
import { callApi } from '../lib/api';
import { placements } from '../data/content';
import { usePublishedRecords } from '../lib/usePublishedRecords';
import { useSitePage } from '../lib/siteContent';
import { isSiteFeatureEnabled, siteRegions } from '../lib/siteSettings';
import { usePublishedSiteSettings } from '../lib/usePublishedSiteSettings';
import { formatCalendarDate } from '../lib/calendarDate';
import { usePublicImageMedia, WebsiteImage } from '../components/WebsiteImage';
import { EditorialImageCarousel } from '../components/EditorialImageCarousel';
import { VerifiedBadge } from '../components/VerifiedBadge';
import hero480 from '../assets/home/hero-students-480.webp';
import hero960 from '../assets/home/hero-students-960.webp';
import hero1440 from '../assets/home/hero-students-1440.webp';
import students480 from '../assets/home/students-collaboration-480.webp';
import students960 from '../assets/home/students-collaboration-960.webp';
import students1440 from '../assets/home/students-collaboration-1440.webp';
import host480 from '../assets/home/host-mentorship-480.webp';
import host960 from '../assets/home/host-mentorship-960.webp';
import host1440 from '../assets/home/host-mentorship-1440.webp';
import work480 from '../assets/home/workplace-learning-480.webp';
import work960 from '../assets/home/workplace-learning-960.webp';
import work1440 from '../assets/home/workplace-learning-1440.webp';

type Listing = { id: string; organizationVerified?: boolean; title?: string; role: string; host: string; town: string; district?: string; region: string; institution?: string; discipline?: string; slots: number; applicationDeadline?: string; publishedAt?: string; duration?: string; stipend?: string };
type Partner = { id: string; verified?: boolean; name: string; town?: string; region?: string; placementCount?: number };
type News = { id: string; title: string; body: string; category?: string };
type Testimonial = { id: string; quote: string; author: string; organization?: string };
type PublicInsights = { totals: { activeUsers: number; activeStudents: number; placedStudents: number; completedPlacements: number; verifiedOrganizations: number; verifiedInstitutions: number } };
const prototypeListings: Listing[] = placements.map((item) => ({ ...item, id: String(item.id), title: item.role }));
const emptyNews: News[] = [];
const emptyTestimonials: Testimonial[] = [];
const homeImageKeys = ['home.hero', 'home.student-opportunities', 'home.institution-partnerships', 'home.employer-partnerships', 'home.internship-experience', 'home.partner-network'];
const responsiveSrcSet = (small: string, medium: string, large: string) => `${small} 480w, ${medium} 960w, ${large} 1440w`;
const homePhotoDefaults = {
  hero: { src: hero480, srcSet: responsiveSrcSet(hero480, hero960, hero1440) },
  students: { src: students480, srcSet: responsiveSrcSet(students480, students960, students1440) },
  host: { src: host480, srcSet: responsiveSrcSet(host480, host960, host1440) },
  workplace: { src: work480, srcSet: responsiveSrcSet(work480, work960, work1440) },
};
const lifecycle = [
  ['01', 'Discover', 'Search approved opportunities by discipline, district, region, or institution.', '/internships'],
  ['02', 'Prepare', 'Build your profile, CV, skills evidence, and application with practical guidance.', '/resources'],
  ['03', 'Apply', 'Send applications through the platform and keep your next step visible.', '/internships'],
  ['04', 'Learn', 'Capture weekly tasks, reflections, and supervisor feedback in your logbook.', '/logbook'],
  ['05', 'Evidence', 'Track assessments and turn your placement into a credible record of growth.', '/skills'],
  ['06', 'Launch', 'Use your experience, report, and CV to move confidently toward work.', '/cv'],
];

function AnimatedMetric({ value, label }: { value: number | '—'; label: string }) {
  const metricRef = useRef<HTMLDivElement>(null);
  const [started, setStarted] = useState(false);
  const [displayValue, setDisplayValue] = useState(0);

  useEffect(() => {
    if (typeof value !== 'number' || started || !metricRef.current) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || !('IntersectionObserver' in window)) {
      setDisplayValue(value);
      setStarted(true);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setStarted(true);
        observer.disconnect();
      }
    }, { threshold: 0.35 });
    observer.observe(metricRef.current);
    return () => observer.disconnect();
  }, [started, value]);

  useEffect(() => {
    if (!started || typeof value !== 'number') return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setDisplayValue(value);
      return;
    }
    const startedAt = performance.now();
    const duration = 900;
    let frame = 0;
    const animate = (now: number) => {
      const progress = Math.min((now - startedAt) / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplayValue(Math.round(value * eased));
      if (progress < 1) frame = window.requestAnimationFrame(animate);
    };
    frame = window.requestAnimationFrame(animate);
    return () => window.cancelAnimationFrame(frame);
  }, [started, value]);

  const shownValue = typeof value === 'number' ? (started ? displayValue : 0).toLocaleString('en-UG') : value;
  return <div ref={metricRef}><strong aria-label={`${value === '—' ? 'Metric unavailable' : value} ${label}`}>{shownValue}</strong><span>{label}</span></div>;
}

export function HomePage() {
  const { settings } = usePublishedSiteSettings();
  const { records: published, loading, isPrototype } = usePublishedRecords<Listing>('internships', prototypeListings);
  const { records: news } = usePublishedRecords<News>('news', emptyNews);
  const { records: testimonials } = usePublishedRecords<Testimonial>('testimonials', emptyTestimonials);
  const { page } = useSitePage('home');
  const home = settings.home;
  const showAnnouncements = isSiteFeatureEnabled(settings, 'homeAnnouncements');
  const showNewsletter = isSiteFeatureEnabled(settings, 'newsletterSignup');
  const [partners, setPartners] = useState<Partner[]>([]);
  const imageMedia = usePublicImageMedia([...homeImageKeys, ...partners.map((partner) => `institution:${partner.id}`)]);
  const imageAssignments = imageMedia.images;
  const sectionGalleries = useMemo(() => {
    const gallery = (slotKey: string, fallback: { key: string; fallbackLabel: string; fallbackAltText: string; fallbackSrc: string; fallbackSrcSet: string; sizes: string; caption: string }) => {
      const collection = imageMedia.collections[slotKey];
      const items = collection?.items?.length ? collection.items.map((assignment, index) => ({ ...fallback, key: `${slotKey}-${index}`, assignment })) : [{ ...fallback, assignment: imageAssignments[slotKey] }];
      return { items, rotationEnabled: collection?.autoRotate ?? false, rotationIntervalMs: collection?.rotationIntervalMs ?? 4500 };
    };
    return {
      hero: gallery('home.hero', { key: 'hero', fallbackLabel: 'Students collaborating on a laptop in a shared study space', fallbackAltText: 'Students collaborating on a laptop in a shared study space', fallbackSrc: homePhotoDefaults.hero.src, fallbackSrcSet: homePhotoDefaults.hero.srcSet, sizes: '(max-width: 900px) 100vw, 48vw', caption: 'Collaborative learning, built around real work' }),
      students: gallery('home.student-opportunities', { key: 'students', fallbackLabel: 'Students collaborating while exploring opportunities', fallbackAltText: 'Students collaborating while exploring opportunities', fallbackSrc: homePhotoDefaults.students.src, fallbackSrcSet: homePhotoDefaults.students.srcSet, sizes: '(max-width: 760px) 90vw, 32vw', caption: 'Find your next opportunity' }),
      hosts: gallery('home.employer-partnerships', { key: 'hosts', fallbackLabel: 'A mentor guiding a learner at a laptop', fallbackAltText: 'A mentor guiding a learner at a laptop', fallbackSrc: homePhotoDefaults.host.src, fallbackSrcSet: homePhotoDefaults.host.srcSet, sizes: '(max-width: 760px) 90vw, 32vw', caption: 'Mentorship in practice' }),
      institutions: gallery('home.institution-partnerships', { key: 'institutions', fallbackLabel: 'Learners planning a project together', fallbackAltText: 'Learners planning a project together', fallbackSrc: homePhotoDefaults.workplace.src, fallbackSrcSet: homePhotoDefaults.workplace.srcSet, sizes: '(max-width: 760px) 90vw, 48vw', caption: 'Learning across institutions' }),
      experience: gallery('home.internship-experience', { key: 'experience', fallbackLabel: 'Colleagues learning together during a workplace project', fallbackAltText: 'Colleagues learning together during a workplace project', fallbackSrc: homePhotoDefaults.workplace.src, fallbackSrcSet: homePhotoDefaults.workplace.srcSet, sizes: '(max-width: 900px) 90vw, 48vw', caption: 'A placement is a record of learning' }),
      network: gallery('home.partner-network', { key: 'network', fallbackLabel: 'Verified partner institutions collaborating', fallbackAltText: 'Verified partner institutions collaborating', fallbackSrc: homePhotoDefaults.workplace.src, fallbackSrcSet: homePhotoDefaults.workplace.srcSet, sizes: '(max-width: 900px) 90vw, 48vw', caption: 'A growing verified network' }),
    };
  }, [imageAssignments, imageMedia.collections]);
  const [publicInsights, setPublicInsights] = useState<PublicInsights | null>(null);
  const [email, setEmail] = useState('');
  const [subscriberName, setSubscriberName] = useState('');
  const [query, setQuery] = useState('');
  const [regionFilter, setRegionFilter] = useState('');
  const [disciplineFilter, setDisciplineFilter] = useState('');
  const [view, setView] = useState<'latest' | 'closing'>('latest');
  const [submitting, setSubmitting] = useState(false);
  const [subscriptionMessage, setSubscriptionMessage] = useState('');
  const toast = useToast();

  useEffect(() => {
    void callApi<{ records: Partner[] }>('getPublicInstitutions').then((result) => setPartners(result.records.slice(0, 6))).catch(() => undefined);
    void callApi<PublicInsights>('getPublicInsights').then(setPublicInsights).catch(() => undefined);
  }, []);
  const regions = useMemo(() => [...new Set(published.map((item) => item.region).filter(Boolean))].sort(), [published]);
  const disciplines = useMemo(() => [...new Set(published.map((item) => item.discipline).filter(Boolean))].sort(), [published]);
  const filtered = useMemo(() => {
    const term = query.trim().toLocaleLowerCase();
    return published.filter((item) => {
      const haystack = `${item.title || item.role} ${item.host} ${item.town} ${item.district || ''} ${item.institution || ''} ${item.discipline || ''}`.toLocaleLowerCase();
      return (!term || haystack.includes(term)) && (!regionFilter || item.region === regionFilter) && (!disciplineFilter || item.discipline === disciplineFilter);
    });
  }, [published, query, regionFilter, disciplineFilter]);
  const latest = [...filtered].sort((a, b) => String(b.publishedAt || '').localeCompare(String(a.publishedAt || '')));
  const closing = [...filtered].filter((item) => item.applicationDeadline).sort((a, b) => String(a.applicationDeadline).localeCompare(String(b.applicationDeadline)));
  const visiblePlacements = (view === 'closing' ? closing : latest).slice(0, 4);
  const availableSlots = published.reduce((total, placement) => total + Number(placement.slots || 0), 0);
  const formatDate = (value?: string) => formatCalendarDate(value, 'en-UG', 'medium') || 'Deadline not specified';
  async function subscribe(event: FormEvent) { event.preventDefault(); setSubmitting(true); setSubscriptionMessage(''); try { await callApi('subscribeWeeklyPlacementEmail', { email, name: subscriberName }); setSubscriptionMessage('Check your inbox for a confirmation link. Unconfirmed addresses must confirm first; newsletter delivery is not active yet for this address. After confirmation, newsletter delivery is active.'); setEmail(''); setSubscriberName(''); toast('Check your inbox to confirm your subscription.'); } catch (cause) { setSubscriptionMessage(cause instanceof Error ? cause.message : 'We could not record this request.'); } finally { setSubmitting(false); } }
  const clearFilters = () => { setQuery(''); setRegionFilter(''); setDisciplineFilter(''); };

  return <>
    {showAnnouncements && page.announcement && <aside className="notice-card" aria-label="Announcement">{page.announcement}</aside>}
    <section className="editorial-hero" aria-labelledby="home-title">
      <div className="editorial-hero__copy"><p className="eyebrow">{page.eyebrow || home.eyebrow}</p><h1 id="home-title">{page.title || home.title}<em> that counts.</em></h1><p className="editorial-hero__lede">{page.description || home.description}</p><form className="hero-search" onSubmit={(event) => { event.preventDefault(); document.getElementById('live-placements')?.scrollIntoView({ behavior: 'smooth' }); }}><span aria-hidden="true">⌕</span><input aria-label="Search placements" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search roles, hosts, towns or disciplines" /><button type="submit">Find a placement <span aria-hidden="true">↗</span></button></form><div className="hero-links"><Link to={home.primaryCtaHref}>{home.primaryCtaLabel} <span>↗</span></Link><Link to={home.secondaryCtaHref}>{home.secondaryCtaLabel} <span>↗</span></Link></div>{isPrototype && <p className="form-hint">Showing examples while published opportunities load. Check the discovery page for live data.</p>}</div>
      <div className="home-hero-photo"><EditorialImageCarousel {...sectionGalleries.hero} items={sectionGalleries.hero.items} layout="hero" label="Students and mentors learning together" /></div>
    </section>
    <section className="stats-ticker" aria-label="Placement network snapshot"><div><strong>{loading ? '—' : published.length}</strong><span>published opportunities</span></div><div><strong>{availableSlots || '—'}</strong><span>available places</span></div><div><strong>{new Set(published.map((item) => item.region).filter(Boolean)).size || '—'}</strong><span>regions represented</span></div><div><strong>{partners.length || '—'}</strong><span>verified institutions</span></div></section>
    <section className="impact-band" aria-labelledby="impact-title"><div className="impact-band__intro"><p className="eyebrow">Impact so far</p><h2 id="impact-title">A growing network for practical learning.</h2><p>Aggregate figures from active platform records. No personal details are shown.</p></div><div className="impact-band__grid"><AnimatedMetric value={publicInsights?.totals.activeUsers ?? '—'} label="active members" /><AnimatedMetric value={publicInsights?.totals.placedStudents ?? '—'} label="students with placements" /><AnimatedMetric value={publicInsights?.totals.completedPlacements ?? '—'} label="completed placements" /><AnimatedMetric value={publicInsights && Number.isFinite(publicInsights.totals.verifiedOrganizations) && Number.isFinite(publicInsights.totals.verifiedInstitutions) ? publicInsights.totals.verifiedOrganizations + publicInsights.totals.verifiedInstitutions : '—'} label="verified partners" /></div></section>
    <section className="doors-section" aria-labelledby="doors-title"><div className="section-heading"><div><p className="eyebrow">Choose your doorway</p><h2 id="doors-title">Three ways into the network.</h2><p className="muted small">Different roles. One shared standard for practical learning.</p></div></div><div className="doors-grid">
      <div className="door door--green"><Link className="door-copy" to="/students"><span className="door-number">01</span><span className="door-arrow" aria-hidden="true">↗</span><h3>Students</h3><p>Find a placement, build evidence, and make every week count.</p></Link><EditorialImageCarousel {...sectionGalleries.students} items={sectionGalleries.students.items} layout="student" label="Student opportunity gallery" /></div>
      <div className="door door--yellow"><AuthLink className="door-copy" to="/signup?role=hostSupervisor"><span className="door-number">02</span><span className="door-arrow" aria-hidden="true">↗</span><h3>Host organisations</h3><p>Offer meaningful experience through a verified, guided workflow.</p></AuthLink><EditorialImageCarousel {...sectionGalleries.hosts} items={sectionGalleries.hosts.items} layout="host" label="Host mentorship gallery" /></div>
      <div className="door door--terracotta"><AuthLink className="door-copy" to="/signup?role=universityCoordinator"><span className="door-number">03</span><span className="door-arrow" aria-hidden="true">↗</span><h3>Universities</h3><p>Coordinate students, supervisors, visits, and progress in one place.</p></AuthLink><EditorialImageCarousel {...sectionGalleries.institutions} items={sectionGalleries.institutions.items} layout="institution" label="University partnership gallery" /></div>
    </div></section>
    <section className="lifecycle-section" aria-labelledby="lifecycle-title"><div className="section-heading"><div><p className="eyebrow">The InternshipNodes method</p><h2 id="lifecycle-title">From first search to first job.</h2></div><Link className="button button--secondary button--small" to="/resources">Explore resources</Link></div><div className="lifecycle-grid">{lifecycle.map(([number, title, text, href]) => <Link className="lifecycle-step" key={number} to={href}><span>{number}</span><h3>{title}</h3><p>{text}</p><b aria-hidden="true">↗</b></Link>)}</div><div className="lifecycle-feature"><div className="lifecycle-feature__copy"><p className="eyebrow">Make the learning visible</p><h3>Real tasks. Weekly reflection. A stronger record.</h3><p>Use the digital logbook to capture work completed, reflect on progress, and keep supervisor feedback connected to the placement.</p><Link className="button button--secondary button--small lifecycle-feature__link" to="/logbook">Explore the digital logbook <span aria-hidden="true">↗</span></Link></div><div className="lifecycle-feature__image"><EditorialImageCarousel {...sectionGalleries.experience} items={sectionGalleries.experience.items} layout="feature" label="Workplace learning and logbook gallery" /></div></div></section>
    <section className="live-section" id="live-placements" aria-labelledby="live-title"><div className="section-heading"><div><p className="eyebrow">Live from the network</p><h2 id="live-title">Placements worth showing up for.</h2><p className="muted small">Only approved public listings appear here.</p></div><Link className="button button--secondary button--small" to="/internships">View all placements</Link></div><div className="live-controls"><label>Region<select value={regionFilter} onChange={(event) => setRegionFilter(event.target.value)}><option value="">All regions</option>{regions.map((item) => <option key={item} value={item}>{item}</option>)}</select></label><label>Discipline<select value={disciplineFilter} onChange={(event) => setDisciplineFilter(event.target.value)}><option value="">All disciplines</option>{disciplines.map((item) => <option key={item}>{item}</option>)}</select></label><div className="live-tabs" role="tablist"><button type="button" className={view === 'latest' ? 'is-active' : ''} onClick={() => setView('latest')} role="tab" aria-selected={view === 'latest'}>Latest added</button><button type="button" className={view === 'closing' ? 'is-active' : ''} onClick={() => setView('closing')} role="tab" aria-selected={view === 'closing'}>Closing soon</button></div>{(query || regionFilter || disciplineFilter) && <button className="button button--quiet button--small" type="button" onClick={clearFilters}>Clear filters</button>}</div><div className="live-list">{visiblePlacements.length ? visiblePlacements.map((item, index) => <Link className="live-row" key={item.id} to={`/internships/${item.id}`}><span className="live-index">0{index + 1}</span><div><h3>{item.title || item.role}</h3><p><VerifiedBadge kind="organization" verified={item.organizationVerified === true} />{item.host} · {item.town}{item.discipline ? ` · ${item.discipline}` : ''}</p></div><span className="live-region">{item.region}</span><span className="live-slots">{item.slots} {item.slots === 1 ? 'place' : 'places'}<small>available</small></span><span className="live-deadline">Closes {formatDate(item.applicationDeadline)} <b>↗</b></span></Link>) : <Card><p className="muted small">{isPrototype ? 'Example placements are available after loading live data.' : 'No published placements match these filters yet.'}</p><Link className="button button--quiet button--small" to="/internships">Browse all placements</Link></Card>}</div></section>
    <section className="trust-band" aria-labelledby="trust-title"><div><p className="eyebrow">Why it’s trusted</p><h2 id="trust-title">Practical learning with <em>accountability</em> built in.</h2><p className="trust-band__intro">A clearer record of the work behind every opportunity, with the people responsible for the placement visible at each stage.</p></div><div className="trust-points"><article><h3>Verified hosts</h3><p>Organisations are reviewed before their placement requests can become public listings.</p></article><article><h3>Named supervision</h3><p>Students know who reviews their logbook, while coordinators can follow progress in their institution.</p></article><article><h3>Safeguarding</h3><p>Privacy-aware records, reporting routes, and role-scoped access keep sensitive details protected.</p></article></div><Link className="button button--primary" to="/about">How it works <span aria-hidden="true">↗</span></Link></section>
    <section className="section" aria-labelledby="network-title"><div className="section-heading"><div><p className="eyebrow">Verified network</p><h2 id="network-title">Partner institutions</h2><p className="muted small">Profiles and counts are drawn from the public verified directory.</p></div><Link className="button button--quiet button--small" to="/institutions">View directory</Link></div><EditorialImageCarousel {...sectionGalleries.network} items={sectionGalleries.network.items} layout="network" label="Partner institutions and collaborative learning gallery" />{partners.length ? <div className="grid grid--three">{partners.map((partner) => <Card key={partner.id}><WebsiteImage assignment={imageAssignments[`institution:${partner.id}`]} className="public-content-image" fallbackLabel={`Verified institution: ${partner.name}`} /><div className="cluster cluster--between"><h3><VerifiedBadge kind="institution" verified={partner.verified === true} />{partner.name}</h3></div><p className="muted small">{partner.town || 'Uganda'}{partner.region ? ` · ${partner.region}` : ''}</p>{typeof partner.placementCount === 'number' && <p className="muted small">{partner.placementCount} published placements</p>}</Card>)}</div> : <Card><p className="muted small">No verified institutions are available for public display yet.</p></Card>}</section>
    <section className="section home-editorial-grid"><Card className="editorial-note"><p className="eyebrow">Across Uganda</p><h2>One starting point. Four regions of possibility.</h2><p className="muted small">Browse current published coverage across Central, Eastern, Northern, and Western Uganda.</p><div className="region-pills">{siteRegions.map((region) => <Link key={region} to={`/internships?region=${encodeURIComponent(region)}`}>{region}<span>{published.filter((item) => item.region === region).length}</span></Link>)}</div></Card>{showNewsletter && <Card className="newsletter-card"><p className="eyebrow">Weekly placement email</p><h2>Keep the next opportunity close.</h2><p className="muted small">Receive optional weekly updates about published placements. We will email a confirmation link first; account and security messages are separate.</p><form className="newsletter-form" onSubmit={(event) => void subscribe(event)}><input type="text" maxLength={160} value={subscriberName} onChange={(event) => setSubscriberName(event.target.value)} placeholder="Your name (optional)" aria-label="Name (optional)" /><input type="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" aria-label="Email address" /><Button type="submit" variant="primary" disabled={submitting}>{submitting ? 'Saving…' : 'Subscribe'}</Button></form>{subscriptionMessage && <p className="form-hint" role="status">{subscriptionMessage}</p>}</Card>} </section>
    {(news.length > 0 || testimonials.length > 0) && <section className="section" aria-labelledby="voices-title"><div className="section-heading"><div><p className="eyebrow">From the programme</p><h2 id="voices-title">News and community voices.</h2></div></div><div className="grid grid--three">{news.slice(0, 2).map((item) => <Card key={item.id} className="stack stack--tight"><Tag>{item.category || 'Update'}</Tag><h3>{item.title}</h3><p className="muted small">{item.body}</p></Card>)}{testimonials.slice(0, 2).map((item) => <Card key={item.id} className="stack"><p>“{item.quote}”</p><p className="muted small"><strong>{item.author}</strong>{item.organization ? ` · ${item.organization}` : ''}</p></Card>)}</div></section>}
  </>;
}
