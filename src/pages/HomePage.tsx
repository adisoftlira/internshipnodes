import { useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { AuthLink } from '../components/AuthLink';
import { Button, Card, useToast } from '../components/ui';
import { EditorialImageCarousel } from '../components/EditorialImageCarousel';
import { VerifiedBadge } from '../components/VerifiedBadge';
import { callApi } from '../lib/api';
import { placements } from '../data/content';
import { formatCalendarDate } from '../lib/calendarDate';
import { useAuth } from '../lib/AuthContext';
import { useSitePage } from '../lib/siteContent';
import { usePublishedRecords } from '../lib/usePublishedRecords';
import { usePublishedSiteSettings } from '../lib/usePublishedSiteSettings';
import { isSiteFeatureEnabled } from '../lib/siteSettings';
import { usePublicImageMedia } from '../components/WebsiteImage';
import hero480 from '../assets/home/hero-students-480.webp';
import hero960 from '../assets/home/hero-students-960.webp';
import hero1440 from '../assets/home/hero-students-1440.webp';

type Listing = { id: string; organizationVerified?: boolean; title?: string; role: string; host: string; town: string; district?: string; region: string; institution?: string; discipline?: string; slots: number; applicationDeadline?: string; publishedAt?: string };
const prototypeListings: Listing[] = placements.map((item) => ({ ...item, id: String(item.id), title: item.role }));
const heroSrcSet = `${hero480} 480w, ${hero960} 960w, ${hero1440} 1440w`;

export function HomePage() {
  const { user, profile } = useAuth();
  const { settings } = usePublishedSiteSettings();
  const { records: published, loading, isPrototype } = usePublishedRecords<Listing>('internships', prototypeListings);
  const { page } = useSitePage('home');
  const home = settings.home;
  const showAnnouncements = isSiteFeatureEnabled(settings, 'homeAnnouncements');
  const showNewsletter = isSiteFeatureEnabled(settings, 'newsletterSignup');
  const imageMedia = usePublicImageMedia(['home.hero']);
  const imageAssignment = imageMedia.images['home.hero'];
  const heroGallery = useMemo(() => {
    const collection = imageMedia.collections['home.hero'];
    const fallback = {
      key: 'hero',
      fallbackLabel: 'Students collaborating on a laptop in a shared study space',
      fallbackAltText: 'Students collaborating on a laptop in a shared study space',
      fallbackSrc: hero480,
      fallbackSrcSet: heroSrcSet,
      sizes: '(max-width: 900px) 100vw, 48vw',
      caption: 'Collaborative learning, built around real work',
    };
    const items = collection?.items?.length
      ? collection.items.map((assignment, index) => ({ ...fallback, key: `home.hero-${index}`, assignment }))
      : [{ ...fallback, assignment: imageAssignment }];
    return { items, rotationEnabled: collection?.autoRotate ?? false, rotationIntervalMs: collection?.rotationIntervalMs ?? 4500 };
  }, [imageAssignment, imageMedia.collections]);
  const [email, setEmail] = useState('');
  const [subscriberName, setSubscriberName] = useState('');
  const [query, setQuery] = useState('');
  const [regionFilter, setRegionFilter] = useState('');
  const [disciplineFilter, setDisciplineFilter] = useState('');
  const [view, setView] = useState<'latest' | 'closing'>('latest');
  const [submitting, setSubmitting] = useState(false);
  const [subscriptionMessage, setSubscriptionMessage] = useState('');
  const toast = useToast();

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
  const formatDate = (value?: string) => formatCalendarDate(value, 'en-UG', 'medium') || 'Deadline not specified';
  const activeStudent = profile?.role === 'student' && profile.status === 'active';
  const activeHost = profile?.role === 'hostSupervisor' && profile.status === 'active' && Boolean(profile.organizationId);
  const activeInstitution = (profile?.role === 'universityCoordinator' || profile?.role === 'institutionAdmin') && profile.status === 'active' && Boolean(profile.institutionId);
  const studentHref = activeStudent ? '/dashboard' : !user ? '/signup?role=student&modal=1' : '/internships';
  const hostHref = activeHost ? '/organization' : !user ? '/signup?role=hostSupervisor&modal=1' : '/resources#connect-heading';
  const institutionHref = activeInstitution ? (profile?.role === 'institutionAdmin' ? '/institution-admin' : '/coordinator') : !user ? '/signup?role=universityCoordinator&modal=1' : '/resources#connect-heading';
  const studentAction = activeStudent ? 'Open student workspace' : !user ? 'Create a student account' : 'Find placements';
  const hostAction = activeHost ? 'Open host workspace' : !user ? 'Register as a host' : 'Discuss hosting';
  const institutionAction = activeInstitution ? 'Open institution workspace' : !user ? 'Register an institution' : 'Discuss a partnership';

  async function subscribe(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setSubscriptionMessage('');
    try {
      await callApi('subscribeWeeklyPlacementEmail', { email, name: subscriberName });
      setSubscriptionMessage('Check your inbox for a confirmation link. Newsletter delivery starts only after you confirm.');
      setEmail('');
      setSubscriberName('');
      toast('Check your inbox to confirm your subscription.');
    } catch (cause) {
      setSubscriptionMessage(cause instanceof Error ? cause.message : 'We could not record this request.');
    } finally {
      setSubmitting(false);
    }
  }

  const clearFilters = () => { setQuery(''); setRegionFilter(''); setDisciplineFilter(''); };

  return <div className="home-redesign">
    {showAnnouncements && page.announcement && <aside className="notice-card home-redesign__announcement" aria-label="Announcement">{page.announcement}</aside>}
    <section className="editorial-hero home-redesign__hero" aria-labelledby="home-title">
      <div className="editorial-hero__copy">
        <p className="eyebrow">{page.eyebrow || home.eyebrow}</p>
        <h1 id="home-title">{page.title || home.title}</h1>
        <p className="editorial-hero__lede">{page.description || home.description}</p>
        <form className="hero-search" onSubmit={(event) => { event.preventDefault(); document.getElementById('live-placements')?.scrollIntoView({ behavior: 'smooth' }); }}>
          <span aria-hidden="true">⌕</span>
          <input aria-label="Search placements" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search roles, hosts, towns or disciplines" />
          <button type="submit">Find a placement <span aria-hidden="true">↗</span></button>
        </form>
        <div className="home-redesign__hero-actions">
          <Link className="button button--primary" to={home.primaryCtaHref}>{home.primaryCtaLabel}<span aria-hidden="true">↗</span></Link>
          <Link className="button button--secondary" to={home.secondaryCtaHref}>{home.secondaryCtaLabel}<span aria-hidden="true">↗</span></Link>
        </div>
        {isPrototype && <p className="form-hint">Example placements are shown until published opportunities load. Open Find Placements for the current public listings.</p>}
      </div>
      <div className="home-hero-photo"><EditorialImageCarousel {...heroGallery} layout="hero" label="Students and mentors learning together" /></div>
    </section>

    <section className="home-redesign__intro" aria-labelledby="home-intro-title">
      <div><p className="eyebrow">InternshipNode · Adisoft Investment Ltd</p><h2 id="home-intro-title">One clear path from learning to work.</h2></div>
      <p>Discover approved placements, build practical evidence, and connect students, host organisations, and institutions through a guided experience.</p>
    </section>

    <section className="home-redesign__audiences section" aria-labelledby="home-audiences-title">
      <div className="section-heading"><div><p className="eyebrow">Choose your starting point</p><h2 id="home-audiences-title">A practical route for every partner.</h2></div></div>
      <div className="home-redesign__audience-grid">
        <article className="home-audience-card home-audience-card--student"><span className="home-audience-card__number">01 · STUDENTS</span><h3>Find your next placement.</h3><p>Search current opportunities, prepare a CV, and keep your learning progress together.</p><div className="home-audience-card__actions"><Link className="button button--primary button--small" to="/internships">Find placements</Link><AuthLink className="home-text-link" to={studentHref}>{studentAction} <span aria-hidden="true">↗</span></AuthLink></div></article>
        <article className="home-audience-card home-audience-card--host"><span className="home-audience-card__number">02 · HOSTS</span><h3>Offer meaningful experience.</h3><p>Explore the public host directory or learn how a verified organisation can support learners.</p><div className="home-audience-card__actions"><Link className="button button--secondary button--small" to="/organizations">Browse organisations</Link><AuthLink className="home-text-link" to={hostHref}>{hostAction} <span aria-hidden="true">↗</span></AuthLink></div></article>
        <article className="home-audience-card home-audience-card--institution"><span className="home-audience-card__number">03 · INSTITUTIONS</span><h3>Coordinate with confidence.</h3><p>Browse public institution profiles and explore placement coordination workflows.</p><div className="home-audience-card__actions"><Link className="button button--secondary button--small" to="/institutions">Browse institutions</Link><AuthLink className="home-text-link" to={institutionHref}>{institutionAction} <span aria-hidden="true">↗</span></AuthLink></div></article>
      </div>
    </section>

    <section className="live-section home-redesign__placements" id="live-placements" aria-labelledby="live-title">
      <div className="section-heading"><div><p className="eyebrow">Approved public opportunities</p><h2 id="live-title">Placements worth showing up for.</h2><p className="muted small">Only approved public listings are displayed. Search and filters work on the published records shown here.</p></div><Link className="button button--secondary button--small" to="/internships">View all placements</Link></div>
      <div className="live-controls">
        <label>Region<select value={regionFilter} onChange={(event) => setRegionFilter(event.target.value)}><option value="">All regions</option>{regions.map((item) => <option key={item} value={item}>{item}</option>)}</select></label>
        <label>Discipline<select value={disciplineFilter} onChange={(event) => setDisciplineFilter(event.target.value)}><option value="">All disciplines</option>{disciplines.map((item) => <option key={item} value={item}>{item}</option>)}</select></label>
        <div className="live-tabs" role="tablist" aria-label="Sort placements"><button type="button" className={view === 'latest' ? 'is-active' : ''} onClick={() => setView('latest')} role="tab" aria-selected={view === 'latest'}>Latest added</button><button type="button" className={view === 'closing' ? 'is-active' : ''} onClick={() => setView('closing')} role="tab" aria-selected={view === 'closing'}>Closing soon</button></div>
        {(query || regionFilter || disciplineFilter) && <button className="button button--quiet button--small" type="button" onClick={clearFilters}>Clear filters</button>}
      </div>
      {loading && <p className="form-hint" role="status">Loading published placements…</p>}
      <div className="live-list">{visiblePlacements.length ? visiblePlacements.map((item, index) => <Link className="live-row" key={item.id} to={`/internships/${item.id}`}>
        <span className="live-index">0{index + 1}</span><div><h3>{item.title || item.role}</h3><p><VerifiedBadge kind="organization" verified={item.organizationVerified === true} />{item.host} · {item.town}{item.discipline ? ` · ${item.discipline}` : ''}</p></div>
        <span className="live-region">{item.region}</span><span className="live-slots">{item.slots} {item.slots === 1 ? 'place' : 'places'}<small>available</small></span><span className="live-deadline">Closes {formatDate(item.applicationDeadline)} <b>↗</b></span>
      </Link>) : !loading && <Card><p className="muted small">{isPrototype ? 'No example placements are available right now.' : 'No published placements match these filters yet.'}</p><Link className="button button--quiet button--small" to="/internships">Browse all placements</Link></Card>}</div>
    </section>

    <section className="home-redesign__tools section" aria-labelledby="home-tools-title">
      <div className="section-heading"><div><p className="eyebrow">Tools & guidance</p><h2 id="home-tools-title">Small steps, useful support.</h2></div></div>
      <div className="home-redesign__tools-grid">
        <article className="home-tool-card"><span aria-hidden="true">01</span><h3>CV Builder</h3><p>Prepare a clear CV for your next opportunity and manage drafts in your account.</p><AuthLink className="home-text-link" to={activeStudent ? '/cv' : !user ? '/signup?role=student&modal=1' : '/resources#career-support'}>{activeStudent ? 'Open CV Builder' : !user ? 'Create an account to start' : 'Explore career resources'} <span aria-hidden="true">↗</span></AuthLink></article>
        <article className="home-tool-card"><span aria-hidden="true">02</span><h3>Career Support Desk</h3><p>Explore practical career resources, application guidance, and programme FAQs.</p><Link className="home-text-link" to="/resources#career-support">Explore career support <span aria-hidden="true">↗</span></Link></article>
        <article className="home-tool-card"><span aria-hidden="true">03</span><h3>Academic Support Desk</h3><p>Review coursework, research proposal, dissertation, and internship report support options.</p><Link className="home-text-link" to="/resources#academic-support">Explore academic support <span aria-hidden="true">↗</span></Link></article>
      </div>
    </section>

    <section className="home-redesign__directories section" aria-labelledby="home-directories-title">
      <div className="section-heading"><div><p className="eyebrow">Public directories</p><h2 id="home-directories-title">Meet the organisations behind placements.</h2><p className="muted small">Search public profiles and see verification status. If a directory is empty, no approved listings are currently available.</p></div></div>
      <div className="home-redesign__directory-grid">
        <article className="home-directory-card home-directory-card--host"><div><span className="directory-badge directory-badge--host" aria-hidden="true">H</span><p className="eyebrow">For Organisations</p></div><h3>Host organisation profiles</h3><p>Browse public host profiles and see verification status.</p><Link className="button button--secondary button--small" to="/organizations">Search organisation directory <span aria-hidden="true">↗</span></Link></article>
        <article className="home-directory-card home-directory-card--institution"><div><span className="directory-badge directory-badge--institution" aria-hidden="true">I</span><p className="eyebrow">For Institutions</p></div><h3>Educational institutions</h3><p>Find public institution profiles and their approved placement information.</p><Link className="button button--secondary button--small" to="/institutions">Search institution directory <span aria-hidden="true">↗</span></Link></article>
      </div>
    </section>

    {showNewsletter && <section className="home-redesign__newsletter section" aria-labelledby="newsletter-title"><Card className="newsletter-card"><p className="eyebrow">Weekly placement email</p><h2 id="newsletter-title">Keep the next opportunity close.</h2><p className="muted small">Receive optional updates about published placements. We will email a confirmation link first; delivery starts only after you confirm.</p><form className="newsletter-form" onSubmit={(event) => void subscribe(event)}><input type="text" maxLength={160} value={subscriberName} onChange={(event) => setSubscriberName(event.target.value)} placeholder="Your name (optional)" aria-label="Name (optional)" /><input type="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" aria-label="Email address" /><Button type="submit" variant="primary" disabled={submitting}>{submitting ? 'Saving…' : 'Subscribe'}</Button></form>{subscriptionMessage && <p className="form-hint" role="status">{subscriptionMessage}</p>}</Card></section>}
  </div>;
}
