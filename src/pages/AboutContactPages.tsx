import { useState, type FormEvent } from 'react';
import { ArrowRight, MessagesSquare } from 'lucide-react';
import { Link } from '@/components/shared/nav';
import { Panel } from '@/components/shared/panels';
import { InlineError } from '@/components/shared/states';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '../components/ui';
import { SitePageBody } from '../components/SitePageBody';
import { CmsSections } from '../components/CmsSections';
import { useSitePage } from '../lib/siteContent';
import { callApi } from '../lib/api';
import { supabaseConfigured } from '../lib/supabase';
import heroStudents480 from '../assets/home/hero-students-480.webp';
import heroStudents960 from '../assets/home/hero-students-960.webp';
import heroStudents1440 from '../assets/home/hero-students-1440.webp';

const heroSrcSet = `${heroStudents480} 480w, ${heroStudents960} 960w, ${heroStudents1440} 1440w`;
const publishedBodyStyles = '[&_.stack]:gap-8 [&_h2]:text-2xl [&_h2]:font-semibold [&_p]:text-base [&_p]:leading-relaxed [&_p.muted]:text-muted-foreground [&_.mt-8]:mt-3';

function PageIntro({ eyebrow, title, description }: { eyebrow: string; title: string; description: string }) {
  return (
    <section className="border-b bg-card" aria-labelledby="public-page-title">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-12 md:px-6 md:py-16 lg:grid-cols-[minmax(0,1fr)_24rem] lg:items-center">
        <header className="flex flex-col gap-4">
          <p className="text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground">{eyebrow}</p>
          <h1 id="public-page-title" className="text-4xl font-semibold leading-[1.05] md:text-5xl xl:text-6xl">{title}</h1>
          <p className="max-w-xl text-lg leading-relaxed text-muted-foreground text-pretty">{description}</p>
        </header>
        <figure className="relative aspect-[4/3] overflow-hidden rounded-2xl bg-muted">
          <img
            src={heroStudents480}
            srcSet={heroSrcSet}
            sizes="(min-width: 1024px) 24rem, 100vw"
            alt="Students collaborating around a laptop"
            className="size-full object-cover"
            loading="eager"
            fetchPriority="high"
          />
        </figure>
      </div>
    </section>
  );
}

function PageContentStatus({ loading, error }: { loading: boolean; error: string }) {
  if (loading) return <p className="rounded-xl border border-dashed bg-card p-5 text-sm text-muted-foreground" role="status" aria-live="polite">Loading published page content…</p>;
  if (error) return <InlineError title="Published page content could not be loaded" description={error} />;
  return null;
}

export function AboutPage() {
  const { page, loading, error } = useSitePage('about');
  return (
    <div className="flex flex-col">
      <PageIntro eyebrow={page.eyebrow} title={page.title} description={page.description} />
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-12 md:px-6 md:py-16">
        <PageContentStatus loading={loading} error={error} />
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <Panel title="About the platform" className="min-w-0">
            <div className={publishedBodyStyles}>
              <SitePageBody content={page.body ?? ''} />
            </div>
          </Panel>
          <Panel title="Explore InternshipNode" description="Find the right next step or ask the programme team a question.">
            <nav aria-label="Related pages" className="flex flex-col gap-1">
              <Link href="/internships" className="group flex items-center justify-between gap-4 rounded-lg px-2 py-3 text-sm font-medium outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">
                Browse placements
                <ArrowRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-1" aria-hidden />
              </Link>
              <Link href="/resources" className="group flex items-center justify-between gap-4 rounded-lg px-2 py-3 text-sm font-medium outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">
                Student and partner resources
                <ArrowRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-1" aria-hidden />
              </Link>
              <Link href="/contact" className="group flex items-center justify-between gap-4 rounded-lg px-2 py-3 text-sm font-medium outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">
                Contact the programme team
                <ArrowRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-1" aria-hidden />
              </Link>
              <Link href="/help" className="group flex items-center justify-between gap-4 rounded-lg px-2 py-3 text-sm font-medium outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">
                FAQ / Help Centre
                <ArrowRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-1" aria-hidden />
              </Link>
            </nav>
          </Panel>
        </div>
        <CmsSections pageKey="about" />
      </div>
    </div>
  );
}

type ContactForm = { name: string; email: string; topic: string; message: string };
const emptyContact: ContactForm = { name: '', email: '', topic: '', message: '' };
const fieldClass = 'flex flex-col gap-2 text-sm font-medium';

export function ContactPage() {
  const { page, loading, error: pageError } = useSitePage('contact');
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

  return (
    <div className="flex flex-col">
      <PageIntro eyebrow={page.eyebrow} title={page.title} description={page.description} />
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-8 px-4 py-12 md:px-6 md:py-16">
        <PageContentStatus loading={loading} error={pageError} />
        <div className="grid items-start gap-6 lg:grid-cols-2">
          <Panel title="Programme information" className="min-w-0">
            <div className={publishedBodyStyles}>
              <SitePageBody content={page.body ?? ''} />
            </div>
            <Link href="/help" className="group mt-2 flex w-fit items-center gap-2 text-sm font-medium outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
              Visit the FAQ / Help Centre for common questions
              <ArrowRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-1" aria-hidden />
            </Link>
          </Panel>
          <Panel title="Send an enquiry" description="Only authorised programme administrators can see submitted messages." className="min-w-0">
            <div className="flex items-start gap-3 rounded-lg bg-muted/60 p-4">
              <MessagesSquare className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden />
              <p className="text-sm leading-relaxed text-muted-foreground">Do not include passwords, payment details, or unnecessary sensitive information.</p>
            </div>
            {!supabaseConfigured && <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground" role="status">The enquiry service is temporarily unavailable. Please try again later.</p>}
            {error && <InlineError title="Your enquiry could not be sent" description={error} />}
            <form className="flex flex-col gap-5" onSubmit={submit}>
              <label className={fieldClass}>
                Your name
                <Input className="h-11" required maxLength={120} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} autoComplete="name" />
              </label>
              <label className={fieldClass}>
                Email address
                <Input className="h-11" required type="email" maxLength={254} value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} autoComplete="email" />
              </label>
              <label className={fieldClass}>
                Topic
                <select required value={form.topic} onChange={(event) => setForm({ ...form, topic: event.target.value })} className="h-11 w-full rounded-lg border border-input bg-transparent px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50">
                  <option value="" disabled>Select a topic</option>
                  <option value="student-support">Student support</option>
                  <option value="host-organisation">Host organisation</option>
                  <option value="institution">Institution</option>
                  <option value="technical-question">Technical question</option>
                  <option value="academic-support">Academic support</option>
                </select>
              </label>
              <label className={fieldClass}>
                Your message
                <Textarea required minLength={10} maxLength={5000} rows={7} value={form.message} onChange={(event) => setForm({ ...form, message: event.target.value })} className="min-h-36" />
              </label>
              <Button className="h-11 w-full" type="submit" disabled={submitting || !supabaseConfigured} aria-busy={submitting}>
                {submitting ? 'Sending…' : 'Send enquiry'}
                {!submitting && <ArrowRight data-icon="inline-end" aria-hidden />}
              </Button>
            </form>
          </Panel>
        </div>
      </div>
    </div>
  );
}
