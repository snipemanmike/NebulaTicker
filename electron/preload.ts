import { contextBridge, ipcRenderer } from 'electron';
import type { BondSnapshotPayload, MarketInitPayload, QuoteSnapshotPayload, WidgetConfigPayload, SearchResult } from '../shared/types';

console.log('Preload script is loading...');

type Unsubscribe = () => void;

const api = {
  requestInitial(): Promise<MarketInitPayload> {
    return ipcRenderer.invoke('market:get-initial');
  },
  searchSymbol(query: string): Promise<SearchResult[]> {
    return ipcRenderer.invoke('market:search-symbol', query);
  },
  saveConfig(config: WidgetConfigPayload): Promise<void> {
    return ipcRenderer.invoke('market:save-config', config);
  },
  resizeWindow(): Promise<void> {
    return ipcRenderer.invoke('market:resize-window');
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

contextBridge.exposeInMainWorld('marketAPI', api);
