export interface AccountingTransactions {
  read<T>(operation: () => T): T;
  write<T>(operation: () => T): T;
}

export type AccountingAuthorizer = (permission: string) => { user: { id: string } };

export type AccountingAudit = (
  actorId: string, action: string, module: string, entityType: string, entityId: string,
  previousValues: unknown, newValues: unknown, result?: 'success' | 'failure', reason?: string,
) => void;
