
## InternshipNodes Uganda feature extension outcomes

- [x] Advanced placement discovery with discipline, district, region, institution, featured/latest/closing-soon/all views, grouping, grid/list presentation, and live placement metadata.
- [x] Detailed placement pages with requirements, application instructions, deadline, duration, stipend/support, available slots, and the existing secure student application workflow.
- [x] Live deadline calendar and selectable district opportunity filter backed by published placement records.
- [x] Searchable verified institution directory with public placement counts.
- [x] Privacy-controlled searchable student directory using the explicit public visibility projection.
- [x] Role-scoped assessment progress page with pending and overdue indicators.
- [x] Live insights page covering placement totals, slots, regions, districts, disciplines, institutions, and deadline data exposed by the public insights API.
- [x] Additive homepage sections for latest placements, verified partners, live news/insight links, and weekly placement email subscription.
- [x] Added route metadata and minimal design-system-compatible styles without changing authentication, host publication controls, or existing workflows.

## Site management and administrator editing outcomes

- [ ] **Manage published site settings from the admin panel.** Add a protected, audited Site settings section that can edit and publish the public brand subtitle, homepage hero copy and CTAs, quick links, region descriptions, Resources/partner-directory copy, legal page sections, and footer copyright. Draft and archived settings must not appear publicly; validation must reject unknown, oversized, unsafe, or invalid route values.
- [ ] **Use managed settings across the public site.** Home, the shared shell/footer, Resources, partner directory, Terms, and Privacy must load only the published server projection when configured, retain clearly labelled local fallback content when the backend is unavailable, and never expose private/admin fields.
- [ ] **Make the public partner directory manageable.** Show only verified institution records through a safe public API projection; let administrators create, edit, verify, reject, and search institution records through the existing Partners & affiliations controls without exposing contact or account data publicly.
- [ ] **Verify and deploy the site-management extension.** Add focused validation/projection coverage, pass the repository typecheck/build/Edge tests and diff checks, preserve route metadata, release through the existing feature-branch/PR workflow, and confirm the production GitHub Actions deployment result.
