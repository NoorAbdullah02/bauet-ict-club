// Weekly automatic backup (run by GitHub Actions): writes one JSON file per table into the folder given as argument.
// It fails loudly when it finds no tables, because that means the address points at the wrong (empty) database.
const fs = require('fs');
const path = require('path');
const pool = require('../config/db');
const { dump, SKIP } = require('../utils/backupData');

// An incomplete dump still looks successful: dump() skips a table it cannot read, and a database that lost most
// of its tables can still have a few rows somewhere. Both would replace the newest good release with a partial one.
// Table -> the fewest rows a real club database has in it.
const MIN_ROWS = { admins: 1, members: 1, settings: 1 };
(async () => {
  const dir = process.argv[2] || 'backup';
  fs.mkdirSync(dir, { recursive: true });
  // where are we? (never prints the password)
  const where = (await pool.query("SELECT current_database() AS db, current_schema() AS schema, (SELECT COUNT(*) FROM information_schema.tables WHERE table_type = 'BASE TABLE' AND table_schema NOT IN ('pg_catalog', 'information_schema')) AS tables")).rows[0];
  let host = '';
  try { host = new URL(process.env.DATABASE_URL).hostname; } catch { /* not a URL */ }
  console.log(`Connected to database "${where.db}" on ${host || 'unknown host'} (schema ${where.schema}, ${where.tables} tables in all schemas)`);
  const entries = await dump();
  const tables = entries.filter((e) => e.count != null);
  if (!tables.length) {
    console.error('Backup failed: this database has no tables in the "public" schema. BACKUP_DATABASE_URL must be the SAME connection string as DATABASE_URL on Render (same database name and branch).');
    process.exit(1);
  }
  const rows = tables.reduce((n, e) => n + e.count, 0);
  // A schema with every table empty is almost always the wrong database (or a wrong branch): a backup of it
  // would quietly replace the newest good release, so fail instead of saving an empty dump.
  if (!rows) {
    console.error(`Backup failed: all ${tables.length} tables in this database are empty, so BACKUP_DATABASE_URL is probably the wrong database. Copy the exact DATABASE_URL from Render -> Environment and save the secret again.`);
    process.exit(1);
  }
  const counts = new Map(tables.map((e) => [e.name.replace(/\.json$/, ''), e.count]));
  const expected = (await pool.query("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'")).rows.map((r) => r.table_name).filter((t) => !SKIP.has(t));
  const missing = expected.filter((t) => !counts.has(t));
  if (missing.length) {
    console.error(`Backup failed: ${missing.join(', ')} ${missing.length === 1 ? 'is' : 'are'} in the database but not in the dump, so this backup would be incomplete. The newest good release was kept: run the backup again, and if it keeps happening that table cannot be read.`);
    process.exit(1);
  }
  const thin = Object.entries(MIN_ROWS).filter(([t, min]) => counts.get(t) < min);
  if (thin.length) {
    console.error(`Backup failed: ${thin.map(([t, min]) => `${t} has ${counts.get(t)} rows (at least ${min} expected)`).join(', ')}, so the dump looks incomplete (or points at the wrong database). The newest good release was kept.`);
    process.exit(1);
  }
  for (const e of entries) fs.writeFileSync(path.join(dir, e.name), e.data);
  console.log(`Backed up ${tables.length} tables, ${rows} rows: ${tables.map((e) => `${e.name.replace('.json', '')}(${e.count})`).join(', ')}`);
  process.exit(0);
})().catch((e) => { console.error('Backup failed:', e.message); process.exit(1); });
