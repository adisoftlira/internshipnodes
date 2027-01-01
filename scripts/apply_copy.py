import pathlib

def sub(path, pairs):
    p = pathlib.Path(path)
    s = p.read_text()
    o = s
    for a, b in pairs:
        s = s.replace(a, b)
    if s != o:
        p.write_text(s)
        print('updated', path)

C = 'src/pages/CoordinatorDashboardPage.tsx'
sub(C, [
    ("'Logbook entries counted (loaded summary)'", "'Logbook entries'"),
    ("'Hours in loaded summary'", "'Hours recorded'"),
    ("'Visit records loaded for this placement'", "'Visit records'"),
    ("'No; summary capped'", "'Partial'"),
    ("currently loaded placement rows matching the selected filters; CSV is limited to loaded rows, not an all-institution total when more pages remain.", "placement rows matching the selected filters."),
    ("loaded visit records associated with the displayed placement rows; visit pagination ${visitPage?.hasMore ? 'has more records' : 'has no further records in the loaded query'}.", "visit records for the placements shown."),
    (">Export loaded rows</Button>", ">Export CSV</Button>"),
    ("} loaded \u00b7 {item.logbookStatusCounts.signed", "} entries \u00b7 {item.logbookStatusCounts.signed"),
    ("'Summary complete' : `Summary capped at ${item.logbookSummaryLimit}; overdue state requires checking full history`", "'All entries included' : 'Showing the most recent entries'"),
    ("} loaded hours", "} hours"),
    ("Latest in summary: {item.latestEntry", "Latest entry: {item.latestEntry"),
    ("'No dated entry loaded'", "'No dated entry yet'"),
    ("More than {item.skillsSummaryLimit} skills; load detail pages.", "Showing the first {item.skillsSummaryLimit} skills."),
    ("visit records loaded for this placement", "visit records"),
    ("<summary>Open student drill-down</summary>", "<summary>Student detail</summary>"),
    ("Logbook status totals (loaded summary):", "Logbook status totals:"),
    ("'Summary includes all records returned.' : `Summary is capped at ${item.logbookSummaryLimit} records; load all pages below to inspect more.`", "'All logbook entries are included.' : 'Showing the most recent entries.'"),
    ("'No dated entries loaded.'", "'No dated entries yet.'"),
    ("Logbook entries loaded for drill-down ({detail.logbooksLoaded})", "Logbook entries ({detail.logbooksLoaded})"),
    ("Skills loaded ({detail.skillsLoaded})", "Skills ({detail.skillsLoaded})"),
    ("At least 11 endorsement records exist for this skill; only 10 are shown in this view.", "Showing the first 10 endorsements for this skill."),
    ("'Load more logbook and skill records'", "'Load more entries'"),
    ("Additional pages are available. Each action loads the next bounded page for both logbooks and skills.", "More entries are available."),
    ("'Loading placement records' : hasMore ? 'No matches on this page' : 'No matching students'", "'Loading placements' : 'No placements found'"),
    ("'This bounded scan found no matching rows yet. Load the next server page to continue your filtered report.' : 'No institution-scoped placements match the selected filters.'", "'No matches on this page. Load more to continue.' : 'No placements match the selected filters.'"),
    ("'Load more matching placements'", "'Load more placements'"),
    ("Server paging continues within your institution; loaded records are not complete totals until all matching pages are exhausted.", "More placements are available."),
    ("visits associated with the currently loaded filtered placements; {visitPage?.hasMore ? 'additional institution visits are available on more pages.' : 'no further visits remain in the server query.'}", "visits for the placements shown."),
    ("title=\"No loaded visits for these placements\">Load more institution visits or adjust your placement filters.", "title=\"No visits recorded\">Visits logged for these placements will appear here."),
    ("'Load more visit history'", "'Load more visits'"),
    ("'Loading institution-scoped report coverage\u2026'", "'Loading report coverage\u2026'"),
    ("<span>Loaded placements</span>", "<span>Placements</span>"),
    ("Placement ID: {item.id} \u00b7 Host supervisor ID: {item.supervisorUid || '\u2014'}", "Host supervisor: {item.supervisorUid || '\u2014'}"),
])

sub('src/lib/coordinatorLogic.ts', [
    ("matching placements loaded after scanning ${input.scanned} institution placements${input.hasMore ? '; more matching results may be available\u2014load additional pages' : '; no further matching placements remain'}. Summary logbook data is limited to ${input.logbookLimit} entries per placement and skills to ${input.skillLimit} per student and ${input.endorsementLimit} endorsements per skill; additional logbook, skill, and endorsement pages can be loaded. Visits: ${input.visitLoaded} loaded${input.visitHasMore ? '; more visit records may be available' : '; no further visit records remain'}.",
     "placement${input.loaded === 1 ? '' : 's'} shown${input.hasMore ? ' (more available)' : ''}. Logbook entries are summarised up to ${input.logbookLimit} per placement, skills up to ${input.skillLimit} per student and endorsements up to ${input.endorsementLimit} per skill. Visits: ${input.visitLoaded}${input.visitHasMore ? ' (more available)' : ''}."),
])

