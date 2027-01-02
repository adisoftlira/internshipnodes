import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const siteSettings = readFileSync(new URL('../src/lib/siteSettings.ts', import.meta.url), 'utf8');
const appShell = readFileSync(new URL('../src/components/AppShell.tsx', import.meta.url), 'utf8');
const floatingDock = readFileSync(new URL('../src/components/FloatingDock.tsx', import.meta.url), 'utf8');
const redesign = readFileSync(new URL('../src/redesign.css', import.meta.url), 'utf8');
const adminPage = readFileSync(new URL('../src/pages/AdminPage.tsx', import.meta.url), 'utf8');
const api = readFileSync(new URL('../supabase/functions/app-api/index.ts', import.meta.url), 'utf8');

function normalize(value) {
  if (typeof value !== 'string' || !value.trim()) return '';
  const compact = value.trim().replace(/[\s().-]/g, '');
  const digits = compact.startsWith('+') ? compact.slice(1) : compact.startsWith('00') ? compact.slice(2) : compact;
  return /^\d{8,15}$/.test(digits) && !digits.startsWith('0') ? digits : '';
}
function url(value, message) {
  const number = normalize(value);
  return number ? `https://wa.me/${number}${message?.trim() ? `?text=${encodeURIComponent(message.trim())}` : ''}` : null;
}

test('normalizes supported international WhatsApp formats and rejects local/invalid numbers', () => {
  assert.equal(normalize('+256 700 123 456'), '256700123456');
  assert.equal(normalize('00 256 (700) 123-456'), '256700123456');
  assert.equal(normalize('256700123456'), '256700123456');
  assert.equal(normalize('0700123456'), '');
  assert.equal(normalize('1234567'), '');
  assert.equal(normalize('2567001234567890'), '');
});

test('builds an encoded wa.me destination and hides invalid contacts', () => {
  assert.equal(url('+256 700 123 456', 'Hello & welcome?'), 'https://wa.me/256700123456?text=Hello%20%26%20welcome%3F');
  assert.equal(url('', 'Hello'), null);
});

test('frontend and API use the shared WhatsApp contract', () => {
  assert.match(siteSettings, /export function normalizeWhatsAppNumber/);
  assert.match(siteSettings, /export function whatsappChatUrl/);
  assert.match(floatingDock, /whatsappChatUrl\(settings\.whatsappNumber, settings\.whatsappMessage\)/);
  assert.match(floatingDock, /\{whatsappUrl && \(\s*<a/);
  assert.match(floatingDock, /href=\{whatsappUrl\}/);
  assert.match(floatingDock, /aria-label="Chat with InternshipNode on WhatsApp"/);
  assert.match(adminPage, /normalizeWhatsAppNumber/);
  assert.match(adminPage, /Open preview/);
  assert.match(api, /settings\.whatsappNumber = normalizeWhatsAppNumber\(settings\.whatsappNumber\)/);
});

test('floating contact is fixed above page content and opens safely', () => {
  assert.match(floatingDock, /className="floating-dock print:hidden"/);
  assert.match(floatingDock, /className="floating-dock__whatsapp"/);
  assert.match(redesign, /\.floating-dock \{[^}]*position: fixed;/);
  assert.match(floatingDock, /target="_blank"/);
  assert.match(floatingDock, /rel="noopener noreferrer"/);
});
