

## Site management and administrator editing outcomes

- [ ] **Manage published site settings from the admin panel.** Add a protected, audited Site settings section that can edit and publish the public brand subtitle, homepage hero copy and CTAs, quick links, region descriptions, Resources/partner-directory copy, legal page sections, and footer copyright. Draft and archived settings must not appear publicly; validation must reject unknown, oversized, unsafe, or invalid route values.
- [ ] **Use managed settings across the public site.** Home, the shared shell/footer, Resources, partner directory, Terms, and Privacy must load only the published server projection when configured, retain clearly labelled local fallback content when the backend is unavailable, and never expose private/admin fields.
- [ ] **Make the public partner directory manageable.** Show only verified institution records through a safe public API projection; let administrators create, edit, verify, reject, and search institution records through the existing Partners & affiliations controls without exposing contact or account data publicly.
- [ ] **Verify and deploy the site-management extension.** Add focused validation/projection coverage, pass the repository typecheck/build/Edge tests and diff checks, preserve route metadata, release through the existing feature-branch/PR workflow, and confirm the production GitHub Actions deployment result.
