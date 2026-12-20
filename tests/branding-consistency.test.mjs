import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { test } from 'node:test';

const rootPath = new URL('../', import.meta.url).pathname;
const ignored = new Set(['.git', 'node_modules', 'dist', 'coverage']);
const forbiddenBrand = ['Internship', 'Nodes'].join('');

async function textFiles(directory) {
  const entries = await (await import('node:fs/promises')).readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    if (ignored.has(entry.name)) continue;
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await textFiles(path));
    else if (entry.isFile() && !entry.name.endsWith('.png') && !entry.name.endsWith('.jpg') && !entry.name.endsWith('.jpeg') && !entry.name.endsWith('.webp') && !entry.name.endsWith('.ico')) files.push(path);
  }
  return files;
}

test('the incorrect capitalized plural brand is absent from repository text', async () => {
  const files = await textFiles(rootPath);
  const matches = [];
  for (const file of files) {
    const content = await readFile(file, 'utf8');
    if (content.includes(forbiddenBrand)) matches.push(relative(rootPath, file));
  }
  assert.deepEqual(matches, [], `Remove the forbidden plural brand references from: ${matches.join(', ')}`);
});

test('the singular brand convention is centralized and technical identifiers remain lowercase', async () => {
  const branding = await readFile(new URL('../src/lib/branding.ts', import.meta.url), 'utf8');
  const packageJson = await readFile(new URL('../package.json', import.meta.url), 'utf8');
  assert.match(branding, /PRODUCT_BRAND_NAME\s*=\s*'InternshipNode'/);
  assert.match(branding, /normalizeBrandText/);
  assert.match(packageJson, /"name":\s*"internshipnodes-frontend"/);
});
