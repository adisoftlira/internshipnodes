import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Card, PageHeading, useToast } from '../components/ui';
import { SitePageBody } from '../components/SitePageBody';
import { useSitePage } from '../lib/siteContent';
import { callApi } from '../lib/api';
import { supabaseConfigured } from '../lib/supabase';

export function AboutPage() {
  const { page } = useSitePage('about');
  return <div className="policy-page"><PageHeading eyebrow={page.eyebrow} title={page.title} description={page.description} /><Card className="stack"><SitePageBody content={page.body ?? ''} /></Card></div>;
}

type ContactForm = { name: string; email: string; topic: string; message: string };
const emptyContact: ContactForm = { name: '', email: '', topic: '', message: '' };

export function ContactPage() {
  const { page } = useSitePage('contact');
  const toast = useToast();
  const [form, setForm] = useState<ContactForm>(emptyContact);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabaseConfigured) { setError('The enquiry service is temporarily unavailable. Please try again later.'); return; }
    setSubmitting(true); setError('');
    try { await callApi('submitEnquiry', { kind: 'contact', ...form }); setForm(emptyContact); toast('Your enquiry was sent to the platform team.'); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Your enquiry could not be submitted. Please try again.'); }
    finally { setSubmitting(false); }
  }
  return <div className="policy-page"><PageHeading eyebrow={page.eyebrow} title={page.title} description={page.description} /><div className="grid grid--two"><Card className="stack"><SitePageBody content={page.body ?? ''} /><p className="form-hint"><Link to="/help">Visit the FAQ / Help Centre</Link> for common questions.</p></Card><Card className="stack"><h2>Send an enquiry</h2><p className="muted small">Only authorised programme administrators can see submitted messages. Do not include passwords, payment details, or unnecessary sensitive information.</p>{error && <p className="form-alert" role="alert">{error}</p>}<form className="form-stack" onSubmit={submit}><label>Your name<input required maxLength={120} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} autoComplete="name" /></label><label>Email address<input required type="email" maxLength={254} value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} autoComplete="email" /></label><label>Topic<select required value={form.topic} onChange={(event) => setForm({ ...form, topic: event.target.value })}><option value="" disabled>Select a topic</option><option value="student-support">Student support</option><option value="host-organisation">Host organisation</option><option value="institution">Institution</option><option value="technical-question">Technical question</option><option value="academic-support">Academic support</option></select></label><label>Your message<textarea required minLength={10} maxLength={5000} rows={7} value={form.message} onChange={(event) => setForm({ ...form, message: event.target.value })} /></label><button className="button button--primary" type="submit" disabled={submitting || !supabaseConfigured} aria-busy={submitting}>{submitting ? 'Sending…' : 'Send enquiry'}</button></form></Card></div></div>;
}
