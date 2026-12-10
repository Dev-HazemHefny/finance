import { app, dialog } from 'electron';
import path from 'node:path';
import { bootstrapApp } from './bootstrap/app';
import { bootstrapDatabase, shutdownDatabase } from './bootstrap/database';
import { registerIpcHandlers } from './ipc/ipcManager';

async function start(): Promise<void> {
  const userData = app.commandLine.getSwitchValue('user-data-dir');
  if (userData) {
    if (!path.isAbsolute(userData)) throw new Error('The user data directory must be an absolute path.');
    app.setPath('userData', userData);
  }

  if (!app.requestSingleInstanceLock()) {
    app.quit();
    return;
  }

  app.on('before-quit', shutdownDatabase);
  await app.whenReady();

  bootstrapDatabase();
  registerIpcHandlers();
  await bootstrapApp();
}

void start().catch((error: unknown) => {
  console.error('[FATAL] Application startup failed:', error);
  dialog.showErrorBox('Financial Accounting System', 'The application could not start. See the application log for details.');
  app.exit(1);
});
