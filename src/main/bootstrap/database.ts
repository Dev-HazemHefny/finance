/**
 * Database bootstrap.
 * Opens the SQLite database and applies pending migrations at application startup.
 * Never overwrites an existing production database.
 */

import { openDatabase, closeDatabase, getDatabasePath } from '@main/core/database/connection';
import { runMigrations, migrationsAreCurrent } from '@main/core/database/migrationRunner';
import { seedFoundation } from './seed';

let initialized = false;

/**
 * Initialize the database connection and run migrations.
 * Safe to call multiple times; subsequent calls are no-ops.
 */
export function bootstrapDatabase(): void {
  if (initialized) {
    return;
  }

  try {
    const db = openDatabase();
    runMigrations(db);
    seedFoundation(db);

    if (!migrationsAreCurrent(db)) {
      throw new Error('Database migrations are not fully applied after bootstrap.');
    }

    initialized = true;
  } catch (error) {
    closeDatabase();
    throw new Error(
      `Failed to bootstrap database: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/**
 * Shutdown the database connection.
 */
export function shutdownDatabase(): void {
  closeDatabase();
  initialized = false;
}

export default { bootstrapDatabase, shutdownDatabase, getDatabasePath };
