import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Card, EmptyState } from '../components/ui';
import { usePublishedRecords } from '../lib/usePublishedRecords';
import { ArrowRight, ShieldCheck } from 'lucide-react';

export type SupportServiceKey = 'career' | 'coursework' | 'research-proposal' | 'dissertation' | 'internship-report';

type Faq = { id: string; question: string; answer: string };

type SupportService = {
  key: SupportServiceKey;
  eyebrow: string;
  title: string;
  description: string;
  scope: string[];
  deliverables: string[];
};

const services: Record<SupportServiceKey, SupportService> = {
  career: {
    key: 'career',
    eyebrow: 'Career Support Desk',
    title: 'Prepare for your next opportunity.',
    description: 'Use practical self-service tools and ask the programme team about current career guidance availability.',
    scope: ['CV and application preparation', 'Placement-readiness guidance', 'Practical career-resource navigation'],
    deliverables: ['A clearer next step', 'Guidance on the platform tools available to you', 'A response confirming current scope and availability'],
  },
  coursework: {
    key: 'coursework',
    eyebrow: 'Academic Support Desk · Coursework',
    title: 'Strengthen your coursework process.',
    description: 'Get legitimate guidance on understanding requirements, organising research, and improving academic clarity.',
    scope: ['Assignment brief interpretation', 'Research organisation and study planning', 'Feedback on structure, clarity, and presentation'],
    deliverables: ['A guidance conversation or written response', 'Practical feedback on your own draft or plan', 'No completed assessed work or submission on your behalf'],
  },
  'research-proposal': {
    key: 'research-proposal',
    eyebrow: 'Academic Support Desk · Research Proposal',
    title: 'Shape a credible research proposal.',
    description: 'Explore research-question framing, proposal structure, planning, and academic presentation while keeping the work yours.',
    scope: ['Research-question and objective framing', 'Proposal structure and planning', 'Methodology and presentation feedback'],
    deliverables: ['Actionable feedback on your own proposal', 'A clearer research plan', 'No fabricated sources, data, or proposal written for submission'],
  },
  dissertation: {
    key: 'dissertation',
    eyebrow: 'Academic Support Desk · Dissertation',
    title: 'Improve your dissertation process.',
    description: 'Receive guidance on planning, argument clarity, structure, editing, and presentation without outsourcing assessed work.',
    scope: ['Planning and chapter organisation', 'Argument, clarity, and consistency feedback', 'Editing guidance and presentation review'],
    deliverables: ['Feedback on work you provide', 'A practical revision plan', 'No dissertation ghostwriting or guaranteed academic outcome'],
  },
  'internship-report': {
    key: 'internship-report',
    eyebrow: 'Academic Support Desk · Internship Report',
    title: 'Turn placement experience into a clear report.',
    description: 'Use reflection and report-organisation guidance to document your own placement learning honestly and effectively.',
    scope: ['Report structure and planning', 'Reflective writing guidance', 'Connecting placement evidence to learning outcomes'],
    deliverables: ['Feedback on your own report plan or draft', 'A clearer evidence and reflection structure', 'No report completion or fabricated placement evidence'],
  },
};

const prototypeFaqs: Faq[] = [
  { id: 'faq-registration', question: 'How do I create an account?', answer: 'Choose Join from the navigation, select your role, complete the registration form, confirm your email, and wait for any required administrator review.' },
  { id: 'faq-placements', question: 'How do I find a placement?', answer: 'Open Find placements, search or filter the published opportunities, then review the placement details and follow the application action when you are an eligible signed-in student.' },
  { id: 'faq-support', question: 'Does Academic Support complete assessed work?', answer: 'No. Support is limited to legitimate guidance, tutoring, feedback, editing, and planning. Students remain responsible for their research and submissions.' },
  { id: 'faq-privacy', question: 'Who can see my private records?', answer: 'Private account, application, placement, logbook, and verification records are protected by authenticated access controls and role-scoped backend rules.' },
];

function SupportNavigation({ current }: { current: SupportServiceKey }) {
  return <nav className="flex flex-wrap gap-2" aria-label="Support services">{Object.values(services).map((service) => <Link key={service.key} className={`rounded-full border px-3 py-1.5 text-sm transition-colors ${service.key === current ? 'border-foreground bg-foreground text-background' : 'border-border bg-card text-muted-foreground hover:text-foreground'}`} to={service.key === 'career' ? '/career-support' : `/support/${service.key}`}>{service.eyebrow.replace('Academic Support Desk · ', '')}</Link>)}</nav>;
}

