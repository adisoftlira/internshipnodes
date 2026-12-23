import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const api = fs.readFileSync('supabase/functions/app-api/index.ts', 'utf8');

function actionBlock(action, nextAction) {
  const match = api.match(new RegExp(`case '${action}':[\\s\\S]*?(?=case '${nextAction}':)`));
  assert.ok(match, `${action} handler should exist`);
  return match[0];
}

test('public organisation directory uses a server-side verified safe projection', () => {
  const block = actionBlock('getPublicOrganizations', 'getPublicOrganizationDetail');
  assert.match(block, /service\(\)\.from\('organizations'\)\.select\('id,name,type,industry,town,region,address,website,description'\)/);
  assert.match(block, /\.eq\('status', 'verified'\)/);
  assert.match(block, /\.eq\('status', 'published'\)/);
  assert.match(block, /verified: true/);
  assert.match(block, /industry\.ilike/);
  assert.doesNotMatch(block, /contact_email|official_phone|created_by|verification_note/);
  assert.doesNotMatch(block, /from\('public_organizations'\)/);
});

test('public institution directory uses a server-side verified safe projection', () => {
  const block = actionBlock('getPublicInstitutions', 'getPublicInsights');
  assert.match(block, /db\.from\('institutions'\)\.select\('id,name,type,industry,town,region,address,website,description'\)/);
  assert.match(block, /\.eq\('status', 'verified'\)/);
  assert.match(block, /db\.from\('internship_listings'\)[\s\S]*?\.eq\('status', 'published'\)/);
  assert.match(block, /verified: true/);
  assert.doesNotMatch(block, /contact_email|official_email|official_phone|created_by|verification_note/);
  assert.doesNotMatch(block, /from\('public_institutions'\)/);
});

test('directory media remains server-resolved and never exposes storage object keys', () => {
  for (const action of ['getPublicOrganizations', 'getPublicInstitutions']) {
    const block = action === 'getPublicOrganizations'
      ? actionBlock(action, 'getPublicOrganizationDetail')
      : actionBlock(action, 'getPublicInsights');
    assert.match(block, /signedDownloadUrl/);
    assert.doesNotMatch(block, /object_key[^\n]*records|records[^\n]*object_key/);
  }
});
