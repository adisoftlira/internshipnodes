import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { Button, Card, EmptyState, PageHeading, useToast } from '../components/ui';
import { AuthLink } from '../components/AuthLink';
import { faqs as exampleFaqs, resourceTemplates } from '../data/content';
import { supabaseConfigured } from '../lib/supabase';
import { callApi } from '../lib/api';
import { usePublishedRecords } from '../lib/usePublishedRecords';
import { SitePageBody } from '../components/SitePageBody';
import { useSitePage } from '../lib/siteContent';
import { usePublishedSiteSettings } from '../lib/usePublishedSiteSettings';
import { useAuth } from '../lib/AuthContext';
import { usePublicImageMedia, WebsiteImage } from '../components/WebsiteImage';

type ContactForm = { name: string; email: string; topic: string; message: string };
type PartnershipForm = { institution: string; town: string; contactName: string; email: string; interest: string };
type Faq = { id: string; question: string; answer: string };
type Template = { id: string; title: string; body: string; category?: string };
const emptyContact: ContactForm = { name: '', email: '', topic: '', message: '' };
const emptyPartnership: PartnershipForm = { institution: '', town: '', contactName: '', email: '', interest: '' };
const prototypeFaqs: Faq[] = exampleFaqs.map((item, index) => ({ ...item, id: `sample-faq-${index}` }));
const prototypeTemplates: Template[] = resourceTemplates.map((item, index) => ({ ...item, id: `sample-template-${index}` }));
const supportServiceLabels: Record<string, string> = {
  career: 'Career Support Desk',
  coursework: 'Coursework Support',
  'research-proposal': 'Research Proposal Support',
  dissertation: 'Dissertation Support',
  'internship-report': 'Internship Report Support',
};

