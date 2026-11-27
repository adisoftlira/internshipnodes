import { Card, PageHeading } from '../components/ui';
import { SitePageBody } from '../components/SitePageBody';
import { useSitePage, type SitePageKey } from '../lib/siteContent';

function ManagedPolicyPage({ pageKey }: { pageKey: Extract<SitePageKey, 'terms' | 'privacy'> }) {
  const { page } = useSitePage(pageKey);
  return <div className="policy-page"><PageHeading eyebrow={page.eyebrow} title={page.title} description={page.description} /><Card className="stack"><SitePageBody content={page.body ?? ''} /></Card></div>;
}

export function TermsPage() {
  return <ManagedPolicyPage pageKey="terms" />;
}

export function PrivacyPage() {
  return <ManagedPolicyPage pageKey="privacy" />;
}
