import { SitePageBody } from '../components/SitePageBody';
import { Eyebrow } from '../components/shared/marks';
import { useSitePage, type SitePageKey } from '../lib/siteContent';
import { usePublishedSiteSettings } from '../lib/usePublishedSiteSettings';

const publishedBodyStyles = '[&_.stack]:gap-8 [&_h2]:text-xl [&_h2]:font-semibold [&_p]:text-base [&_p]:leading-relaxed [&_p.muted]:text-muted-foreground [&_.mt-8]:mt-3';

function ManagedPolicyPage({ pageKey, fallback }: { pageKey: Extract<SitePageKey, 'terms' | 'privacy'>; fallback: 'terms' | 'privacy' }) {
  const { page } = useSitePage(pageKey);
  const { settings } = usePublishedSiteSettings();
  const managed = settings.legal[fallback];
  return <div className="mx-auto max-w-4xl px-4 py-10 md:px-6 md:py-14">
    <header className="max-w-2xl">
      <Eyebrow>{page.eyebrow || managed.eyebrow}</Eyebrow>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight text-foreground md:text-4xl">{page.title || managed.title}</h1>
      <p className="mt-3 leading-relaxed text-muted-foreground text-pretty">{page.description || managed.description}</p>
    </header>
    <article className="mt-8 rounded-xl border border-border bg-card p-6 shadow-sm md:p-8">
      {page.body ? <div className={publishedBodyStyles}><SitePageBody content={page.body} /></div> : <div className="flex flex-col gap-8">
        {managed.sections.map((section) => <section className="flex flex-col gap-2" key={section.heading}>
          <h2 className="text-xl font-semibold text-foreground">{section.heading}</h2>
          <p className="text-base leading-relaxed text-muted-foreground">{section.body}</p>
        </section>)}
      </div>}
    </article>
  </div>;
}
export function TermsPage() { return <ManagedPolicyPage pageKey="terms" fallback="terms" />; }
export function PrivacyPage() { return <ManagedPolicyPage pageKey="privacy" fallback="privacy" />; }
