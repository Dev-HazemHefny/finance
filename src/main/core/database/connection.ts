/**
 * SQLite database connection management.
 *
 * The database lives under Electron's userData directory (never inside the
 * application installation directory). Every connection enables:
 *   - Foreign key enforcement
 *   - WAL journal mode
 *   - A suitable busy timeout
 *
 * A single shared connection is used for the lifetime of the application.
 * All financial posting operations run inside explicit SQLite transactions.
 */

import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import { app } from 'electron';

export interface DatabaseConnection {
  db: Database.Database;
}

let connection: DatabaseConnection | null = null;

/**
 * Resolve the production database file path under userData.
 */
export function getDatabasePath(): string {
  const userData = app.getPath('userData');
  const dir = path.join(userData, 'db');
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, 'accounting.sqlite');
}

/**
 * Open (or create) the SQLite database and apply base pragmas.
 * Never overwrites an existing production database.
 */
export function openDatabase(dbPath?: string): Database.Database {
  if (connection) {
    return connection.db;
  }

  const filePath = dbPath ?? getDatabasePath();
  const isNew = !fs.existsSync(filePath);

  const db = new Database(filePath);

  // Safety pragmas for every connection.
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  db.pragma('synchronous = NORMAL');

  // Register the connection singleton.
  connection = { db };

  if (isNew) {
    // New database: nothing to migrate here; migrations run via runMigrations.
  }

  return db;
}

/**
 * Get the already-opened database. Throws if not initialized.
 */
export function getDatabase(): Database.Database {
  if (!connection) {
    throw new Error('Database connection has not been initialized. Call openDatabase() first.');
  }
  return connection.db;
}

/**
 * Close the database connection (used during restore/shutdown).
 */
export function closeDatabase(): void {
  if (connection) {
    try {
      connection.db.close();
    } catch {
      // Ignore close errors during shutdown.
    }
    connection = null;
  }
}

export default { openDatabase, getDatabase, closeDatabase, getDatabasePath };
