import { Card, PageHeading } from '../components/ui';
import { SitePageBody } from '../components/SitePageBody';
import { useSitePage, type SitePageKey } from '../lib/siteContent';
import { usePublishedSiteSettings } from '../lib/usePublishedSiteSettings';

function ManagedPolicyPage({ pageKey, fallback }: { pageKey: Extract<SitePageKey, 'terms' | 'privacy'>; fallback: 'terms' | 'privacy' }) {
  const { page } = useSitePage(pageKey);
  const { settings } = usePublishedSiteSettings();
  const managed = settings.legal[fallback];
  return <div className="policy-page"><PageHeading eyebrow={page.eyebrow || managed.eyebrow} title={page.title || managed.title} description={page.description || managed.description} /><Card className="stack">{page.body ? <SitePageBody content={page.body} /> : managed.sections.map((section) => <section key={section.heading}><h2>{section.heading}</h2><p className="muted" style={{ marginTop: 8 }}>{section.body}</p></section>)}</Card></div>;
}
export function TermsPage() { return <ManagedPolicyPage pageKey="terms" fallback="terms" />; }
export function PrivacyPage() { return <ManagedPolicyPage pageKey="privacy" fallback="privacy" />; }
