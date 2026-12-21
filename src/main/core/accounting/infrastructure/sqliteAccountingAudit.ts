import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import type { AccountingAudit } from '../application/accountingPorts';

export function createSqliteAccountingAudit(db: Database.Database): AccountingAudit {
  const insert = db.prepare(`
    INSERT INTO audit_logs (
      id, user_id, action, module, entity_type, entity_id,
      previous_values, new_values, timestamp, result, reason, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  return (actorId, action, module, entityType, entityId, previousValues, newValues, result = 'success', reason) => {
    const timestamp = new Date().toISOString();
    insert.run(crypto.randomUUID(), actorId, action, module, entityType, entityId,
      previousValues === undefined ? null : JSON.stringify(previousValues),
      newValues === undefined ? null : JSON.stringify(newValues),
      timestamp, result, reason ?? null, timestamp);
  };
}
