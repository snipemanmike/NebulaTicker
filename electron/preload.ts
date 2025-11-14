import { contextBridge, ipcRenderer } from 'electron';
import type { BondSnapshotPayload, MarketInitPayload, QuoteSnapshotPayload } from '../shared/types';

console.log('Preload script is loading...');

type Unsubscribe = () => void;

const api = {
  requestInitial(): Promise<MarketInitPayload> {
    console.log('Preload: requestInitial called');
    return ipcRenderer.invoke('market:get-initial').catch((error) => {
      console.error('Preload: IPC invoke error', error);
      throw error;
    });
  },
  onQuoteUpdate(callback: (payload: QuoteSnapshotPayload) => void): Unsubscribe {
    const channel = 'market:quote';
    const handler = (_event: Electron.IpcRendererEvent, payload: QuoteSnapshotPayload) => callback(payload);
    ipcRenderer.on(channel, handler);
    return () => ipcRenderer.removeListener(channel, handler);
  },
  onBondUpdate(callback: (payload: BondSnapshotPayload) => void): Unsubscribe {
    const channel = 'market:bond';
    const handler = (_event: Electron.IpcRendererEvent, payload: BondSnapshotPayload) => callback(payload);
    ipcRenderer.on(channel, handler);
    return () => ipcRenderer.removeListener(channel, handler);
  },
};

console.log('Preload: Exposing marketAPI to window...');
console.log('Preload: contextBridge available:', typeof contextBridge !== 'undefined');

try {
  contextBridge.exposeInMainWorld('marketAPI', api);
  console.log('Preload: marketAPI exposed successfully!');
  
  // Verify it was exposed by trying to access it (this won't work due to context isolation, but helps debug)
  console.log('Preload: Attempting to verify exposure...');
} catch (error) {
  console.error('Preload: Failed to expose marketAPI', error);
  console.error('Preload: Error details:', error instanceof Error ? error.message : String(error));
}
