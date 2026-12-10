import { contextBridge, ipcRenderer } from 'electron';

export interface ElectronApi {
  invoke<T = unknown>(channel: string, payload?: unknown): Promise<T>;
  isAvailable(): boolean;
}

const allowedChannels = new Set([
  'auth:login',
  'auth:logout',
  'auth:me',
  'auth:change-password',
  'auth:status',
  'auth:setup',
  'settings:get',
  'settings:list',
  'settings:set',
  'app:locale',
  'app:theme',
  'app:info',
  'db:integrity',
  'users:list',
  'users:create',
  'roles:list',
  'permissions:list',
  'accounts:list',
  'accounts:tree',
  'journal-entries:list',
  'general-ledger:query',
  'trial-balance:query',
  'customers:list',
  'suppliers:list',
  'backup:create',
  'backup:list',
  'audit-logs:list',
]);

const api: ElectronApi = {
  invoke: async <T>(channel: string, payload?: unknown): Promise<T> => {
    if (!allowedChannels.has(channel)) {
      throw new Error('IPC channel is not allowed');
    }
    return ipcRenderer.invoke(channel, payload) as Promise<T>;
  },
  isAvailable: () => true,
};

contextBridge.exposeInMainWorld('electronAPI', api);
