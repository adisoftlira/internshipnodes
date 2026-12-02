# InternshipNodes Uganda — Site-wide missing-functionality audit

**Audit mode:** Read-only. No forms were submitted, no production records were changed, and no code was modified during this audit.

**Audited deployment:** https://aditernship.web.app/

**Repository:** `adisoftlira/internshipnodes`, branch `main`, inspected at deployed commit `a7d8bd5`.

## Bottom line

The application has a broad working shell and most of the requested routes are present. The largest current problem is not missing navigation; it is incomplete live functionality and unavailable production content. The public placement, deadline, institution, student-directory, and insights pages load, but there are currently zero published placements and no visible students. That prevents the core discovery and application journey from being exercised with real records.

Two production content feeds are definitely failing: **FAQs/templates on Resources** and **published Events**. The source currently clears the records on API failure instead of using clearly labelled fallback content. Several tools are intentionally only local/browser utilities rather than complete account-backed workflows: CV guidance, report drafting, and event saving.

## Confirmed missing or incomplete functionality

### 1. Resources content is failing in production — high priority

The live `/resources` page reports:

- “FAQs could not be loaded: We could not complete your request. Please try again.”
- “Templates could not be loaded: We could not complete your request. Please try again.”

The partner-institution section still loads one verified record, so the page itself is not completely down. The issue is in the published FAQ/template content path. `usePublishedRecords.ts` sets records to an empty array when the API rejects, and `ResourcesPage.tsx` displays an error rather than a usable fallback or recovery action.

**Missing outcome:** published FAQs and templates should load reliably, or the page should show an administrator-managed empty state with a retry action and clearly labelled fallback content where appropriate.

### 2. Events feed is failing and event participation is not implemented — high priority

The live `/events` page reports “Published events could not be loaded.” The calendar shell renders, but no events or upcoming cards are available.

Even when events are available, the current implementation only saves an event key in browser local storage. The UI explicitly says that saving “does not reserve a place.” There is no authenticated RSVP/registration record, capacity handling, confirmation, cancellation workflow, attendee notification, or administrator event-participation view.

**Missing outcomes:** repair the published events feed and decide whether the feature is a real RSVP workflow or a clearly named “save/bookmark” feature. If RSVP is required, it needs a backend record and role-aware administration.

### 3. Insights has no trend reporting — medium priority

The live `/insights` page contains totals and four breakdowns:

- by region;
- by district;
- by discipline;
- by institution.

It does not contain the requested placement trends over time. `InsightsPage.tsx` renders only those four breakdown cards. The description mentions coverage and upcoming deadlines, but there is no time-series data, chart, period selector, or trend summary.

**Missing outcome:** add real trend metrics based on placement/application dates, with a defined period and no fabricated values.

### 4. The Uganda “district map” is a district selector, not a geographic map — medium priority

The `/deadlines` route calls the right-hand panel an “Uganda opportunity map,” but the implementation renders a list of selectable district buttons with counts. There is no geographic Uganda map, district outline, map visualization, or map accessibility model beyond the buttons.

The district filtering behavior itself is present and is based on published placement data. The missing part is the map presentation if a real opportunity map is required by the product brief.

### 5. Homepage news is missing — medium priority

The homepage has a “News and insights” card, but it is only explanatory copy with links to `/insights` and `/deadlines`. It does not show news articles, announcements, publication dates, detail pages, or an administrator-managed news feed.

The repository has managed site pages and content collections, but `HomePage.tsx` does not load or render a news collection.

**Missing outcome:** either add a real news/announcements feed or rename the section so it does not imply that news articles are available.

### 6. Homepage testimonials are missing — medium priority

The requested homepage enhancement included testimonials. The live homepage has no testimonial section, testimonial records, quotes, student/host attribution, or administrator management for testimonials.

### 7. CV functionality is guidance only, not a complete CV tool — medium priority

The live `/cv` page provides a useful six-item checklist and recommended CV order. However:

