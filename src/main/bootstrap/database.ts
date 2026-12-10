import path from 'node:path';
import { app } from 'electron';
import { openDatabase, closeDatabase } from '../core/database/connection';
import { runMigrations } from '../core/database/migrationRunner';
import { seedFoundation } from './seed';

export function bootstrapDatabase(): void {
  const migrations = path.join(app.isPackaged ? process.resourcesPath : app.getAppPath(), 'migrations');
  const db = openDatabase();
  try {
    runMigrations(db, migrations);
    seedFoundation(db);
  } catch (error) {
    closeDatabase();
    throw error;
  }
}

export function shutdownDatabase(): void {
  closeDatabase();
}
