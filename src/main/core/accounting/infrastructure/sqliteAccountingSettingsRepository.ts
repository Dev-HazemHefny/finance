import type Database from 'better-sqlite3';
import type { AccountingSettingsRepository } from '../application/accountingSettingsService';

export class SqliteAccountingSettingsRepository implements AccountingSettingsRepository {
  private readonly readValue;
  private readonly settings;
  private readonly writeValue;

  constructor(db: Database.Database) {
    this.readValue = db.prepare<[string], string>('SELECT value FROM accounting_settings WHERE key = ?').pluck();
    this.settings = db.prepare<[], { key: string; value: string }>('SELECT key, value FROM accounting_settings ORDER BY key');
    this.writeValue = db.prepare('UPDATE accounting_settings SET value = ?, updated_at = ? WHERE key = ?');
  }

  get(key: string): string | undefined {
    return this.readValue.get(key);
  }

  list(): Array<{ key: string; value: string }> {
    return this.settings.all();
  }

  update(key: string, value: string, timestamp: string): void {
    this.writeValue.run(value, timestamp, key);
  }
}
