import test from 'node:test';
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
