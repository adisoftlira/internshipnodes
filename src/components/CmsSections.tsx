import { Link } from 'react-router-dom';
import { usePublishedSections } from '../lib/useSiteCms';

/** Renders published CMS sections for a page. Renders nothing when none are published. */
export function CmsSections({ pageKey }: { pageKey: string }) {
  const { sections } = usePublishedSections(pageKey);
  if (!sections.length) return null;
  return (
    <div className="flex flex-col gap-6">
      {sections.map((section) => (
        <section key={section.id} className="rounded-xl border border-border bg-card p-6">
          {section.heading && <h2 className="text-2xl font-semibold">{section.heading}</h2>}
          {section.body && (
            <div
              className="mt-3 text-base leading-relaxed text-muted-foreground [&_h2]:mt-4 [&_h2]:text-xl [&_h2]:font-semibold [&_h3]:mt-3 [&_h3]:font-semibold [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_a]:text-link [&_a]:underline"
              dangerouslySetInnerHTML={{ __html: section.body }}
            />
          )}
          {section.ctaLabel && section.ctaHref && (
            <Link to={section.ctaHref} className="mt-4 inline-flex text-sm font-medium text-link underline-offset-4 hover:underline">
              {section.ctaLabel}
            </Link>
          )}
        </section>
      ))}
    </div>
  );
}
