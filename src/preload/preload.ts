import { contextBridge, ipcRenderer } from 'electron';
import { FOUNDATION_CHANNELS } from '@shared/contracts/channels';

export interface ElectronApi {
  invoke<T = unknown>(channel: string, payload?: unknown): Promise<T>;
  isAvailable(): boolean;
}

const allowedChannels = new Set<string>(FOUNDATION_CHANNELS);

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
