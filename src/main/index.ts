/**
 * Electron main process entry point.
 * Bootstraps the application, database, and IPC layer in the correct order.
 */

import { app } from 'electron';
import { bootstrapApp } from '@main/bootstrap/app';
import { bootstrapDatabase, shutdownDatabase } from '@main/bootstrap/database';
import { registerIpcHandlers } from '@main/ipc/ipcManager';

// Handle startup errors gracefully without exposing internals to the renderer.
process.on('uncaughtException', (error) => {
  console.error('[FATAL] Uncaught exception:', error);
});

process.on('unhandledRejection', (reason) => {
  console.error('[FATAL] Unhandled rejection:', reason);
});

// Quit when all windows are closed (handled in bootstrapApp too).
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

// Bootstrap the app window lifecycle.
bootstrapApp();

// Bootstrap the database (opens connection + runs migrations).
try {
  bootstrapDatabase();
} catch (error) {
  console.error('[FATAL] Database bootstrap failed:', error);
  app.quit();
}

// Register all IPC handlers (typed, validated, authorized).
registerIpcHandlers();

// Clean database connection on quit.
app.on('before-quit', () => {
  shutdownDatabase();
});

export default {};
