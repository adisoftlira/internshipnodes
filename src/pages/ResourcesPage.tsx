import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { usePathname, Link } from '@/components/shared/nav';
import { useSearchParams } from 'react-router-dom';
import { ArrowRight, BookOpen, Building2, ChevronDown, Landmark, MessagesSquare, ShieldCheck } from 'lucide-react';
import { Panel, Pill } from '@/components/shared/panels';
import { EmptyState, InlineError } from '@/components/shared/states';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '../components/ui';
import { AuthLink } from '../components/AuthLink';
import { supabaseConfigured } from '../lib/supabase';
import { callApi } from '../lib/api';
import { usePublishedRecords } from '../lib/usePublishedRecords';
import { SitePageBody } from '../components/SitePageBody';
import { useSitePage } from '../lib/siteContent';
import { usePublishedSiteSettings } from '../lib/usePublishedSiteSettings';
import { useAuth } from '../lib/AuthContext';
import { usePublicImageMedia, WebsiteImage } from '../components/WebsiteImage';
import collaboration480 from '../assets/home/students-collaboration-480.webp';
import collaboration960 from '../assets/home/students-collaboration-960.webp';
import collaboration1440 from '../assets/home/students-collaboration-1440.webp';

type ContactForm = { name: string; email: string; topic: string; message: string };
type PartnershipForm = { institution: string; town: string; contactName: string; email: string; interest: string };
type Faq = { id: string; question: string; answer: string };
type Template = { id: string; title: string; body: string; category?: string };
const emptyContact: ContactForm = { name: '', email: '', topic: '', message: '' };
const emptyPartnership: PartnershipForm = { institution: '', town: '', contactName: '', email: '', interest: '' };
// No fictional backend fallbacks: only published FAQs and templates are shown.
const emptyFaqs: Faq[] = [];
const emptyTemplates: Template[] = [];
const supportServiceLabels: Record<string, string> = {
  career: 'Career Support Desk',
  coursework: 'Coursework Support',
  'research-proposal': 'Research Proposal Support',
  dissertation: 'Dissertation Support',
  'internship-report': 'Internship Report Support',
};
const collaborationSrcSet = `${collaboration480} 480w, ${collaboration960} 960w, ${collaboration1440} 1440w`;
const eyebrowClass = 'text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground';
const fieldClass = 'flex min-w-0 flex-col gap-2 text-sm font-medium';
const publishedBodyStyles = '[&_.stack]:gap-8 [&_h2]:text-2xl [&_h2]:font-semibold [&_p]:text-base [&_p]:leading-relaxed [&_p.muted]:text-muted-foreground [&_.mt-8]:mt-3';

function SectionHeading({ eyebrow, title, description, titleId, actions }: { eyebrow: string; title: string; description?: string; titleId?: string; actions?: ReactNode }) {
  return (
    <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
      <div className="flex max-w-2xl flex-col gap-3">
        <p className={eyebrowClass}>{eyebrow}</p>
        <h2 id={titleId} className="text-3xl font-semibold md:text-4xl">{title}</h2>
        {description && <p className="text-base leading-relaxed text-muted-foreground text-pretty">{description}</p>}
      </div>
      {actions}
    </div>
  );
}

function SupportCard({ number, title, id, children }: { number: string; title: string; id?: string; children: ReactNode }) {
  return (
    <li id={id} className="group min-w-0 rounded-xl border bg-card p-6 transition-all hover:-translate-y-0.5 hover:border-foreground/25">
      <article className="flex h-full flex-col gap-4">
        <div className="flex items-start justify-between gap-4">
          <div className="flex flex-col gap-3"><span className="font-display text-sm font-semibold text-muted-foreground">{number}</span><h3 className="text-xl font-semibold">{title}</h3></div>
          <BookOpen className="size-5 shrink-0 text-muted-foreground" aria-hidden />
        </div>
        {children}
      </article>
    </li>
  );
}

