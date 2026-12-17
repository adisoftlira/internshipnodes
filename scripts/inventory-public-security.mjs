#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const migrationDir = path.join(root, 'supabase', 'migrations');
const files = fs.readdirSync(migrationDir).filter((name) => name.endsWith('.sql')).sort();
const sqlByFile = files.map((name) => ({ name, sql: fs.readFileSync(path.join(migrationDir, name), 'utf8') }));
const allSql = sqlByFile.map(({ sql }) => sql).join('\n');
const sec002 = sqlByFile.find(({ name }) => name.includes('sec_002_least_privilege_grants'));

const tables = [...allSql.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?public\.([a-z0-9_]+)/gi)]
  .map((match) => match[1]);
const views = [...allSql.matchAll(/create\s+(?:or\s+replace\s+)?view\s+public\.([a-z0-9_]+)/gi)]
  .map((match) => match[1]);
const policies = [...allSql.matchAll(/create\s+policy\s+([a-z0-9_]+)\s+on\s+public\.([a-z0-9_]+)\s+for\s+(select|insert|update|delete)/gi)]
  .map(([, policy, table, operation]) => ({ policy, table, operation: operation.toLowerCase() }));

const sec002Sql = sec002?.sql ?? '';
const postSec002Sql = sqlByFile.filter(({ name }) => name >= (sec002?.name ?? '99999999999999')).map(({ sql }) => sql).join('\n');
const historicalBroadAuthenticatedDml = allSql.match(/grant\s+(?:all\s+privileges|select\s*,\s*insert\s*,\s*update\s*,\s*delete|insert\s*,\s*update\s*,\s*delete|select\s*,\s*update\s*,\s*delete)\s+on\s+all\s+tables\s+in\s+schema\s+public\s+to\s+authenticated/gi) ?? [];
const broadAuthenticatedDml = postSec002Sql.match(/grant\s+(?:all\s+privileges|select\s*,\s*insert\s*,\s*update\s*,\s*delete|insert\s*,\s*update\s*,\s*delete|select\s*,\s*update\s*,\s*delete)\s+on\s+all\s+tables\s+in\s+schema\s+public\s+to\s+authenticated/gi) ?? [];
const unsafeDefaults = postSec002Sql.match(/alter\s+default\s+privileges[^;]*grant\s+(?:all|select\s*,\s*insert\s*,\s*update\s*,\s*delete)[^;]*to\s+(?:anon|authenticated)/gi) ?? [];
const errors = [];
if (!sec002) errors.push('SEC-002 migration is missing.');
if (broadAuthenticatedDml.length) errors.push(`Broad authenticated table grant found: ${broadAuthenticatedDml.join(' | ')}`);
if (unsafeDefaults.length) errors.push(`Unsafe authenticated default privilege found: ${unsafeDefaults.join(' | ')}`);
if (!/revoke\s+all\s+privileges\s+on\s+all\s+tables\s+in\s+schema\s+public\s+from\s+anon\s*,\s*authenticated/i.test(sec002Sql)) errors.push('SEC-002 must revoke inherited table privileges for both API roles.');
if (!/alter\s+default\s+privileges\s+in\s+schema\s+public\s+revoke\s+all\s+on\s+tables\s+from\s+anon\s*,\s*authenticated/i.test(sec002Sql)) errors.push('SEC-002 must close future table defaults for both API roles.');
if (!/revoke\s+all\s+privileges\s+on\s+all\s+sequences\s+in\s+schema\s+public\s+from\s+anon\s*,\s*authenticated/i.test(sec002Sql)) errors.push('SEC-002 must close inherited sequence privileges.');

const inventory = {
  generatedAt: new Date().toISOString(),
  migrationFiles: files,
  publicTables: [...new Set(tables)].sort(),
  publicViews: [...new Set(views)].sort(),
  rlsPolicies: policies,
  securityMigration: sec002?.name ?? null,
  historicalBroadAuthenticatedDml: historicalBroadAuthenticatedDml.length,
  broadAuthenticatedDml: broadAuthenticatedDml.length,
  unsafeDefaultPrivileges: unsafeDefaults.length,
  errors,
};
console.log(JSON.stringify(inventory, null, 2));
if (errors.length) process.exitCode = 1;
