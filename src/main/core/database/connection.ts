import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';

let connection: Database.Database | undefined;

export function getDatabasePath(): string {
  return path.join(app.getPath('userData'), 'db', 'accounting.sqlite');
}

export function openDatabase(filePath = getDatabasePath()): Database.Database {
  if (connection) {
    if (connection.name !== filePath) throw new Error('Another SQLite database is already open.');
    return connection;
  }

  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const db = new Database(filePath, { timeout: 5000 });
  try {
    if (db.pragma('journal_mode = WAL', { simple: true }) !== 'wal') {
      throw new Error('Could not enable WAL for the accounting database.');
    }
    db.pragma('foreign_keys = ON');
    db.pragma('recursive_triggers = ON');
    db.pragma('synchronous = FULL');
    connection = db;
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

export function getDatabase(): Database.Database {
  if (!connection) throw new Error('The accounting database is closed.');
  return connection;
}

export function closeDatabase(): void {
  connection?.close();
  connection = undefined;
}
