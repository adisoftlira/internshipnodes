import re, pathlib

def edit(path, fn):
    p = pathlib.Path(path)
    s = p.read_text()
    n = fn(s)
    if n != s:
        p.write_text(n)
        print('updated', path)
    else:
        print('unchanged', path)

def home(s):
    s = re.sub(r'Find your next placement\. Search current opportunities, prepare a\s+CV, and keep your learning progress together\.',
        'Search published placements, build a CV and track applications and logbook progress from one account.', s)
    s = re.sub(r'Offer meaningful experience\. Explore the public host directory or\s+learn how a verified organisation can support learners\.',
        'Submit placement requests for review, supervise interns and sign off logbook entries.', s)
    s = re.sub(r'Coordinate with confidence\. Browse public institution profiles and\s+explore placement coordination workflows\.',
        'Monitor institution-scoped placements, logbook submissions and student progress.', s)
    return s

def resources(s):
    s = s.replace('title="Prepare for your next step."', 'title="Career resources"')
    s = s.replace('description="Explore self-service career resources and ask the programme team about current support options."',
        'description="Self-service guides, templates and the CV Builder, plus contact details for the programme team."')
    s = s.replace('<p className="leading-relaxed text-muted-foreground">Use the CV Builder, placement listings, and published templates to prepare your next application.</p>',
        '<p className="leading-relaxed text-muted-foreground">Use the CV Builder, published placement listings and templates when preparing an application.</p>')
    return s

def support(s):
    return s.replace("title: 'Prepare for your next opportunity.',", "title: 'Career support',")

def auth(s):
    return s.replace("['Students', 'Build one profile and CV, apply to verified placements and track every application in one place.'],",
        "['Students', 'Keep one profile and CV, apply to verified placements and track each application.'],")

def dash(s):
    return s.replace('description="Your private records, actions, and placement progress in one place."',
        'description="Your records, pending actions and placement progress."')

def logbook(s):
    return s.replace("'Record daily work, attendance, weekly reflection, evidence, and supervisor-ready submissions in one place.'",
        "'Record daily work, attendance, weekly reflection and evidence, then submit to your supervisor.'")

def settings(s):
    return s.replace("description: 'Keep weekly learning and tasks in one place.'",
        "description: 'Record weekly learning, tasks and supervisor sign-off.'")

def shell(s):
    s = s.replace("import { notifications, ADAPTER } from '../api/client'", "import { notifications } from '../api/client'")
    block = """          {!collapsed && (
            <p className="px-2 font-mono text-[10px] leading-relaxed text-subtle">
              API: {ADAPTER.name}
              <br />
              {ADAPTER.connected ? 'Connected' : 'Not connected'}
            </p>
          )}
"""
    return s.replace(block, '')

def coord_logic(s):
    add = """export function coordinatorCoverageSummary(input: {
  loaded: number;
  hasMore: boolean;
  visitLoaded: number;
  visitHasMore: boolean;
}): string {
  if (input.loaded === 0) return 'No placements found for the current filters.';
  const placements = `${input.loaded} placement${input.loaded === 1 ? '' : 's'} shown${input.hasMore ? ' (more available)' : ''}`;
  const visits = input.visitLoaded === 0 ? 'no visit records' : `${input.visitLoaded} visit record${input.visitLoaded === 1 ? '' : 's'}${input.visitHasMore ? ' (more available)' : ''}`;
  return `${placements} \u00b7 ${visits}.`;
}

"""
    if 'coordinatorCoverageSummary' in s:
        return s
    return s.replace('export function selectCoordinatorPage', add + 'export function selectCoordinatorPage', 1)

