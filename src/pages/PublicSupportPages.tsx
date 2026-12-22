import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Card, EmptyState, PageHeading } from '../components/ui';
import { usePublishedRecords } from '../lib/usePublishedRecords';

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
  return <nav className="support-service-nav" aria-label="Support services">{Object.values(services).map((service) => <Link key={service.key} className={service.key === current ? 'is-active' : ''} to={service.key === 'career' ? '/career-support' : `/support/${service.key}`}>{service.eyebrow.replace('Academic Support Desk · ', '')}</Link>)}</nav>;
}

export function SupportServicePage({ serviceKey }: { serviceKey: SupportServiceKey }) {
  const service = services[serviceKey];
  useEffect(() => { document.title = `${service.title} · InternshipNode`; return () => { document.title = 'InternshipNode Uganda · Adisoft Investments Limited'; }; }, [service.title]);
  return <div className="support-service-page"><PageHeading eyebrow={service.eyebrow} title={service.title} description={service.description} /><SupportNavigation current={serviceKey} /><div className="grid grid--two"><Card className="stack"><h2>What this covers</h2><ul>{service.scope.map((item) => <li key={item}>{item}</li>)}</ul></Card><Card className="stack"><h2>What you can expect</h2><ul>{service.deliverables.map((item) => <li key={item}>{item}</li>)}</ul></Card></div><Card className="stack support-service-page__notice"><h2>Scope and enquiry</h2><p>After you enquire, the programme team will confirm whether support is available, what it includes, and any applicable fee. An enquiry is not a booking and does not guarantee a response time or academic outcome.</p><p>We do not ghostwrite, fabricate research or evidence, or submit assessed work on a student’s behalf. We provide guidance only.</p><Link className="button button--primary" to={`/resources?service=${service.key}#connect-heading`}>Ask about {service.key === 'career' ? 'career support' : service.eyebrow.replace('Academic Support Desk · ', '')}</Link></Card><p className="form-hint"><Link to="/resources">Browse all resources and FAQs</Link> · <Link to="/contact">Contact the programme team</Link></p></div>;
}

export function HelpCentrePage() {
  const { records, loading, error, reload } = usePublishedRecords<Faq>('faqs', prototypeFaqs);
  const [query, setQuery] = useState('');
  const filtered = useMemo(() => { const normalized = query.trim().toLowerCase(); return normalized ? records.filter((faq) => `${faq.question} ${faq.answer}`.toLowerCase().includes(normalized)) : records; }, [query, records]);
  useEffect(() => { document.title = 'FAQ and Help Centre · InternshipNode'; return () => { document.title = 'InternshipNode Uganda · Adisoft Investments Limited'; }; }, []);
  return <div className="help-centre-page"><PageHeading eyebrow="FAQ / Help Centre" title="Find clear answers before you get started." description="Search genuine guidance about accounts, placements, applications, support services, organisations, institutions, and privacy." /><Card className="stack"><label htmlFor="help-search">Search help topics<input id="help-search" type="search" placeholder="Search questions and answers" value={query} onChange={(event) => setQuery(event.target.value)} /></label></Card>{loading && <p role="status" className="form-hint">Loading published help articles…</p>}{error && <p className="form-alert" role="alert">Help articles could not be loaded: {error} <button type="button" onClick={reload}>Try again</button></p>}{!loading && !error && <Card className="stack">{filtered.length ? filtered.map((faq) => <details className="detail-block" key={faq.id}><summary>{faq.question}</summary><p>{faq.answer}</p></details>) : <EmptyState title="No matching help topics">Try a different search or contact the programme team.</EmptyState>}</Card>}<p className="form-hint">Need more help? <Link to="/contact">Send an enquiry</Link> or <Link to="/resources">browse all resources</Link>.</p></div>;
}
