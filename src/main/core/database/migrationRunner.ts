/**
 * Database migration runner.
 *
 * Migrations are SQL files in the /migrations directory, named
 * <timestamp>__<description>.sql and applied in lexicographic order.
 * A schema_migrations table records which migrations have been applied so
 * each migration runs at most once. All migrations run inside a transaction.
 */

import fs from 'fs';
import path from 'path';
import type Database from 'better-sqlite3';
import { getDatabase } from './connection';

const MIGRATIONS_DIR_CANDIDATES = [
  path.resolve(process.cwd(), 'migrations'),
  path.resolve(__dirname, '../../../../../migrations'),
];
const MIGRATIONS_DIR =
  MIGRATIONS_DIR_CANDIDATES.find((candidate) => fs.existsSync(candidate)) ??
  MIGRATIONS_DIR_CANDIDATES[0];

export interface MigrationRecord {
  filename: string;
  appliedAt: string;
}

/**
 * Ensure the schema_migrations table exists.
 */
function ensureMigrationsTable(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      filename TEXT PRIMARY KEY NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);
}

/**
 * Get the list of already-applied migration filenames.
 */
function getAppliedMigrations(db: Database.Database): Set<string> {
  const rows = db
    .prepare('SELECT filename FROM schema_migrations ORDER BY filename')
    .all() as Array<{ filename: string }>;
  return new Set(rows.map((r) => r.filename));
}

/**
 * List migration SQL files in the migrations directory, sorted by name.
 */
function listMigrationFiles(): string[] {
  if (!fs.existsSync(MIGRATIONS_DIR)) {
    return [];
  }
  return fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort();
}

/**
 * Run all pending migrations. Returns the list of applied migrations.
 */
export function runMigrations(db?: Database.Database): MigrationRecord[] {
  const database = db ?? getDatabase();
  ensureMigrationsTable(database);

  const applied = getAppliedMigrations(database);
  const files = listMigrationFiles();
  const appliedRecords: MigrationRecord[] = [];

  const now = new Date().toISOString();

  const insertMigration = database.prepare(
    'INSERT INTO schema_migrations (filename, applied_at) VALUES (?, ?)',
  );

  const transaction = database.transaction(() => {
    for (const file of files) {
      if (applied.has(file)) {
        continue;
      }
      const filePath = path.join(MIGRATIONS_DIR, file);
      const sql = fs.readFileSync(filePath, 'utf8');
      database.exec(sql);
      insertMigration.run(file, now);
      appliedRecords.push({ filename: file, appliedAt: now });
    }
  });

  transaction();
  return appliedRecords;
}

/**
 * Check whether all migration files have been applied.
 */
export function migrationsAreCurrent(db?: Database.Database): boolean {
  const database = db ?? getDatabase();
  ensureMigrationsTable(database);
  const applied = getAppliedMigrations(database);
  const files = listMigrationFiles();
  return files.every((f) => applied.has(f));
}

export default { runMigrations, migrationsAreCurrent };
