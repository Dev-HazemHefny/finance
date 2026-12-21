import type Database from 'better-sqlite3';
import type { AccountingTransactions } from '../application/accountingPorts';

export class SqliteAccountingTransactions implements AccountingTransactions {
  constructor(private readonly db: Database.Database) {}

  read<T>(operation: () => T): T {
    return this.db.transaction(operation)();
  }

  write<T>(operation: () => T): T {
    return this.db.transaction(operation).immediate();
  }
}
