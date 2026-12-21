import path from 'node:path';
import { parentPort, workerData } from 'node:worker_threads';
import Database from 'better-sqlite3';
import { scanAccountingIntegrity } from './sqliteAccountingIntegrity';

const filename: unknown = workerData;
if (!parentPort || typeof filename !== 'string' || !path.isAbsolute(filename)) {
  throw new Error('Invalid integrity scanner configuration.');
}

const database = new Database(filename, { readonly: true, fileMustExist: true, timeout: 5000 });
try {
  database.pragma('foreign_keys = ON');
  database.pragma('query_only = ON');
  parentPort.postMessage(scanAccountingIntegrity(database));
} finally {
  database.close();
  parentPort.close();
}
