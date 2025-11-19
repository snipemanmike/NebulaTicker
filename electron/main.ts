import { app, BrowserWindow, ipcMain, screen } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import YahooFinance from 'yahoo-finance2';

const yahooFinance = new YahooFinance();

// Suppress console notices from yahoo-finance2
// @ts-ignore
if (yahooFinance.suppressNotices) {
  // @ts-ignore
  yahooFinance.suppressNotices(['yahooSurvey']);
}

import {
  MarketInitPayload,
  PricePoint,
  StreamItem,
  WidgetConfigPayload,
  QuoteSnapshotPayload,
  SearchResult,
  BondSnapshotPayload
} from '../shared/types';
import crypto from 'crypto';

interface LoadedConfig extends WidgetConfigPayload {
  refreshMs: number;
}

const HISTORY_LIMIT = 120;
// Default sizes
const CARD_WIDTH = 160; 
const CARD_HEIGHT = 100; 
const GAP = 8;

const TARGET_DISPLAY_INDEX = 3;
const CONFIG_PATH = path.join(process.cwd(), 'config.json');
const CONFIG_TEMPLATE_PATH = path.join(process.cwd(), 'config.example.json');

let mainWindow: BrowserWindow | null = null;
const quoteStore = new Map<string, QuoteSnapshotPayload>();
const quoteBaseStore = new Map<
  string,
  {
    price: number;
    prevClose?: number;
    lastUpdate: number;
  }
>();
const historyStore = new Map<string, PricePoint[]>();

// Mutable config in memory
let config = loadConfig();
let trackedSymbols = config.items.map((item) => item.symbol).filter(Boolean);

// Poller
let updateInterval: NodeJS.Timeout | null = null;
let isUpdating = false;

// IPC Handlers

ipcMain.handle('market:get-initial', (): MarketInitPayload => {
  return buildInitPayload();
});

ipcMain.handle('market:search-symbol', async (_, query: string): Promise<SearchResult[]> => {
  if (!query || query.trim().length === 0) return [];
  try {
    const results = await yahooFinance.search(query) as any;
    return results.quotes
      .filter((q: any) => q.isYahooFinance) // Filter out non-tradable items if needed
      .slice(0, 10)
      .map((q: any) => ({
        description: q.shortname || q.longname || q.symbol,
        displaySymbol: q.symbol,
        symbol: q.symbol,
        type: q.quoteType,
      }));
  } catch (error) {
    console.error('Search error', error);
    return [];
  }
});

let restartTimer: NodeJS.Timeout | null = null;

ipcMain.handle('market:save-config', (_, newConfig: WidgetConfigPayload) => {
  config.items = newConfig.items;
  config.bondSeries = newConfig.bondSeries;
  config.layout = newConfig.layout;
  
  // Update tracked symbols
  trackedSymbols = config.items.map((item) => item.symbol).filter(Boolean);

  // Persist
  const diskConfig = {
    ...readJson(CONFIG_PATH),
    items: config.items,
    bondSeries: config.bondSeries,
    layout: config.layout,
    streams: undefined 
  };
  
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(diskConfig, null, 2));
  
  resizeWindow();

  if (restartTimer) clearTimeout(restartTimer);
  restartTimer = setTimeout(() => {
      startPolling();
  }, 1000); 
});

ipcMain.handle('market:resize-window', () => {
  resizeWindow();
});

// --- Logic ---

function resizeWindow() {
  if (!mainWindow) return;
  const { rows, cols } = config.layout;
  const width = cols * CARD_WIDTH + (cols + 1) * GAP;
  const height = rows * CARD_HEIGHT + (rows + 1) * GAP + 40;
  mainWindow.setSize(width, height);
}

function loadConfig(): LoadedConfig {
  const fallback = readJson(CONFIG_TEMPLATE_PATH) ?? {};
  const raw = { ...fallback, ...(readJson(CONFIG_PATH) ?? {}) };

  let items: StreamItem[] = [];
  if (Array.isArray(raw.items)) {
    items = raw.items;
  } else if (Array.isArray(raw.streams)) {
    items = raw.streams.flatMap((group: any) => 
      Array.isArray(group.items) ? group.items.map((item: any) => ({
        label: item.label ?? item.symbol,
        symbol: item.symbol,
        id: item.id ?? crypto.randomUUID()
      })) : []
    );
  }

  items = items.map(i => ({...i, id: i.id || crypto.randomUUID()}));

  const layout = raw.layout ?? { rows: 1, cols: items.length || 4 };

  return {
    streams: [],
    items,
    bondSeries: [],
    layout,
    // Default to 2 seconds if not specified, allowing fast updates via batching
    refreshMs: Math.max(Number(raw?.ui?.refresh_ms ?? 2000), 250), 
  };
}

function readJson(filePath: string): any | null {
  if (!fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
  } catch (error) {
    return null;
  }
}

function buildInitPayload(): MarketInitPayload {
  return {
    config: {
      streams: [],
      items: config.items,
      bondSeries: [],
      layout: config.layout,
    },
    quotes: Array.from(quoteStore.values()),
    bonds: [],
  };
}