def coord_page(s):
    s = s.replace("import { canOpenCoordinatorDashboard, coordinatorReportCoverage } from '../lib/coordinatorLogic';",
        "import { canOpenCoordinatorDashboard, coordinatorCoverageSummary, coordinatorReportCoverage } from '../lib/coordinatorLogic';")
    s = s.replace("const coverage = workspace ? coordinatorReportCoverage({",
        "const coverage = workspace ? coordinatorCoverageSummary({ loaded: placements.length, hasMore, visitLoaded: visibleVisits.length, visitHasMore: visitPage?.hasMore ?? false }) : 'Loading placements\u2026';\n  const coverageDetail = workspace ? coordinatorReportCoverage({")
    s = s.replace("['Institution report coverage', coverage],", "['Institution report coverage', coverageDetail],")
    return s

def pkg(s):
    if 'test:admin-dashboard-routing' not in s:
        s = s.replace('"test:brevo": "node --test tests/brevo-email-delivery.test.mjs",',
            '"test:brevo": "node --test tests/brevo-email-delivery.test.mjs",\n    "test:admin-dashboard-routing": "node --test tests/admin-dashboard-routing.test.mjs",')
        s = s.replace('pnpm test:security-bundle"', 'pnpm test:security-bundle && pnpm test:admin-dashboard-routing"')
    return s

edit('src/pages/HomePage.tsx', home)
edit('src/pages/ResourcesPage.tsx', resources)
edit('src/pages/PublicSupportPages.tsx', support)
edit('src/components/auth/AuthLayout.tsx', auth)
edit('src/pages/DashboardPage.tsx', dash)
edit('src/pages/ConnectedLogbook.tsx', logbook)
edit('src/lib/siteSettings.ts', settings)
edit('src/admin-dashboard/components/shell.tsx', shell)
edit('src/lib/coordinatorLogic.ts', coord_logic)
edit('src/pages/CoordinatorDashboardPage.tsx', coord_page)
edit('package.json', pkg)

TEST = r'''import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = 'src/admin-dashboard';
const files = [];
(function walk(dir) {
  for (const entry of fs.readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (fs.statSync(full).isDirectory()) walk(full);
    else if (/\.(tsx?|ts)$/.test(entry)) files.push(full);
  }
})(root);

const sources = files.map((f) => ({ file: f, text: fs.readFileSync(f, 'utf8') }));

test('admin dashboard internal links are all mounted under /admin', () => {
  const offenders = [];
  for (const { file, text } of sources) {
    const patterns = [
      /(?:to|href)="\/(?!admin)[^"]*"/g,
      /(?:to|href)=\{\s*`\/(?!admin)[^`]*`\s*\}/g,
      /navigate\(\s*['"`]\/(?!admin)/g,
      /href:\s*['"`]\/(?!admin)/g,
    ];
    for (const re of patterns) {
      for (const m of text.matchAll(re)) offenders.push(`${file}: ${m[0]}`);
    }
  }
  assert.deepEqual(offenders, [], `root-relative admin links found:\n${offenders.join('\n')}`);
});

test('every sidebar nav destination has a matching route in AdminDashboardApp', () => {
  const nav = fs.readFileSync(path.join(root, 'nav.ts'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'AdminDashboardApp.tsx'), 'utf8');
  const hrefs = [...nav.matchAll(/href:\s*'([^']+)'/g)].map((m) => m[1]);
  assert.ok(hrefs.length >= 15, 'expected the full navigation inventory');
  for (const href of hrefs) {
    const rel = href.replace(/^\/admin\/?/, '');
    if (rel === '') {
      assert.match(app, /<Route index /, 'index route for /admin is missing');
    } else {
      assert.match(app, new RegExp(`path="${rel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`), `missing route for ${href}`);
    }
  }
});

test('admin dashboard has no demo seed or in-memory adapter in production code', () => {
  for (const { file, text } of sources) {
    assert.doesNotMatch(text, /from ['"].*api\/seed['"]/, `${file} imports the demo seed`);
    assert.doesNotMatch(text, /InMemory|in-memory adapter/i, `${file} references an in-memory adapter`);
  }
});
'''
pathlib.Path('tests/admin-dashboard-routing.test.mjs').write_text(TEST)
print('wrote routing test')
