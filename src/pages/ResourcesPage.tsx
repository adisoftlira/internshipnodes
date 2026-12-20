import { useState, type FormEvent } from 'react';
import { Button, Card, EmptyState, PageHeading, Tag, useToast } from '../components/ui';
import { faqs as exampleFaqs, partnerInstitutions, resourceTemplates } from '../data/content';
import { supabaseConfigured } from '../lib/supabase';
import { callApi } from '../lib/api';
import { usePublishedRecords } from '../lib/usePublishedRecords';
import { SitePageBody } from '../components/SitePageBody';
import { useSitePage } from '../lib/siteContent';
import { usePublishedInstitutions, usePublishedSiteSettings } from '../lib/usePublishedSiteSettings';
import { usePublicImageAssignments, WebsiteImage } from '../components/WebsiteImage';
import { VerifiedBadge } from '../components/VerifiedBadge';

type ContactForm = { name: string; email: string; topic: string; message: string };
type PartnershipForm = { institution: string; town: string; contactName: string; email: string; interest: string };
type Faq = { id: string; question: string; answer: string };
type Template = { id: string; title: string; body: string; category?: string };
const emptyContact: ContactForm = { name: '', email: '', topic: '', message: '' };
const emptyPartnership: PartnershipForm = { institution: '', town: '', contactName: '', email: '', interest: '' };
const prototypeFaqs: Faq[] = exampleFaqs.map((item, index) => ({ ...item, id: `sample-faq-${index}` }));
const prototypeTemplates: Template[] = resourceTemplates.map((item, index) => ({ ...item, id: `sample-template-${index}` }));

