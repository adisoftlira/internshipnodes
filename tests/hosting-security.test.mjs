import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const firebase = JSON.parse(await readFile(new URL('firebase.json', root), 'utf8'));
const securityTxt = await readFile(new URL('public/.well-known/security.txt', root), 'utf8');
const api = await readFile(new URL('supabase/functions/app-api/index.ts', root), 'utf8');
const frontend = await Promise.all((await readdir(new URL('../src/pages/', import.meta.url))).filter((file) => file.endsWith('.tsx')).map((file) => readFile(new URL(`../src/pages/${file}`, import.meta.url), 'utf8')));
const indexHtml = await readFile(new URL('index.html', root), 'utf8');
const tawkBootstrap = await readFile(new URL('public/tawk-widget.js', root), 'utf8');
const siteLogo = await readFile(new URL('../public/PolishedInternshipNodeMonogramLogo.png', import.meta.url));

async function readSourceTree(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const contents = await Promise.all(entries.map(async (entry) => {
    if (entry.isDirectory()) return readSourceTree(new URL(`${entry.name}/`, directory));
    if (!/\.(tsx?|jsx?)$/.test(entry.name)) return [];
    return [await readFile(new URL(entry.name, directory), 'utf8')];
  }));
  return contents.flat();
}

const sourceTree = await readSourceTree(new URL('../src/', import.meta.url));

const headers = firebase.hosting.headers.flatMap((entry) => entry.headers);
const header = (name) => headers.find((entry) => entry.key.toLowerCase() === name.toLowerCase())?.value;

test('the browser tab uses the existing site monogram as its icon', () => {
  assert.match(indexHtml, /<link rel="icon" type="image\/png" href="\/PolishedInternshipNodeMonogramLogo\.png"\s*\/>/);
  assert.deepEqual([...siteLogo.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
});

test('the global Tawk.to widget embed is included exactly once', () => {
  assert.equal(tawkBootstrap.split('https://embed.tawk.to/6b22978e0181e9440f6cd94f/1k9vi01ul').length - 1, 1);
  assert.match(tawkBootstrap, /Tawk_API\.onLoad=function\(\)\{[\s\S]*Tawk_API\.showWidget\(\)/);
  assert.match(indexHtml, /<script type="text\/javascript" src="\/tawk-widget\.js"><\/script>/);
  assert.match(indexHtml, /<!--Start of Tawk\.to Script-->/);
  assert.match(indexHtml, /<!--End of Tawk\.to Script-->/);
});

test('Firebase Hosting enforces the reviewed production security headers', () => {
  const csp = header('Content-Security-Policy') ?? '';
  assert.equal(csp.includes("default-src 'self'"), true);
  assert.equal(csp.includes('https://fonts.googleapis.com'), true);
  assert.equal(csp.includes('https://fonts.gstatic.com'), true);
  assert.equal(csp.includes('https://stgxmbocnxpchndpdutr.supabase.co'), true);
  assert.equal(csp.includes('https://embed.tawk.to'), true);
  assert.equal(csp.includes('https://*.tawk.to'), true);
  assert.match(csp, /connect-src[^;]*https:\/\/va\.tawk\.to/);
  assert.match(csp, /connect-src[^;]*https:\/\/\*\.r2\.cloudflarestorage\.com/);
  assert.match(csp, /img-src[^;]*https:\/\/\*\.r2\.cloudflarestorage\.com/);
  assert.doesNotMatch(csp, /'unsafe-inline'|'unsafe-eval'/);
  assert.doesNotMatch(csp, /script-src[^;]*\beval\b/);
  assert.equal(frontend.some((source) => /style=\{\{/.test(source)), false);
  assert.equal(sourceTree.some((source) => /style=\{\{/.test(source)), false);
  assert.equal(sourceTree.some((source) => /from ['"]sonner['"]/.test(source)), false);
  assert.equal(header('X-Frame-Options'), 'DENY');
  assert.equal(header('X-Content-Type-Options'), 'nosniff');
  assert.equal(header('Referrer-Policy'), 'strict-origin-when-cross-origin');
  assert.match(header('Permissions-Policy'), /camera=\(\)/);
  assert.equal(header('Cross-Origin-Opener-Policy'), 'same-origin-allow-popups');
  assert.match(header('Strict-Transport-Security'), /max-age=31536000/);
});

test('security.txt is a real disclosure file with a functional reporting route', () => {
  assert.match(securityTxt, /^Contact: https:\/\/aditernship\.web\.app\/contact$/m);
  assert.match(securityTxt, /^Policy: https:\/\/aditernship\.web\.app\/privacy$/m);
  assert.match(securityTxt, /^Canonical: https:\/\/aditernship\.web\.app\/\.well-known\/security\.txt$/m);
  assert.match(securityTxt, /^Expires: /m);
});

test('the API never emits wildcard CORS and includes the production origin in defaults', () => {
  assert.match(api, /https:\/\/aditernship\.web\.app/);
  assert.doesNotMatch(api, /origin \|\| '\*'/);
  assert.match(api, /if \(origin && allowed\.has\(origin\)\) headers\.set\('access-control-allow-origin', origin\)/);
});
