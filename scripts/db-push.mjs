import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = process.cwd();
const WIN_BIN = resolve(ROOT, 'node_modules/@supabase/cli-windows-x64/bin/supabase.exe');
const CLI = existsSync(WIN_BIN) ? WIN_BIN : 'supabase';
const MIGRATIONS_DIR = resolve(ROOT, 'supabase/migrations');

function runQuery(args) {
  return execFileSync(CLI, ['db', 'query', '--remote', ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function escapeSqlLiteral(val) {
  return `'${String(val).replaceAll("'", "''")}'`;
}

function main() {
  runQuery([
    '--yes',
    `CREATE SCHEMA IF NOT EXISTS supabase_migrations;
     CREATE TABLE IF NOT EXISTS supabase_migrations.schema_migrations (
       version text PRIMARY KEY,
       statements text[],
       name text
     );`,
  ]);

  const appliedRaw = runQuery([
    '--read-only',
    '--output', 'json',
    'SELECT version FROM supabase_migrations.schema_migrations ORDER BY version;',
  ]);
  const appliedJson = JSON.parse(appliedRaw);
  const applied = new Set((appliedJson.rows ?? []).map((r) => String(r.version)));

  const files = readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  let newlyApplied = 0;
  for (const file of files) {
    const version = file.split('_')[0];
    const name = file.replace(/\.sql$/, '').slice(version.length + 1);
    if (applied.has(version)) {
      console.log(`Skipping already-applied migration ${file}`);
      continue;
    }

    const fullPath = resolve(MIGRATIONS_DIR, file);
    console.log(`Applying migration ${file}...`);
    runQuery(['--file', fullPath, '--yes']);
    runQuery([
      '--yes',
      `INSERT INTO supabase_migrations.schema_migrations (version, name)
       VALUES (${escapeSqlLiteral(version)}, ${escapeSqlLiteral(name)})
       ON CONFLICT (version) DO NOTHING;`,
    ]);
    newlyApplied += 1;
    console.log(`Applied ${file}`);
  }

  console.log(`Database up to date. Newly applied: ${newlyApplied}, total migrations: ${files.length}.`);
}

try {
  main();
} catch (err) {
  console.error('Migration push failed:', err?.stderr || err?.message || err);
  process.exit(1);
}