const createWindow = async () => {
  const preloadPath = path.join(__dirname, 'preload.js');
  const targetDisplay = pickWidgetDisplay();
  const workArea = targetDisplay?.workArea ?? { width: 520, height: 780, x: 0, y: 0 };
  
  const { rows, cols } = config.layout;
  const width = cols * CARD_WIDTH + (cols + 1) * GAP;
  const height = rows * CARD_HEIGHT + (rows + 1) * GAP + 40;

  mainWindow = new BrowserWindow({
    width: width,
    height: height,
    x: workArea.x + (workArea.width - width) / 2,
    y: workArea.y,
    show: false,
    title: 'Market Pulse Widget',
    backgroundColor: '#00000000',
    autoHideMenuBar: true,
    titleBarStyle: 'hidden',
    frame: false,
    alwaysOnTop: true,
    resizable: false,
    maximizable: false,
    minimizable: false,
    transparent: true,
    webPreferences: {
      contextIsolation: true,
      preload: preloadPath,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  mainWindow.once('ready-to-show', () => mainWindow?.show());

  const devUrl = process.env.VITE_DEV_SERVER_URL ?? 'http://localhost:5173';
  if (!app.isPackaged) {
    await mainWindow.loadURL(devUrl);
  } else {
    await mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  mainWindow.on('closed', () => { mainWindow = null; });
};

app.whenReady().then(async () => {
  await createWindow();
  startPolling();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) void createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  stopPolling();
});

// --- Data Fetching ---

function stopPolling() {
  if (updateInterval) clearInterval(updateInterval);
  updateInterval = null;
}

function startPolling() {
  stopPolling();
  // Initial fetch
  fetchBatch();
  // Loop
  updateInterval = setInterval(fetchBatch, config.refreshMs);
}

async function fetchBatch() {
  if (isUpdating || !trackedSymbols.length) return;
  isUpdating = true;

  try {
    // Yahoo Finance batch quote
    const results = await yahooFinance.quote(trackedSymbols) as any[];
    
    // Process results
    const now = Date.now();
    
    for (const quote of results) {
      const symbol = quote.symbol;
      
      // Use extended hours price if market is closed/extended
      // This allows updates to be seen during pre/post market
      let price = quote.regularMarketPrice;
      const marketState = quote.marketState;

      if (marketState === 'POST' && quote.postMarketPrice) {
        price = quote.postMarketPrice;
      } else if (marketState === 'PRE' && quote.preMarketPrice) {
        price = quote.preMarketPrice;
      } else if (marketState === 'CLOSED' && quote.postMarketPrice) {
         // If closed, usually postMarketPrice is the last traded price in post-market
         price = quote.postMarketPrice;
      }

      const prevClose = quote.regularMarketPreviousClose;
      
      if (price === undefined) continue;

      updateQuote(symbol, price, prevClose, now);
    }

  } catch (error) {
    console.error('Batch fetch failed:', error);
  } finally {
    isUpdating = false;
  }
}

function updateQuote(
  symbol: string,
  price: number,
  prevClose?: number,
  ts?: number,
) {
  const lastUpdate = ts ?? Date.now();
  const previous = quoteBaseStore.get(symbol);
  
  // Only broadcast if changed (optional optimization, but good for UI)
  // For now, we broadcast to keep the "heartbeat" feel if desired, 
  // or just check diff. Let's broadcast everything for smooth sparklines.

  quoteBaseStore.set(symbol, {
    price,
    prevClose: prevClose ?? previous?.prevClose,
    lastUpdate,
  });

  const item = config.items.find(i => i.symbol === symbol);
  const label = item?.label ?? symbol;
  
  const history = updateHistory(symbol, { timestamp: lastUpdate, price });
  
  const snapshot: QuoteSnapshotPayload = {
    symbol,
    label,
    price,
    prevClose: prevClose ?? previous?.prevClose,
    lastUpdate,
    history,
  };
  
  quoteStore.set(symbol, snapshot);
  broadcast('market:quote', snapshot);
}

function updateHistory(symbol: string, point: PricePoint): PricePoint[] {
  const existing = historyStore.get(symbol) ?? [];
  // Avoid duplicate timestamps if polling is fast but price hasn't moved
  const last = existing[existing.length - 1];
  if (last && last.timestamp === point.timestamp) {
    return [...existing];
  }

  existing.push(point);
  if (existing.length > HISTORY_LIMIT) {
    existing.splice(0, existing.length - HISTORY_LIMIT);
  }
  historyStore.set(symbol, existing);
  return [...existing];
}

function broadcast(channel: string, payload: unknown) {
  if (mainWindow) {
    mainWindow.webContents.send(channel, payload);
  }
}

function pickWidgetDisplay() {
  const displays = screen.getAllDisplays();
  if (!displays.length) return screen.getPrimaryDisplay();
  const sortedById = [...displays].sort((a, b) => a.id - b.id);
  const target = sortedById[TARGET_DISPLAY_INDEX];
  return target ?? displays[0] ?? screen.getPrimaryDisplay();
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
