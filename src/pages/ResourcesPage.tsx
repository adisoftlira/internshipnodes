import { useState, type FormEvent } from 'react';
import { httpsCallable } from 'firebase/functions';
import { Button, Card, EmptyState, PageHeading, Tag, useToast } from '../components/ui';
import { faqs as exampleFaqs, partnerInstitutions, resourceTemplates } from '../data/content';
import { appCheckConfigured, firebaseConfigured, functions } from '../lib/firebase';
import { usePublishedRecords } from '../lib/usePublishedRecords';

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
  const { records: publishedFaqs, loading: faqsLoading, error: faqsError, isPrototype: faqPrototype } = usePublishedRecords<Faq>('faqs', prototypeFaqs);
  const { records: publishedTemplates, loading: templatesLoading, error: templatesError, isPrototype: templatePrototype } = usePublishedRecords<Template>('templates', prototypeTemplates);
  const [contact, setContact] = useState<ContactForm>(emptyContact);
  const [partnership, setPartnership] = useState<PartnershipForm>(emptyPartnership);
  const [submitting, setSubmitting] = useState(false);
  const [submissionError, setSubmissionError] = useState('');
  const submitReady = firebaseConfigured && appCheckConfigured && Boolean(functions);

  async function send(kind: 'contact' | 'partnership', payload: Record<string, string>) {
    if (!functions || !submitReady) {
      setSubmissionError('Enquiry submission is not enabled yet. The Firebase app and reCAPTCHA App Check site key must be configured first.');
      return false;
    }
    setSubmitting(true);
    setSubmissionError('');
    try {
      const submit = httpsCallable(functions, 'submitEnquiry');
      await submit({ kind, ...payload });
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
    <PageHeading eyebrow="Student and partner resources" title="Useful answers, templates, and connections" description="Explore practical internship resources and published programme information. Contact and partnership enquiries are routed securely to the programme team." />
    {(faqPrototype || templatePrototype) && <Card className="notice-card"><p className="muted small">Illustrative prototype FAQs and templates are shown only because Firebase is not configured.</p></Card>}
    <section aria-labelledby="faq-heading"><div className="section-heading"><div><p className="eyebrow">Common questions</p><h2 id="faq-heading">Frequently asked questions</h2></div></div>
      {faqsLoading && <p role="status" className="form-hint">Loading published FAQs…</p>}{faqsError && <p className="form-alert" role="alert">FAQs could not be loaded: {faqsError}</p>}
      <Card>{publishedFaqs.length ? publishedFaqs.map((faq) => <details className="detail-block" key={faq.id}><summary>{faq.question}</summary><p>{faq.answer}</p></details>) : !faqsLoading && !faqsError ? <EmptyState title="No FAQs published yet">Check back later for answers from the programme team.</EmptyState> : null}</Card>
    </section>
    <section className="section" aria-labelledby="templates-heading"><div className="section-heading"><div><p className="eyebrow">Ready-to-use starting points</p><h2 id="templates-heading">Resource templates</h2><p className="muted small">Expand a published template to read and adapt it for your situation.</p></div></div>
      {templatesLoading && <p role="status" className="form-hint">Loading published templates…</p>}{templatesError && <p className="form-alert" role="alert">Templates could not be loaded: {templatesError}</p>}
      {publishedTemplates.length ? <div className="grid grid--three">{publishedTemplates.map((template) => <Card key={template.id}><details className="detail-block"><summary>{template.title}</summary><pre>{template.body}</pre></details></Card>)}</div> : !templatesLoading && !templatesError ? <Card><EmptyState title="No templates published yet">Check back later for student resources.</EmptyState></Card> : null}
    </section>
    <section className="section" aria-labelledby="partners-heading"><div className="section-heading"><div><p className="eyebrow">Illustrative directory</p><h2 id="partners-heading">Partner institutions</h2><p className="muted small">Example institutions from across Uganda; this list is illustrative, not a verified directory.</p></div><Tag tone="warning">Sample list</Tag></div>
      <div className="grid grid--three">{partnerInstitutions.map((institution) => <Card key={institution.name} className="stack stack--tight"><h3>{institution.name}</h3><p className="muted small">{institution.town}</p><Tag>{institution.region}</Tag></Card>)}</div>
    </section>
    <section className="section" aria-labelledby="connect-heading"><div className="section-heading"><div><p className="eyebrow">Contact the platform team</p><h2 id="connect-heading">Connect with the programme</h2><p className="muted small">Submitted enquiries are stored with restricted access for authorized administrators.</p></div></div>
      {!submitReady && <p className="form-alert" role="status">Enquiry submission remains disabled until Firebase and the reCAPTCHA App Check site key are configured.</p>}
      {submissionError && <p className="form-alert section" role="alert">{submissionError}</p>}
      <div className="grid grid--two">
        <Card className="stack"><div><h3>Partnership interest</h3><p className="muted small" style={{ marginTop: 6 }}>For a university, college, or organisation exploring a partnership.</p></div>
          <form className="form-stack" onSubmit={submitPartnership}>
            <label>Institution or organisation name<input required maxLength={180} value={partnership.institution} onChange={(event) => setPartnership({ ...partnership, institution: event.target.value })} autoComplete="organization" /></label>
            <div className="form-row"><label>Town or district<input required maxLength={100} value={partnership.town} onChange={(event) => setPartnership({ ...partnership, town: event.target.value })} /></label><label>Contact person<input required maxLength={120} value={partnership.contactName} onChange={(event) => setPartnership({ ...partnership, contactName: event.target.value })} autoComplete="name" /></label></div>
            <label>Email address<input type="email" required maxLength={254} value={partnership.email} onChange={(event) => setPartnership({ ...partnership, email: event.target.value })} autoComplete="email" /></label>
            <label>What would you like to explore?<textarea required maxLength={5000} rows={4} value={partnership.interest} onChange={(event) => setPartnership({ ...partnership, interest: event.target.value })} /></label>
            <Button type="submit" variant="primary" disabled={!submitReady || submitting} aria-busy={submitting}>{submitting ? 'Sending…' : 'Send partnership enquiry'}</Button>
          </form>
        </Card>
        <Card className="stack"><div><h3>General enquiry</h3><p className="muted small" style={{ marginTop: 6 }}>Send a question to the programme team.</p></div>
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
