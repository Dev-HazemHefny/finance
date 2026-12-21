import { app, BrowserWindow, type IpcMainInvokeEvent } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { clearSession, windowSession } from '../ipc/session';

let mainWindow: BrowserWindow | null = null;
const devOrigin = `http://127.0.0.1:${Number(process.env.ACCOUNTING_DEV_PORT ?? 5173)}`;
const isDev = !app.isPackaged && process.argv.includes('--dev');
const rendererPath = path.join(app.getAppPath(), 'dist', 'renderer', 'index.html');

function isTrustedRenderer(rawUrl: string): boolean {
  try {
    const url = new URL(rawUrl);
    if (isDev) {
      return url.origin === devOrigin && url.pathname === '/';
    }
    return url.protocol === 'file:' && fileURLToPath(url) === rendererPath;
  } catch {
    return false;
  }
}

export function isTrustedSender(event: IpcMainInvokeEvent): boolean {
  const frame = event.senderFrame;
  return mainWindow !== null &&
    event.sender === mainWindow.webContents &&
    frame !== null && frame === event.sender.mainFrame &&
    isTrustedRenderer(frame.url);
}

async function createWindow(): Promise<void> {
  const window = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 900,
    minHeight: 640,
    show: false,
    title: 'Financial Accounting System',
    webPreferences: {
      preload: path.join(__dirname, '../preload/preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      devTools: isDev,
      webSecurity: true,
    },
  });
  mainWindow = window;

  const contents = window.webContents;
  const owner = contents.id;
  contents.on('before-input-event', (_event, input) => {
    if (input.type === 'keyDown') windowSession.recordActivity(owner);
  });
  contents.on('before-mouse-event', (_event, input) => {
    if (input.type === 'mouseDown' || input.type === 'mouseWheel') windowSession.recordActivity(owner);
  });
  contents.on('did-start-navigation', (details) => {
    if (details.isMainFrame && !details.isSameDocument) clearSession(owner);
  });
  contents.on('will-navigate', (event) => event.preventDefault());
  contents.on('will-redirect', (event) => event.preventDefault());
  contents.on('will-attach-webview', (event) => event.preventDefault());
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  contents.session.setPermissionCheckHandler(() => false);
  contents.session.on('will-download', denyDownload);
  contents.on('render-process-gone', () => clearSession(owner));
  window.on('closed', () => {
    clearSession(owner);
    mainWindow = null;
  });
  const session = contents.session;
  window.once('close', () => session.off('will-download', denyDownload));

  window.once('ready-to-show', () => window.show());
  if (isDev) {
    await window.loadURL(devOrigin);
  } else {
    await window.loadFile(rendererPath);
  }
}

function denyDownload(event: Electron.Event): void {
  event.preventDefault();
}

export async function bootstrapApp(): Promise<void> {
  app.on('second-instance', () => {
    if (mainWindow?.isMinimized()) mainWindow.restore();
    mainWindow?.focus();
  });
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
  app.on('activate', () => {
    if (!mainWindow) {
      void createWindow().catch((error: unknown) => {
        console.error('[FATAL] Failed to open application window:', error);
        app.exit(1);
      });
    }
  });
  await createWindow();
}
