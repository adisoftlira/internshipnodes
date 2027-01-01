import { Link } from 'react-router-dom';
import { usePublishedFeatures, usePublishedSections } from '../lib/useSiteCms';

export function FeaturesPage() {
  const { features, loading } = usePublishedFeatures();
  const { sections } = usePublishedSections('features');
  const grouped = features.reduce<Record<string, typeof features>>((acc, feature) => {
    const key = feature.category || 'General';
    acc[key] = [...(acc[key] ?? []), feature];
    return acc;
  }, {});

  return (
    <div className="mx-auto max-w-6xl px-4 py-12 md:px-6 md:py-16">
      <header className="max-w-2xl">
        <p className="text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground">Features</p>
        <h1 className="mt-2 text-4xl font-semibold leading-tight md:text-5xl">What InternshipNode does</h1>
        <p className="mt-4 text-lg leading-relaxed text-muted-foreground">
          The tools students, host organisations and institutions use to run placements from first application to final assessment.
        </p>
      </header>

      {sections.length > 0 && (
        <div className="mt-10 flex flex-col gap-6">
          {sections.map((section) => (
            <section key={section.id} className="rounded-xl border border-border bg-card p-6">
              {section.heading && <h2 className="text-2xl font-semibold">{section.heading}</h2>}
              {section.body && <div className="mt-3 text-base leading-relaxed text-muted-foreground" dangerouslySetInnerHTML={{ __html: section.body }} />}
              {section.ctaLabel && section.ctaHref && (
                <Link to={section.ctaHref} className="mt-4 inline-flex text-sm font-medium text-link underline-offset-4 hover:underline">{section.ctaLabel}</Link>
              )}
            </section>
          ))}
        </div>
      )}

      {loading && <p className="mt-10 text-sm text-muted-foreground" role="status">Loading features…</p>}

      {!loading && features.length === 0 && (
        <p className="mt-10 rounded-xl border border-dashed border-border bg-card p-6 text-sm text-muted-foreground">
          No features are published yet. Administrators can add them under Administration → Website content → Features &amp; services.
        </p>
      )}

      <div className="mt-10 flex flex-col gap-10">
        {Object.entries(grouped).map(([category, items]) => (
          <section key={category}>
            <h2 className="text-sm font-semibold uppercase tracking-[0.12em] text-muted-foreground">{category}</h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {items.map((feature) => (
                <article key={feature.id} className="flex flex-col rounded-xl border border-border bg-card p-5">
                  <h3 className="text-lg font-semibold">{feature.name}</h3>
                  <p className="mt-2 flex-1 text-sm leading-relaxed text-muted-foreground">{feature.description}</p>
                  {feature.linkLabel && feature.linkHref && (
                    <Link to={feature.linkHref} className="mt-4 text-sm font-medium text-link underline-offset-4 hover:underline">{feature.linkLabel}</Link>
                  )}
                </article>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