export function SupportServicePage({ serviceKey }: { serviceKey: SupportServiceKey }) {
  const service = services[serviceKey];
  useEffect(() => { document.title = `${service.title} · InternshipNode`; return () => { document.title = 'InternshipNode Uganda · Adisoft Investments Limited'; }; }, [service.title]);
  return <div className="flex flex-col">
    <section className="mx-auto grid w-full max-w-7xl gap-8 px-4 py-12 md:px-6 md:py-16 lg:grid-cols-[1fr_28rem] lg:items-center">
      <div className="flex flex-col gap-5"><p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">{service.eyebrow}</p><h1 className="max-w-3xl text-4xl font-semibold leading-tight tracking-tight md:text-6xl">{service.title}</h1><p className="max-w-2xl text-lg leading-relaxed text-muted-foreground">{service.description}</p><SupportNavigation current={serviceKey} /></div>
      <div className="relative aspect-[4/3] overflow-hidden rounded-2xl border bg-muted"><img src="/images/support-desk.png" alt="An adviser reviewing a printed report with a student at a desk" className="size-full object-cover" /></div>
    </section>
    <section className="border-y bg-card"><div className="mx-auto flex w-full max-w-7xl flex-col gap-3 px-4 py-6 md:flex-row md:items-center md:gap-6 md:px-6"><ShieldCheck className="size-6 shrink-0" aria-hidden="true" /><p className="font-medium">Your work remains yours</p><p className="text-sm leading-relaxed text-muted-foreground md:flex-1">We provide guidance and feedback only. We do not ghostwrite, fabricate research or evidence, or submit assessed work on your behalf.</p></div></section>
    <section className="mx-auto flex w-full max-w-7xl flex-col gap-8 px-4 py-12 md:px-6 md:py-16">
      <div className="grid gap-4 md:grid-cols-2"><Card className="flex flex-col gap-4 rounded-xl border bg-card p-6"><h2 className="text-xl font-semibold">What this covers</h2><ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed text-muted-foreground">{service.scope.map((item) => <li key={item}>{item}</li>)}</ul></Card><Card className="flex flex-col gap-4 rounded-xl border bg-card p-6"><h2 className="text-xl font-semibold">What you can expect</h2><ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed text-muted-foreground">{service.deliverables.map((item) => <li key={item}>{item}</li>)}</ul></Card></div>
      <Card className="flex flex-col gap-4 rounded-xl border bg-card p-6"><div><p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">Scope and enquiry</p><h2 className="mt-2 text-xl font-semibold">Check availability before you book</h2></div><p className="max-w-4xl text-sm leading-relaxed text-muted-foreground">After you enquire, the programme team will confirm whether support is available, what it includes, and any applicable fee. An enquiry is not a booking and does not guarantee a response time or academic outcome.</p><Link className="inline-flex w-fit items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground" to={`/resources?service=${service.key}#connect-heading`}>Ask about {service.key === 'career' ? 'career support' : service.eyebrow.replace('Academic Support Desk · ', '')}<ArrowRight className="size-4" aria-hidden="true" /></Link></Card>
      <p className="text-sm text-muted-foreground"><Link className="underline underline-offset-4" to="/resources">Browse all resources and FAQs</Link> · <Link className="underline underline-offset-4" to="/contact">Contact the programme team</Link></p>
    </section>
  </div>;
}

export function HelpCentrePage() {
  const { records, loading, error, reload } = usePublishedRecords<Faq>('faqs', prototypeFaqs);
  const [query, setQuery] = useState('');
  const filtered = useMemo(() => { const normalized = query.trim().toLowerCase(); return normalized ? records.filter((faq) => `${faq.question} ${faq.answer}`.toLowerCase().includes(normalized)) : records; }, [query, records]);
  useEffect(() => { document.title = 'FAQ and Help Centre · InternshipNode'; return () => { document.title = 'InternshipNode Uganda · Adisoft Investments Limited'; }; }, []);
  return <div className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-10 md:px-6 md:py-14">
    <header className="max-w-2xl">
      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-link">FAQ / Help Centre</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight text-foreground md:text-4xl">Find clear answers before you get started.</h1>
      <p className="mt-3 text-muted-foreground">Search genuine guidance about accounts, placements, applications, support services, organisations, institutions, and privacy.</p>
    </header>
    <div className="rounded-xl border border-border bg-card p-4 shadow-sm">
      <label className="block text-sm font-medium text-foreground" htmlFor="help-search">Search help topics
        <input className="mt-2 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30" id="help-search" type="search" placeholder="Search questions and answers" value={query} onChange={(event) => setQuery(event.target.value)} />
      </label>
    </div>
    {loading && <p role="status" className="text-sm text-muted-foreground">Loading published help articles…</p>}
    {error && <div className="flex flex-wrap items-center gap-3 rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive" role="alert">Help articles could not be loaded: {error} <button className="font-medium underline underline-offset-4" type="button" onClick={reload}>Try again</button></div>}
    {!loading && !error && <div className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
      {filtered.length ? filtered.map((faq) => <details className="group border-b border-border px-5 py-4 last:border-b-0" key={faq.id}>
        <summary className="cursor-pointer list-none text-sm font-medium text-foreground marker:hidden [&::-webkit-details-marker]:hidden">
          <span className="flex items-start justify-between gap-4">{faq.question}<span aria-hidden="true" className="mt-0.5 text-muted-foreground transition-transform group-open:rotate-45">+</span></span>
        </summary>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{faq.answer}</p>
      </details>) : <div className="p-5"><EmptyState title="No matching help topics">Try a different search or contact the programme team.</EmptyState></div>}
    </div>}
    <p className="text-sm text-muted-foreground">Need more help? <Link className="font-medium text-link underline-offset-4 hover:underline" to="/contact">Send an enquiry</Link> or <Link className="font-medium text-link underline-offset-4 hover:underline" to="/resources">browse all resources</Link>.</p>
  </div>;
}
