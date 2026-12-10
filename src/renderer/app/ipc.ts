import { IPC_CHANNELS as channels, type FoundationChannel } from '@shared/contracts/channels';
import type { IPCRequestFor, IPCResponse, IPCResponseFor } from '@shared/contracts/types';

export class RequestError extends Error {
  constructor(readonly code?: string, message = 'Application request failed.') {
    super(message);
  }
}

export async function invoke<C extends FoundationChannel>(
  channel: C,
  ...args: IPCRequestFor<C> extends never ? [] : [payload: IPCRequestFor<C>]
): Promise<IPCResponseFor<C>> {
  const response = await window.electronAPI?.invoke<IPCResponse<IPCResponseFor<C>>>(channel, args[0]);
  if (!response?.ok || response.data === undefined) {
    throw new RequestError(response?.errorCode, response?.error);
  }
  return response.data;
}

export const accountingChannels = channels;
