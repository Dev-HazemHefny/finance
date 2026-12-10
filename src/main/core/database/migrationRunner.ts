import fs from 'node:fs';
import path from 'node:path';
import type Database from 'better-sqlite3';

export function runMigrations(db: Database.Database, directory: string): string[] {
  const files = fs.readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.sql'))
    .map((entry) => entry.name)
    .sort();
  if (files[0] !== '0001__initial_schema.sql' ||
      files.some((name) => !/^\d{4}__[a-z0-9_]+\.sql$/.test(name)) ||
      new Set(files.map((name) => name.slice(0, 4))).size !== files.length) {
    throw new Error('Invalid or missing SQLite migration files.');
  }

  return db.transaction(() => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        filename TEXT PRIMARY KEY NOT NULL,
        applied_at TEXT NOT NULL
      )
    `);
    const applied = db.prepare<[], { filename: string }>(
      'SELECT filename FROM schema_migrations ORDER BY filename',
    ).all();
    if (applied.some(({ filename }, index) => filename !== files[index])) {
      throw new Error('SQLite migration history does not match this application version.');
    }

    const pending = files.slice(applied.length);
    const insert = db.prepare('INSERT INTO schema_migrations (filename, applied_at) VALUES (?, ?)');
    for (const filename of pending) {
      db.exec(fs.readFileSync(path.join(directory, filename), 'utf8'));
      insert.run(filename, new Date().toISOString());
    }
    return pending;
  }).immediate();
}