- checklist state is saved only in the current browser;
- there is no account-backed student CV record;
- there is no CV builder or editable structured profile-to-CV workflow;
- there is no PDF export from the CV page;
- there is no private CV upload/versioning flow exposed on the page;
- coaching cards are explicitly examples and cannot be booked or paid for.

The repository does contain private profile-upload/download API capabilities, but the public CV tool does not expose a complete student CV workflow.

### 8. Report functionality is a local draft workspace, not a submitted report workflow — medium priority

The live `/report` page provides a seven-chapter outline and a textarea that autosaves in browser local storage. It explicitly says that nothing is sent to a coach or another person.

Missing capabilities include account-backed report persistence, placement association, attachment uploads, supervisor/coordinator review, submission status, PDF/DOCX export, and administrator/coordinator visibility. If the intended product is only a private writing aid, the current wording is accurate; if “report” is intended as a placement deliverable, the workflow is incomplete.

### 9. Institution profiles are shallow and lack a profile/detail workflow — medium priority

The public `/institutions` page supports search and shows verified status, institution name, town, region, description when present, website, and placement count. There is no institution detail route, profile page, contact/affiliation history, placement list, or institution-specific insights.

The current directory satisfies basic searchable-directory behavior, but not a full institution-profile experience if “profiles” means detailed institution pages.

### 10. Public production content/data is too empty to validate the core marketplace — operational blocker

The deployed public site currently shows:

- **0 published placements** across all four regions;
- **0 available slots**;
- **0 deadlines** in the current calendar month;
- **0 regions represented** on Insights;
- no visible public student profiles;
- one verified institution, `VicionX Uni`, with 0 published placements.

This may be an operational/data-seeding state rather than a code defect. It nevertheless blocks real validation of placement cards, details, filters, application submission, deadline markers, district counts, institution placement counts, insights distributions, and student-directory results.

There is also a consistency issue: the homepage displays “Regions represented 4” because it counts the four configured region labels, while Insights displays “Regions represented 0” because it counts regions present in published records. These metrics should use the same definition or use clearer labels.

## Present and working based on source and public inspection

### Public placement discovery

The live `/internships` route exposes search, discipline, district, region, institution, grouping by discipline/location/institution, Featured/Latest/Closing soon/All placements views, Grid/List toggles, deadline calendar navigation, and clear-filter behavior. Placement cards and application controls are implemented in source. No placement cards could be verified because production returned zero records.

### Placement details and applications

A dynamic placement-detail route exists, with backend actions for public detail retrieval, student application, withdrawal, and duplicate protection. The immediate post-application “Applied” state was fixed and deployed. A real detail/application pass still requires at least one published placement and a test student account.

### Privacy-controlled student directory

The live `/students` page clearly states that students must opt in and that contact details and private placement records are not public. Search and region filters are present. The internal Firestore document ID was removed from the public projection and the frontend no longer depends on it. No visible student records are currently available to test result rendering.

### Role gates and privacy messaging

Signed-out access to `/dashboard`, `/notifications`, `/logbook`, `/skills`, `/assessments`, `/organization`, and `/coordinator` shows an appropriate sign-in gate rather than private data. The coordinator page states that records are limited to the linked institution. The host page states that access is linked by an administrator to an organisation.

### Host-publication permission model

The source preserves the required model: hosts submit placement requests or change requests, while administrator workflows review and publish public listings. Host pages explicitly say that public listings are published by administrators after request review. No change is recommended here.

### Authentication and registration

The public signup page exposes Student, Host organisation, and University coordinator registration choices. It explains email confirmation and administrator review for privileged host/coordinator access. Administrator access is not self-created. The sign-in page includes password visibility, password-reset initiation, and clear account-status messaging.

### Logbook, skills, notifications, and assessments

Connected logbook, skill tracking, notifications, and assessment retrieval handlers exist in the codebase with role-aware access checks. The signed-out pages are appropriately private. Assessments currently expose progress, pending, and overdue counts after sign-in, but no assessment completion/write action is visible in the page or registered backend handler.

### Footer and social configuration