function ResourceLink({ href, children, auth = false }: { href: string; children: ReactNode; auth?: boolean }) {
  const className = 'group mt-auto inline-flex w-fit items-center gap-1.5 border-t border-dashed pt-4 text-sm font-medium outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring';
  if (auth) return <AuthLink to={href} className={className}>{children}<ArrowRight className="size-4 shrink-0 transition-transform group-hover:translate-x-1" aria-hidden /></AuthLink>;
  return <Link href={href} className={className}>{children}<ArrowRight className="size-4 shrink-0 transition-transform group-hover:translate-x-1" aria-hidden /></Link>;
}

export function ResourcesPage() {
  const toast = useToast();
  const { user, profile } = useAuth();
  const activeStudent = profile?.role === 'student' && profile.status === 'active';
  const pathname = usePathname();
  const [searchParams] = useSearchParams();
  const requestedService = searchParams.get('service');
  const contactPageState = useSitePage('contact');
  const contactPage = contactPageState.page;
  const { settings, loading: settingsLoading, error: settingsError } = usePublishedSiteSettings();
  const { records: publishedFaqs, loading: faqsLoading, error: faqsError, reload: reloadFaqs } = usePublishedRecords<Faq>('faqs', emptyFaqs);
  const { records: publishedTemplates, loading: templatesLoading, error: templatesError, reload: reloadTemplates } = usePublishedRecords<Template>('templates', emptyTemplates);
  const templateImageKeys = useMemo(() => publishedTemplates.map((template) => `template:${template.id}`), [publishedTemplates]);
  const imageMedia = usePublicImageMedia(templateImageKeys);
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
  }, [location.hash, pathname, location.search]);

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

  return (
    <div className="flex flex-col">
      <section className="border-b bg-card" aria-labelledby="resources-title">
        <div className="mx-auto grid max-w-7xl gap-10 px-4 py-12 md:px-6 md:py-16 lg:grid-cols-[minmax(0,1fr)_24rem] lg:items-center">
          <header className="flex flex-col gap-4">
            <p className={eyebrowClass}>{settings.resources.eyebrow}</p>
            <h1 id="resources-title" className="text-4xl font-semibold leading-[1.05] md:text-5xl xl:text-6xl">{settings.resources.title}</h1>
            <p className="max-w-xl text-lg leading-relaxed text-muted-foreground text-pretty">{settings.resources.description}</p>
          </header>
          <figure className="relative aspect-[4/3] overflow-hidden rounded-2xl bg-muted">
            <img src={collaboration480} srcSet={collaborationSrcSet} sizes="(min-width: 1024px) 24rem, 100vw" alt="Students collaborating around a laptop" className="size-full object-cover" loading="eager" fetchPriority="high" />
          </figure>
        </div>
      </section>

      <div className="mx-auto flex w-full max-w-7xl flex-col gap-8 px-4 py-8 md:px-6">
        {settingsLoading && <p className="rounded-xl border border-dashed bg-card p-5 text-sm text-muted-foreground" role="status" aria-live="polite">Loading published site settings…</p>}
        {settingsError && <InlineError title="Published site settings could not be loaded" description={settingsError} />}
        {contactPageState.loading && <p className="rounded-xl border border-dashed bg-card p-5 text-sm text-muted-foreground" role="status" aria-live="polite">Loading published contact information…</p>}
        {contactPageState.error && <InlineError title="Published contact information could not be loaded" description={contactPageState.error} />}
      </div>

      <section className="mx-auto w-full max-w-7xl scroll-mt-24 px-4 pb-12 md:px-6 md:pb-16" id="career-support" aria-labelledby="career-support-title">
        <SectionHeading eyebrow="Career Support Desk" title="Prepare for your next step." titleId="career-support-title" description="Explore self-service career resources and ask the programme team about current support options." />
        <ul className="mt-8 grid gap-4 md:grid-cols-2">
          <SupportCard number="01" title="CV & application preparation">
            <p className="leading-relaxed text-muted-foreground">Use the CV Builder, placement listings, and published templates to prepare your next application.</p>
            {activeStudent ? <ResourceLink href="/cv">Open CV Builder</ResourceLink> : !user ? <ResourceLink href="/signup?role=student" auth>Create a student account</ResourceLink> : <ResourceLink href="/internships">Browse placements</ResourceLink>}
          </SupportCard>
          <SupportCard number="02" title="Placement readiness">
            <p className="leading-relaxed text-muted-foreground">Find opportunities and review practical guidance for making the most of a placement.</p>
            <ResourceLink href="/internships">Find placements</ResourceLink>
          </SupportCard>
          <SupportCard number="03" title="Career resources & enquiries">
            <p className="leading-relaxed text-muted-foreground">Ask about available career guidance. The programme team will confirm the current scope and availability.</p>
            <ResourceLink href="/resources?service=career#connect-heading">Ask about career support</ResourceLink>
          </SupportCard>
        </ul>
        <p className="mt-5 text-xs leading-relaxed text-muted-foreground">Enquiries are not bookings and do not guarantee coaching or a particular response time.</p>
      </section>

      <section className="border-y bg-card">
        <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-6 md:flex-row md:items-center md:gap-6 md:px-6">
          <ShieldCheck className="size-6 shrink-0" aria-hidden />
          <p className="font-medium">Academic integrity comes first</p>
          <p className="text-sm leading-relaxed text-muted-foreground md:flex-1">All options depend on confirmation of current scope and availability. An enquiry is not a booking and does not guarantee an adviser or coach. We do not complete assignments, proposals, dissertations, or internship reports on a student’s behalf.</p>
        </div>
      </section>

      <section className="mx-auto w-full max-w-7xl scroll-mt-24 px-4 py-12 md:px-6 md:py-16" id="academic-support" aria-labelledby="academic-support-title">
        <SectionHeading eyebrow="Academic Support Desk" title="Guidance that keeps the work yours." titleId="academic-support-title" description="Ask about the current scope and availability of these academic guidance options." />
        <ul className="mt-8 grid gap-4 md:grid-cols-2">
          <SupportCard number="01" title="Coursework Support" id="coursework-support">
            <p className="leading-relaxed text-muted-foreground">Discuss assignment expectations, research organisation, and ways to improve academic clarity. Students remain responsible for their research and submissions.</p>
            <ResourceLink href="/resources?service=coursework#connect-heading">Ask about Coursework Support</ResourceLink>
          </SupportCard>
          <SupportCard number="02" title="Research Proposal Support" id="research-proposal-support">
            <p className="leading-relaxed text-muted-foreground">Explore proposal structure, research-question framing, and planning without having assessed work written for you.</p>
            <ResourceLink href="/resources?service=research-proposal#connect-heading">Ask about Research Proposal Support</ResourceLink>
          </SupportCard>
          <SupportCard number="03" title="Dissertation Support" id="dissertation-support">
            <p className="leading-relaxed text-muted-foreground">Ask about research planning, structure, argument clarity, and presentation. No dissertation writing or guaranteed academic outcome is offered.</p>
            <ResourceLink href="/resources?service=dissertation#connect-heading">Ask about Dissertation Support</ResourceLink>
          </SupportCard>
          <SupportCard number="04" title="Internship Report Support" id="internship-report-support">
            <p className="leading-relaxed text-muted-foreground">Explore reflection frameworks and report organisation. The report planner stores drafts locally in your browser; an enquiry does not include or send those drafts.</p>
            <ResourceLink href="/resources?service=internship-report#connect-heading">Ask about Internship Report Support</ResourceLink>
          </SupportCard>
        </ul>
        <p className="mt-5 text-xs leading-relaxed text-muted-foreground">We do not complete assignments, proposals, dissertations, or internship reports on a student’s behalf.</p>
      </section>

      <section className="mx-auto w-full max-w-7xl border-t px-4 py-10 md:px-6" aria-labelledby="resource-directory-title">
        <SectionHeading eyebrow="Public directories" title="Find verified partners." titleId="resource-directory-title" description="Search public profiles for approved host organisations and educational institutions." actions={
          <div className="flex flex-wrap gap-2">
            <Link href="/organizations" className="inline-flex h-11 items-center gap-2 rounded-lg border bg-background px-4 text-sm font-medium outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"><Building2 className="size-4" aria-hidden />Organisation directory<ArrowRight className="size-4" aria-hidden /></Link>
            <Link href="/institutions" className="inline-flex h-11 items-center gap-2 rounded-lg border bg-background px-4 text-sm font-medium outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"><Landmark className="size-4" aria-hidden />Institution directory<ArrowRight className="size-4" aria-hidden /></Link>
          </div>
        } />
      </section>

      <section className="mx-auto w-full max-w-7xl px-4 pb-12 md:px-6 md:pb-16" aria-labelledby="faq-heading">
        <SectionHeading eyebrow={settings.resources.faqEyebrow} title={settings.resources.faqTitle} titleId="faq-heading" />
        <div className="mt-6 flex flex-col gap-4">
          {faqsLoading && <p className="rounded-xl border border-dashed bg-card p-5 text-sm text-muted-foreground" role="status" aria-live="polite">Loading published FAQs…</p>}
          {faqsError && <InlineError title="FAQs could not be loaded" description={faqsError} action={<Button type="button" variant="outline" onClick={reloadFaqs}>Try again</Button>} />}
          {publishedFaqs.length > 0 && <Panel className="p-0 md:p-0"><div className="divide-y px-5 md:px-6">{publishedFaqs.map((faq) => <details key={faq.id} className="group py-5"><summary className="flex cursor-pointer list-none items-start justify-between gap-4 text-base font-medium outline-none marker:hidden focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden"><span>{faq.question}</span><ChevronDown className="mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden /></summary><p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground">{faq.answer}</p></details>)}</div></Panel>}
          {!faqsLoading && !faqsError && publishedFaqs.length === 0 && <EmptyState title="No FAQs published yet" description="Check back later for answers from the programme team." />}
        </div>
      </section>

      <section className="mx-auto w-full max-w-7xl border-t px-4 py-12 md:px-6 md:py-16" aria-labelledby="templates-heading">
        <SectionHeading eyebrow={settings.resources.templatesEyebrow} title={settings.resources.templatesTitle} titleId="templates-heading" description={settings.resources.templatesDescription} />
        <div className="mt-8 flex flex-col gap-4">
          {templatesLoading && <p className="rounded-xl border border-dashed bg-card p-5 text-sm text-muted-foreground" role="status" aria-live="polite">Loading published templates…</p>}
          {templatesError && <InlineError title="Templates could not be loaded" description={templatesError} action={<Button type="button" variant="outline" onClick={reloadTemplates}>Try again</Button>} />}
          {publishedTemplates.length > 0 && <ul className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">{publishedTemplates.map((template) => <li key={template.id} className="min-w-0"><Panel className="h-full overflow-hidden p-0 md:p-0 [&_.website-image]:h-full [&_.website-image]:w-full [&_.website-image]:object-cover"><div className="relative aspect-video overflow-hidden bg-muted"><WebsiteImage assignment={imageMedia.images[`template:${template.id}`]} className="public-content-image" fallbackLabel={`Learning resource: ${template.title}`} /></div><div className="flex flex-col gap-3 p-5 md:p-6"><Pill>{template.category || 'Learning resource'}</Pill><details className="group"><summary className="flex cursor-pointer list-none items-start justify-between gap-3 font-semibold leading-snug outline-none marker:hidden focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden"><span>{template.title}</span><ChevronDown className="mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden /></summary><pre className="mt-4 max-w-full whitespace-pre-wrap break-words font-sans text-sm leading-relaxed text-muted-foreground">{template.body}</pre></details></div></Panel></li>)}</ul>}
          {!templatesLoading && !templatesError && publishedTemplates.length === 0 && <EmptyState title="No templates published yet" description="Check back later for student resources." />}
        </div>
      </section>

      <section className="mx-auto w-full max-w-7xl scroll-mt-24 px-4 pb-8 md:px-6 md:pb-16" id="connect-heading" aria-labelledby="connect-title">
        <div className="flex flex-col gap-6 border-t pt-10">
          <SectionHeading eyebrow={contactPage.eyebrow} title={contactPage.title} titleId="connect-title" description={`${contactPage.description} Only authorized programme administrators can see your submitted message.`} />
          {contactPage.body && <Panel className="min-w-0"><div className={publishedBodyStyles}><SitePageBody content={contactPage.body} /></div></Panel>}
          {!submitReady && <p className="rounded-xl border border-dashed bg-card p-5 text-sm text-muted-foreground" role="status">This feature is temporarily unavailable. Please try again later.</p>}
          {submissionError && <InlineError title="Your enquiry could not be sent" description={submissionError} />}
          {requestedService && supportServiceLabels[requestedService] && <p className="text-sm leading-relaxed text-muted-foreground">Your message is prefilled with the selected service. Please review and edit it before sending.</p>}
          <div className="grid items-start gap-6 lg:grid-cols-2">
            <Panel title="Partnership interest" description="For an institution or organisation exploring a partnership." className="min-w-0">
              <form className="flex flex-col gap-5" onSubmit={submitPartnership}>
                <label className={fieldClass}>Institution or organisation name<Input className="h-11" required maxLength={180} value={partnership.institution} onChange={(event) => setPartnership({ ...partnership, institution: event.target.value })} autoComplete="organization" /></label>
                <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
                  <label className={fieldClass}>Town or district<Input className="h-11" required maxLength={100} value={partnership.town} onChange={(event) => setPartnership({ ...partnership, town: event.target.value })} /></label>
                  <label className={fieldClass}>Contact person<Input className="h-11" required maxLength={120} value={partnership.contactName} onChange={(event) => setPartnership({ ...partnership, contactName: event.target.value })} autoComplete="name" /></label>
                </div>
                <label className={fieldClass}>Email address<Input className="h-11" type="email" required maxLength={254} value={partnership.email} onChange={(event) => setPartnership({ ...partnership, email: event.target.value })} autoComplete="email" /></label>
                <label className={fieldClass}>What would you like to explore?<Textarea required maxLength={5000} rows={4} value={partnership.interest} onChange={(event) => setPartnership({ ...partnership, interest: event.target.value })} /></label>
                <Button type="submit" variant="default" className="h-11 w-full" disabled={!submitReady || submitting} aria-busy={submitting}>{submitting ? 'Sending…' : 'Send partnership enquiry'}</Button>
              </form>
            </Panel>
            <Panel title="General enquiry" description="Send a question to the programme team. Enquiries do not create a booking for support services." className="min-w-0">
              <form className="flex flex-col gap-5" onSubmit={submitContact}>
                <label className={fieldClass}>Your name<Input className="h-11" required maxLength={120} value={contact.name} onChange={(event) => setContact({ ...contact, name: event.target.value })} autoComplete="name" /></label>
                <label className={fieldClass}>Email address<Input className="h-11" type="email" required maxLength={254} value={contact.email} onChange={(event) => setContact({ ...contact, email: event.target.value })} autoComplete="email" /></label>
                <label className={fieldClass}>Topic<select required value={contact.topic} onChange={(event) => setContact({ ...contact, topic: event.target.value })} className="h-11 w-full rounded-lg border border-input bg-transparent px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"><option value="" disabled>Select a topic</option><option value="student-support">Student support</option><option value="host-organisation">Host organisation</option><option value="technical-question">General question</option></select></label>
                <label className={fieldClass}>Your message<Textarea required maxLength={5000} rows={5} value={contact.message} onChange={(event) => setContact({ ...contact, message: event.target.value })} /></label>
                <Button type="submit" variant="default" className="h-11 w-full" disabled={!submitReady || submitting} aria-busy={submitting}>{submitting ? 'Sending…' : 'Send enquiry'}</Button>
              </form>
            </Panel>
          </div>
          <p className="flex items-start gap-2 text-xs leading-relaxed text-muted-foreground"><MessagesSquare className="mt-0.5 size-4 shrink-0" aria-hidden />Enquiry data is retained for follow-up. Do not include passwords, financial details, or unnecessary sensitive information.</p>
        </div>
      </section>
    </div>
  );
}