sub('src/pages/AdminAuditCenter.tsx', [
    ("Search and export administrative activity using filters, pagination, and exact record counts. The underlying records are append-only in this interface; no edit or delete operations are available. Severity is not stored by the audit schema and is therefore not fabricated.",
     "Search and export administrative activity. Audit records are append-only and cannot be edited or deleted."),
])

sub('src/pages/AdminPage.tsx', [
    ("Headline statistics are loaded from authorized server responses. Complete collection search, sorting, pagination, and exact totals are available under Reports &amp; search.",
     "Headline figures come from live platform data. Full search, sorting and totals are available under Reports &amp; search."),
])

sub('src/pages/AdminEmailManagement.tsx', [
    ("`Showing ${activity.total} recent records of ${activity.totalAvailable ?? activity.total} total`", "`Showing ${activity.total} of ${activity.totalAvailable ?? activity.total} records`"),
    (" \u00b7 latest bounded window", ""),
    ("One-off, automated, and campaign delivery history will appear here with masked recipients.", "Delivery history for one-off, automated and campaign emails will appear here."),
])

sub('src/pages/AdminLogbookOversight.tsx', [
    ("matching placements in this scan window</h3><p className=\"muted small\">Showing {records.length} of {result.filteredTotal} matches \u00b7 {result.scanned} placements scanned \u00b7 {result.total} total placements</p>",
     "matching placements</h3><p className=\"muted small\">Showing {records.length} of {result.filteredTotal} matches</p>"),
    ("{result.scanCapReached ? 'More scan windows available' : 'Complete scan'}", "{result.scanCapReached ? 'More results available' : 'All results shown'}"),
])

sub('src/pages/SkillsPage.tsx', [
    ("Categories are open-ended so you can add a discipline or capability that fits your work.", "Add any discipline or capability that fits your work."),
])

sub('src/components/CvDocumentEditor.tsx', [
    ('<p className="eyebrow">Your direction</p>', '<p className="eyebrow">Profile</p>'),
    ("Write a short introduction tailored to the opportunities you want. Two to four sentences is usually enough.", "Two to four sentences describing the work you want and what you bring to it."),
])

sub('src/lib/siteSettings.ts', [
    ("toolsTitle: 'Tools for your attachment journey',", "toolsTitle: 'Tools for your attachment',"),
    ("toolsEyebrow: 'Prepare for the whole experience',", "toolsEyebrow: 'Placement tools',"),
    ("toolsDescription: 'Quick access to planning, progress, and career resources.',", "toolsDescription: 'Logbook, skills, CV Builder and report guidance.',"),
    ("eyebrow: 'Practical experience, within reach',", "eyebrow: 'Placements, industrial training and career support',"),
    ("title: 'Attachment that builds careers across Uganda.',", "title: 'Find an attachment. Track it. Finish it well.',"),
    ("description: 'Explore field attachment opportunities, find useful student resources, and make each week of practical experience count\u2014from Kampala to Gulu, Jinja to Mbarara.',",
     "description: 'InternshipNode lists reviewed placements from host organisations across Uganda, and gives students, hosts and institutions one place to manage applications, logbooks and supervision.',"),
    ("regionsEyebrow: 'Four regions, one starting point',", "regionsEyebrow: 'Where placements are listed',"),
    ("regionsDescription: 'Current published placement listings.',", "regionsDescription: 'Published placements by region.',"),
    ("eyebrow: 'Student and partner resources',", "eyebrow: 'Resources',"),
    ("title: 'Useful answers, templates, and connections',", "title: 'Guides, templates and contacts',"),
    ("description: 'Explore practical internship resources and published programme information. Contact and partnership enquiries are routed securely to the programme team.',",
     "description: 'Answers to common questions, templates you can adapt, and the right contact for support or partnership enquiries.',"),
    ("templatesEyebrow: 'Ready-to-use starting points',", "templatesEyebrow: 'Templates',"),
    ("templatesDescription: 'Expand a published template to read and adapt it for your situation.',", "templatesDescription: 'Open a template to read it and adapt it to your placement.',"),
    ("directoryEyebrow: 'Verified network',", "directoryEyebrow: 'Institutions',"),
    ("directoryDescription: 'Institutions that have been reviewed and verified by the InternshipNode programme team.',", "directoryDescription: 'Institutions reviewed and verified by the InternshipNode team.',"),
])
print('done')