export function ResourcesPage() {
  const toast = useToast();
  const contactPage = useSitePage('contact').page;
  const { records: publishedFaqs, loading: faqsLoading, error: faqsError, isPrototype: faqPrototype, reload: reloadFaqs } = usePublishedRecords<Faq>('faqs', prototypeFaqs);
  const { records: publishedTemplates, loading: templatesLoading, error: templatesError, isPrototype: templatePrototype, reload: reloadTemplates } = usePublishedRecords<Template>('templates', prototypeTemplates);
  const { settings } = usePublishedSiteSettings();
  const { records: institutions, loading: institutionsLoading, isPrototype: institutionsPrototype } = usePublishedInstitutions();
  const imageAssignments = usePublicImageAssignments([...publishedTemplates.map((template) => `template:${template.id}`), ...institutions.map((institution) => `institution:${institution.id}`)]);
  const [contact, setContact] = useState<ContactForm>(emptyContact);
  const [partnership, setPartnership] = useState<PartnershipForm>(emptyPartnership);
  const [submitting, setSubmitting] = useState(false);
  const [submissionError, setSubmissionError] = useState('');
  const submitReady = supabaseConfigured;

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
    {(faqPrototype || templatePrototype) && <Card className="notice-card"><p className="muted small">The FAQs and templates shown here are examples.</p></Card>}
    <section aria-labelledby="faq-heading"><div className="section-heading"><div><p className="eyebrow">{settings.resources.faqEyebrow}</p><h2 id="faq-heading">{settings.resources.faqTitle}</h2></div></div>
      {faqsLoading && <p role="status" className="form-hint">Loading published FAQs…</p>}{faqsError && <p className="form-alert" role="alert">FAQs could not be loaded: {faqsError} <Button variant="quiet" size="small" onClick={reloadFaqs}>Try again</Button></p>}
      <Card>{publishedFaqs.length ? publishedFaqs.map((faq) => <details className="detail-block" key={faq.id}><summary>{faq.question}</summary><p>{faq.answer}</p></details>) : !faqsLoading && !faqsError ? <EmptyState title="No FAQs published yet">Check back later for answers from the programme team.</EmptyState> : null}</Card>
    </section>
    <section className="section" aria-labelledby="templates-heading"><div className="section-heading"><div><p className="eyebrow">{settings.resources.templatesEyebrow}</p><h2 id="templates-heading">{settings.resources.templatesTitle}</h2><p className="muted small">{settings.resources.templatesDescription}</p></div></div>
      {templatesLoading && <p role="status" className="form-hint">Loading published templates…</p>}{templatesError && <p className="form-alert" role="alert">Templates could not be loaded: {templatesError} <Button variant="quiet" size="small" onClick={reloadTemplates}>Try again</Button></p>}
      {publishedTemplates.length ? <div className="grid grid--three">{publishedTemplates.map((template) => <Card key={template.id}><WebsiteImage assignment={imageAssignments[`template:${template.id}`]} className="public-content-image" fallbackLabel={`Learning resource: ${template.title}`} /><details className="detail-block"><summary>{template.title}</summary><pre>{template.body}</pre></details></Card>)}</div> : !templatesLoading && !templatesError ? <Card><EmptyState title="No templates published yet">Check back later for student resources.</EmptyState></Card> : null}
    </section>
    <section className="section" aria-labelledby="partners-heading"><div className="section-heading"><div><p className="eyebrow">{settings.resources.directoryEyebrow}</p><h2 id="partners-heading">{settings.resources.directoryTitle}</h2><p className="muted small">{settings.resources.directoryDescription}</p></div><Tag tone={institutionsPrototype ? 'warning' : 'success'}>{institutionsPrototype ? 'Examples' : settings.resources.directoryBadge}</Tag></div>
      {institutionsLoading && <p className="form-hint">Loading verified institutions…</p>}{institutionsPrototype ? <div className="grid grid--three">{partnerInstitutions.map((institution) => <Card key={institution.name} className="stack stack--tight"><h3><VerifiedBadge kind="institution" verified={false} />{institution.name}</h3><p className="muted small">{institution.town}</p><Tag>{institution.region}</Tag></Card>)}</div> : <div className="grid grid--three">{institutions.map((institution) => <Card key={institution.id} className="stack stack--tight"><WebsiteImage assignment={imageAssignments[`institution:${institution.id}`]} className="public-content-image" fallbackLabel={`Verified institution: ${institution.name}`} /><h3><VerifiedBadge kind="institution" verified={institution.verified === true} />{institution.name}</h3><p className="muted small">{institution.town}</p><Tag>{institution.region}</Tag>{institution.website && <a href={institution.website} target="_blank" rel="noreferrer">Visit website</a>}</Card>)}</div>}
    </section>
    <section className="section" id="connect-heading" aria-labelledby="connect-title"><div className="section-heading"><div><p className="eyebrow">{contactPage.eyebrow}</p><h2 id="connect-title">{contactPage.title}</h2><p className="muted small">{contactPage.description} Only authorized programme administrators can see your submitted message.</p></div></div>
      {contactPage.body && <Card><SitePageBody content={contactPage.body} /></Card>}
      {!submitReady && <p className="form-alert" role="status">This feature is temporarily unavailable. Please try again later.</p>}
      {submissionError && <p className="form-alert section" role="alert">{submissionError}</p>}
      <div className="grid grid--two">
        <Card className="stack"><div><h3>Partnership interest</h3><p className="muted small muted small mt-6">For a university, college, or organisation exploring a partnership.</p></div>
          <form className="form-stack" onSubmit={submitPartnership}>
            <label>Institution or organisation name<input required maxLength={180} value={partnership.institution} onChange={(event) => setPartnership({ ...partnership, institution: event.target.value })} autoComplete="organization" /></label>
            <div className="form-row"><label>Town or district<input required maxLength={100} value={partnership.town} onChange={(event) => setPartnership({ ...partnership, town: event.target.value })} /></label><label>Contact person<input required maxLength={120} value={partnership.contactName} onChange={(event) => setPartnership({ ...partnership, contactName: event.target.value })} autoComplete="name" /></label></div>
            <label>Email address<input type="email" required maxLength={254} value={partnership.email} onChange={(event) => setPartnership({ ...partnership, email: event.target.value })} autoComplete="email" /></label>
            <label>What would you like to explore?<textarea required maxLength={5000} rows={4} value={partnership.interest} onChange={(event) => setPartnership({ ...partnership, interest: event.target.value })} /></label>
            <Button type="submit" variant="primary" disabled={!submitReady || submitting} aria-busy={submitting}>{submitting ? 'Sending…' : 'Send partnership enquiry'}</Button>
          </form>
        </Card>
        <Card className="stack"><div><h3>General enquiry</h3><p className="muted small muted small mt-6">Send a question to the programme team.</p></div>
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
