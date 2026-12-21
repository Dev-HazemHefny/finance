import { Worker } from 'node:worker_threads';
import type { IntegrityResult } from '@shared/contracts/types';
import { AppError, ErrorCode } from '../../errors/AppError';

export class IntegrityScanRunner {
  private active?: { worker: Worker; cancel: () => void };

  constructor(private readonly entry: string, private readonly databasePath: string) {}

  start(): Promise<IntegrityResult[]> {
    if (this.active) throw new AppError('An integrity scan is already running.', ErrorCode.SCAN_IN_PROGRESS, 409);
    const worker = new Worker(this.entry, { workerData: this.databasePath });
    return new Promise((resolve, reject) => {
      let findings: IntegrityResult[] | undefined;
      this.active = {
        worker,
        cancel: () => reject(new AppError('Integrity scan cancelled.', ErrorCode.SCAN_CANCELLED, 409)),
      };
      worker.once('message', (results: IntegrityResult[]) => { findings = results; });
      worker.once('error', reject);
      worker.once('exit', (code) => {
        if (this.active?.worker === worker) this.active = undefined;
        if (code === 0 && findings) resolve(findings);
        else reject(new Error(`Integrity scanner exited before returning results (${code}).`));
      });
    });
  }

  cancel(): boolean {
    if (!this.active) return false;
    const { worker, cancel } = this.active;
    cancel();
    void worker.terminate().catch(() => undefined);
    return true;
  }
}