The footer is branded and administrator-managed. WhatsApp floating contact and WhatsApp channel links are live. The code supports Telegram channel and Telegram contact link types, but the current published footer configuration inspected on the live site does not display Telegram links. This is a live configuration/content gap, not a missing rendering capability.

## Missing or incomplete role-specific workflows that need authenticated testing

A complete role audit needs approved test accounts for one student, one verified host supervisor, one university coordinator, and one platform administrator. Without credentials, the following cannot be honestly marked as fully working from the live site:

- student application status changes, withdrawal, dashboard progress, logbook submission, file upload, skill updates, and profile editing;
- host placement-request creation, assigned-intern visibility, logbook review, student-CV access, support conversations, and placement change requests;
- coordinator placement monitoring, institution visits, skill endorsements, placement detail access, report export, and assessment visibility;
- administrator queues for registration review, placement approval/publication, content management, events, FAQs/templates, settings, social links, audit logs, reports, and support conversations.

The repository shows implementations for many of these paths, but code presence is not proof that the deployed authenticated workflows work end to end.

## Recommended implementation order

1. Fix the production `getPublicContent` failures affecting FAQs and templates, and add a retry/diagnostic state.
2. Fix the published events feed and decide whether “Save this event” remains a local bookmark or becomes a real RSVP workflow.
3. Publish at least one real approved placement and one real event in a controlled operational process so the public marketplace can be exercised.
4. Add trends to Insights and align the homepage/Insights definition of “regions represented.”
5. Add or rename homepage News and add the missing Testimonials section.
6. Decide whether CV and report pages are intentionally local coaching tools or should become account-backed placement workflows; implement only the chosen scope.
7. Complete institution detail pages if detailed profiles are required.
8. Publish the intended Telegram channel/contact links through administrator settings.
9. Run authenticated desktop and mobile smoke tests for each role using non-production test accounts or a controlled test environment.

## Evidence inspected

- Live homepage: [1]
- Live placement browser: [2]
- Live deadlines/map: [3]
- Live institution directory: [4]
- Live student directory: [5]
- Live Insights: [6]
- Live Resources: [7]
- Live Events: [8]
- Live CV guidance: [9]
- Live report help: [10]
- Live signed-out dashboard/logbook/role gates: [11] [12] [13] [14] [15] [16]
- Repository route manifest: `public/manus-routes.json`
- Homepage implementation: `src/pages/HomePage.tsx`
- Public content loading: `src/lib/usePublishedRecords.ts`
- Events implementation: `src/pages/EventsPage.tsx`
- Public placement/directory/insights/assessment implementations: `src/pages/PlacementExtensions.tsx`
- Backend handler registry and role workflows: `supabase/functions/app-api/index.ts`

## References

[1]: https://aditernship.web.app/ "InternshipNodes Uganda homepage"
[2]: https://aditernship.web.app/internships "InternshipNodes public placement browser"
[3]: https://aditernship.web.app/deadlines "InternshipNodes deadline calendar and district selector"
[4]: https://aditernship.web.app/institutions "InternshipNodes institution directory"
[5]: https://aditernship.web.app/students "InternshipNodes privacy-controlled student directory"
[6]: https://aditernship.web.app/insights "InternshipNodes placement insights"
[7]: https://aditernship.web.app/resources "InternshipNodes resources page"
[8]: https://aditernship.web.app/events "InternshipNodes events calendar"
[9]: https://aditernship.web.app/cv "InternshipNodes CV guidance"
[10]: https://aditernship.web.app/report "InternshipNodes report-writing tool"
[11]: https://aditernship.web.app/dashboard "InternshipNodes account dashboard"
[12]: https://aditernship.web.app/logbook "InternshipNodes logbook"
[13]: https://aditernship.web.app/assessments "InternshipNodes assessment progress"
[14]: https://aditernship.web.app/organization "InternshipNodes host organisation workspace"
[15]: https://aditernship.web.app/coordinator "InternshipNodes university coordinator workspace"
[16]: https://aditernship.web.app/notifications "InternshipNodes notifications"