export function ResourcesPage() {
  const toast = useToast();
  const { user, profile } = useAuth();
  const activeStudent = profile?.role === 'student' && profile.status === 'active';
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const requestedService = searchParams.get('service');
  const contactPage = useSitePage('contact').page;
  const { records: publishedFaqs, loading: faqsLoading, error: faqsError, isPrototype: faqPrototype, reload: reloadFaqs } = usePublishedRecords<Faq>('faqs', prototypeFaqs);
  const { records: publishedTemplates, loading: templatesLoading, error: templatesError, isPrototype: templatePrototype, reload: reloadTemplates } = usePublishedRecords<Template>('templates', prototypeTemplates);
  const templateImageKeys = useMemo(() => publishedTemplates.map((template) => `template:${template.id}`), [publishedTemplates]);
  const imageMedia = usePublicImageMedia(templateImageKeys);
  const { settings } = usePublishedSiteSettings();
  const [contact, setContact] = useState<ContactForm>(emptyContact);
  const [partnership, setPartnership] = useState<PartnershipForm>(emptyPartnership);
  const [submitting, setSubmitting] = useState(false);
  const [submissionError, setSubmissionError] = useState('');
  const submitReady = supabaseConfigured;

  useEffect(() => {
    const service = requestedService ? supportServiceLabels[requestedService] : undefined;
    if (!service) return;
    setContact((current) => ({
      ...current,
      topic: current.topic || 'student-support',
      message: current.message.trim() ? current.message : `I’m enquiring about ${service}. Please share the current scope and availability.`,
    }));
  }, [requestedService]);

  useEffect(() => {
    const anchor = location.hash.slice(1);
    if (anchor) document.getElementById(anchor)?.scrollIntoView({ block: 'start' });
  }, [location.hash, location.pathname, location.search]);

  async function send(kind: 'contact' | 'partnership', payload: Record<string, string>) {
    if (!submitReady) {
      setSubmissionError('We can’t send your request right now. Please try again later.');
      return false;
    }
    setSubmitting(true);
    setSubmissionError('');
    try {
      await callApi('submitEnquiry', { kind, ...payload });
      toast('Your enquiry was sent to the platform team.');
      return true;
    } catch (cause) {
      setSubmissionError(cause instanceof Error ? cause.message : 'Your enquiry could not be submitted. Please try again.');
      return false;
    } finally {
      setSubmitting(false);
    }
  }

  const submitContact = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (await send('contact', contact)) setContact({ ...emptyContact });
  };
  const submitPartnership = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (await send('partnership', partnership)) setPartnership({ ...emptyPartnership });
  };

  return <>
    <PageHeading eyebrow={settings.resources.eyebrow} title={settings.resources.title} description={settings.resources.description} />

    <section className="support-desk-section" id="career-support" aria-labelledby="career-support-title">
      <div className="section-heading"><div><p className="eyebrow">Career Support Desk</p><h2 id="career-support-title">Prepare for your next step.</h2><p className="muted small">Explore self-service career resources and ask the programme team about current support options.</p></div></div>
      <div className="support-desk-grid support-desk-grid--career">
        <article className="support-offering"><span className="support-offering__number">01</span><h3>CV & application preparation</h3><p>Use the CV Builder, placement listings, and published templates to prepare your next application.</p>{activeStudent ? <Link className="home-text-link" to="/cv">Open CV Builder <span aria-hidden="true">↗</span></Link> : !user ? <AuthLink className="home-text-link" to="/signup?role=student&modal=1">Create a student account <span aria-hidden="true">↗</span></AuthLink> : <Link className="home-text-link" to="/internships">Browse placements <span aria-hidden="true">↗</span></Link>}</article>
        <article className="support-offering"><span className="support-offering__number">02</span><h3>Placement readiness</h3><p>Find opportunities and review practical guidance for making the most of a placement.</p><Link className="home-text-link" to="/internships">Find placements <span aria-hidden="true">↗</span></Link></article>
        <article className="support-offering"><span className="support-offering__number">03</span><h3>Career resources & enquiries</h3><p>Ask about available career guidance. The programme team will confirm the current scope and availability.</p><Link className="home-text-link" to="/resources?service=career#connect-heading">Ask about career support <span aria-hidden="true">↗</span></Link></article>
      </div>
      <p className="form-hint support-desk-note">Enquiries are not bookings and do not guarantee coaching or a particular response time.</p>
    </section>

    <section className="support-desk-section section" id="academic-support" aria-labelledby="academic-support-title">
      <div className="section-heading"><div><p className="eyebrow">Academic Support Desk</p><h2 id="academic-support-title">Guidance that keeps the work yours.</h2><p className="muted small">Ask about the current scope and availability of these academic guidance options.</p></div></div>
      <div className="support-desk-grid support-desk-grid--academic">
        <article className="support-offering" id="coursework-support"><span className="support-offering__number">01</span><h3>Coursework Support</h3><p>Discuss assignment expectations, research organisation, and ways to improve academic clarity. Students remain responsible for their research and submissions.</p><Link className="home-text-link" to="/resources?service=coursework#connect-heading">Ask about Coursework Support <span aria-hidden="true">↗</span></Link></article>
        <article className="support-offering" id="research-proposal-support"><span className="support-offering__number">02</span><h3>Research Proposal Support</h3><p>Explore proposal structure, research-question framing, and planning without having assessed work written for you.</p><Link className="home-text-link" to="/resources?service=research-proposal#connect-heading">Ask about Research Proposal Support <span aria-hidden="true">↗</span></Link></article>
        <article className="support-offering" id="dissertation-support"><span className="support-offering__number">03</span><h3>Dissertation Support</h3><p>Ask about research planning, structure, argument clarity, and presentation. No dissertation writing or guaranteed academic outcome is offered.</p><Link className="home-text-link" to="/resources?service=dissertation#connect-heading">Ask about Dissertation Support <span aria-hidden="true">↗</span></Link></article>
        <article className="support-offering" id="internship-report-support"><span className="support-offering__number">04</span><h3>Internship Report Support</h3><p>Explore reflection frameworks and report organisation. The report planner stores drafts locally in your browser; an enquiry does not include or send those drafts.</p><Link className="home-text-link" to="/resources?service=internship-report#connect-heading">Ask about Internship Report Support <span aria-hidden="true">↗</span></Link></article>
      </div>
      <p className="form-hint support-desk-note">All options depend on confirmation of current scope and availability. An enquiry is not a booking and does not guarantee an adviser or coach. We do not complete assignments, proposals, dissertations, or internship reports on a student’s behalf.</p>
    </section>

    <section className="section support-directory-links" aria-labelledby="resource-directory-title"><div className="section-heading"><div><p className="eyebrow">Public directories</p><h2 id="resource-directory-title">Find verified partners.</h2><p className="muted small">Search public profiles for approved host organisations and educational institutions.</p></div></div><div className="support-directory-links__actions"><Link className="button button--secondary" to="/organizations">Organisation directory</Link><Link className="button button--secondary" to="/institutions">Institution directory</Link></div></section>

    {(faqPrototype || templatePrototype) && <Card className="notice-card"><p className="muted small">The FAQs and templates shown here are examples.</p></Card>}
    <section aria-labelledby="faq-heading"><div className="section-heading"><div><p className="eyebrow">{settings.resources.faqEyebrow}</p><h2 id="faq-heading">{settings.resources.faqTitle}</h2></div></div>
      {faqsLoading && <p role="status" className="form-hint">Loading published FAQs…</p>}{faqsError && <p className="form-alert" role="alert">FAQs could not be loaded: {faqsError} <Button variant="quiet" size="small" onClick={reloadFaqs}>Try again</Button></p>}
      <Card>{publishedFaqs.length ? publishedFaqs.map((faq) => <details className="detail-block" key={faq.id}><summary>{faq.question}</summary><p>{faq.answer}</p></details>) : !faqsLoading && !faqsError ? <EmptyState title="No FAQs published yet">Check back later for answers from the programme team.</EmptyState> : null}</Card>
    </section>
    <section className="section" aria-labelledby="templates-heading"><div className="section-heading"><div><p className="eyebrow">{settings.resources.templatesEyebrow}</p><h2 id="templates-heading">{settings.resources.templatesTitle}</h2><p className="muted small">{settings.resources.templatesDescription}</p></div></div>
      {templatesLoading && <p role="status" className="form-hint">Loading published templates…</p>}{templatesError && <p className="form-alert" role="alert">Templates could not be loaded: {templatesError} <Button variant="quiet" size="small" onClick={reloadTemplates}>Try again</Button></p>}
      {publishedTemplates.length ? <div className="grid grid--three">{publishedTemplates.map((template) => <Card key={template.id}><WebsiteImage assignment={imageMedia.images[`template:${template.id}`]} className="public-content-image" fallbackLabel={`Learning resource: ${template.title}`} /><details className="detail-block"><summary>{template.title}</summary><pre>{template.body}</pre></details></Card>)}</div> : !templatesLoading && !templatesError ? <Card><EmptyState title="No templates published yet">Check back later for student resources.</EmptyState></Card> : null}
    </section>

    <section className="section" id="connect-heading" aria-labelledby="connect-title"><div className="section-heading"><div><p className="eyebrow">{contactPage.eyebrow}</p><h2 id="connect-title">{contactPage.title}</h2><p className="muted small">{contactPage.description} Only authorized programme administrators can see your submitted message.</p></div></div>
      {contactPage.body && <Card><SitePageBody content={contactPage.body} /></Card>}
      {!submitReady && <p className="form-alert" role="status">This feature is temporarily unavailable. Please try again later.</p>}
      {submissionError && <p className="form-alert section" role="alert">{submissionError}</p>}
      {requestedService && supportServiceLabels[requestedService] && <p className="form-hint">Your message is prefilled with the selected service. Please review and edit it before sending.</p>}
      <div className="grid grid--two">
        <Card className="stack"><div><h3>Partnership interest</h3><p className="muted small mt-6">For an institution or organisation exploring a partnership.</p></div>
          <form className="form-stack" onSubmit={submitPartnership}>
            <label>Institution or organisation name<input required maxLength={180} value={partnership.institution} onChange={(event) => setPartnership({ ...partnership, institution: event.target.value })} autoComplete="organization" /></label>
            <div className="form-row"><label>Town or district<input required maxLength={100} value={partnership.town} onChange={(event) => setPartnership({ ...partnership, town: event.target.value })} /></label><label>Contact person<input required maxLength={120} value={partnership.contactName} onChange={(event) => setPartnership({ ...partnership, contactName: event.target.value })} autoComplete="name" /></label></div>
            <label>Email address<input type="email" required maxLength={254} value={partnership.email} onChange={(event) => setPartnership({ ...partnership, email: event.target.value })} autoComplete="email" /></label>
            <label>What would you like to explore?<textarea required maxLength={5000} rows={4} value={partnership.interest} onChange={(event) => setPartnership({ ...partnership, interest: event.target.value })} /></label>
            <Button type="submit" variant="primary" disabled={!submitReady || submitting} aria-busy={submitting}>{submitting ? 'Sending…' : 'Send partnership enquiry'}</Button>
          </form>
        </Card>
        <Card className="stack"><div><h3>General enquiry</h3><p className="muted small mt-6">Send a question to the programme team. Enquiries do not create a booking for support services.</p></div>
          <form className="form-stack" onSubmit={submitContact}>
            <label>Your name<input required maxLength={120} value={contact.name} onChange={(event) => setContact({ ...contact, name: event.target.value })} autoComplete="name" /></label>
            <label>Email address<input type="email" required maxLength={254} value={contact.email} onChange={(event) => setContact({ ...contact, email: event.target.value })} autoComplete="email" /></label>
            <label>Topic<select required value={contact.topic} onChange={(event) => setContact({ ...contact, topic: event.target.value })}><option value="" disabled>Select a topic</option><option value="student-support">Student support</option><option value="host-organisation">Host organisation</option><option value="technical-question">General question</option></select></label>
            <label>Your message<textarea required maxLength={5000} rows={5} value={contact.message} onChange={(event) => setContact({ ...contact, message: event.target.value })} /></label>
            <Button type="submit" variant="primary" disabled={!submitReady || submitting} aria-busy={submitting}>{submitting ? 'Sending…' : 'Send enquiry'}</Button>
          </form>
        </Card>
      </div>
      <p className="form-hint section">Enquiry data is retained for follow-up. Do not include passwords, financial details, or unnecessary sensitive information.</p>
    </section>
  </>;
}
