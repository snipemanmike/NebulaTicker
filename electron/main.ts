import { app, BrowserWindow, ipcMain, screen } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import WebSocket from 'ws';
import {
  BondSeries,
  BondSnapshotPayload,
  MarketInitPayload,
  PricePoint,
  QuoteSnapshotPayload,
  StreamGroup,
  WidgetConfigPayload,
} from '../shared/types';

interface LoadedConfig extends WidgetConfigPayload {
  finnhubApiKey: string;
  fredApiKey: string;
  refreshMs: number;
}

const HISTORY_LIMIT = 120;
const STREAM_RECONNECT_MS = 4000;
const BOND_REFRESH_MS = 15 * 60 * 1000;
const WIDGET_HEIGHT = 180;
const TARGET_DISPLAY_INDEX = 3;
const CONFIG_PATH = path.join(process.cwd(), 'config.json');
const CONFIG_TEMPLATE_PATH = path.join(process.cwd(), 'config.example.json');

let mainWindow: BrowserWindow | null = null;
const quoteStore = new Map<string, QuoteSnapshotPayload>();
const bondStore = new Map<string, BondSnapshotPayload>();
const historyStore = new Map<string, PricePoint[]>();

const config = loadConfig();
const symbolMeta = buildSymbolMeta(config.streams);
const trackedSymbols = config.streams.flatMap((group) => group.items.map((item) => item.symbol));

let finnhubStream: FinnhubStreamer | null = null;
let bondPoller: BondYieldPoller | null = null;

ipcMain.handle('market:get-initial', (): MarketInitPayload => {
  console.log('IPC: market:get-initial called');
  const payload = buildInitPayload();
  console.log('IPC: Config streams:', payload.config.streams.length, 'groups');
  console.log('IPC: Config bondSeries:', payload.config.bondSeries.length, 'series');
  console.log('IPC: Returning payload with', payload.quotes.length, 'quotes and', payload.bonds.length, 'bonds');
  return payload;
});

function buildSymbolMeta(groups: StreamGroup[]): Map<string, string> {
  const map = new Map<string, string>();
  groups.forEach((group) => {
    group.items.forEach((item) => map.set(item.symbol, item.label));
  });
  return map;
}

function loadConfig(): LoadedConfig {
  const fallback = readJson(CONFIG_TEMPLATE_PATH) ?? {};
  const raw = { ...fallback, ...(readJson(CONFIG_PATH) ?? {}) };
  const streams: StreamGroup[] = Array.isArray(raw.streams)
    ? raw.streams.map((group: any) => ({
        title: group.title ?? 'Untitled',
        items: Array.isArray(group.items)
          ? group.items.map((item: any) => ({
              label: item.label ?? item.symbol ?? 'Symbol',
              symbol: item.symbol ?? '',
            }))
          : [],
      }))
    : [];
  const bondSeries: BondSeries[] = Array.isArray(raw.bond_series ?? raw.bondSeries)
    ? (raw.bond_series ?? raw.bondSeries).map((item: any) => ({
        label: item.label ?? item.series_id ?? 'Bond',
        seriesId: item.series_id ?? item.seriesId ?? '',
      }))
    : [];
  const loaded = {
    finnhubApiKey: (raw.finnhub_api_key ?? raw.finnhubApiKey ?? '').trim(),
    fredApiKey: (raw.fred_api_key ?? raw.fredApiKey ?? '').trim(),
    streams,
    bondSeries,
    refreshMs: Number(raw?.ui?.refresh_ms ?? 1000),
  };
  console.log('Config loaded:', {
    streamsCount: loaded.streams.length,
    bondSeriesCount: loaded.bondSeries.length,
    hasFinnhubKey: !!loaded.finnhubApiKey,
    hasFredKey: !!loaded.fredApiKey,
  });
  return loaded;
}

function readJson(filePath: string): any | null {
  if (!fs.existsSync(filePath)) {
    return null;
  }
  try {
    const content = fs.readFileSync(filePath, 'utf-8');
    return JSON.parse(content);
  } catch (error) {
    console.error(`Failed to read ${filePath}:`, error);
    return null;
  }
}

function buildInitPayload(): MarketInitPayload {
  return {
    config: {
      streams: config.streams,
      bondSeries: config.bondSeries,
    },
    quotes: Array.from(quoteStore.values()),
    bonds: Array.from(bondStore.values()),
  };
}

const createWindow = async () => {
  const preloadPath = path.join(__dirname, 'preload.js');
  const targetDisplay = pickWidgetDisplay();
  const workArea = targetDisplay?.workArea ?? { width: 520, height: 780, x: 0, y: 0 };
  const widgetWidth = workArea.width;
  const widgetHeight = Math.min(WIDGET_HEIGHT, workArea.height);

  mainWindow = new BrowserWindow({
    width: widgetWidth,
    height: widgetHeight,
    x: workArea.x,
    y: workArea.y,
    show: false,
    title: 'Market Pulse Widget',
    backgroundColor: '#00000000',
    autoHideMenuBar: true,
    titleBarStyle: 'hidden',
    trafficLightPosition: { x: 12, y: 12 },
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
      sandbox: false, // Disable sandbox to ensure preload works
      },
    });

    const revealWindow = () => {
      if (!mainWindow || mainWindow.isDestroyed()) {
        return;
      }
      if (!mainWindow.isVisible()) {
        mainWindow.show();
      }
    };
    const revealFallback = setTimeout(revealWindow, 1500);
    mainWindow.once('ready-to-show', () => {
      clearTimeout(revealFallback);
      revealWindow();
    });

    // Listen for console messages from preload
    mainWindow.webContents.on('console-message', (event, level, message, line, sourceId) => {
      if (sourceId.includes('preload')) {
        console.log(`[Preload ${level}]:`, message);
      }
    });

  const devUrl = process.env.VITE_DEV_SERVER_URL ?? 'http://localhost:5173';
  if (!app.isPackaged) {
    await mainWindow.loadURL(devUrl);
    } else {
      await mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
    }

    // Open DevTools in development for debugging
    if (!app.isPackaged) {
      mainWindow.webContents.openDevTools();
    }
  
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
};

app.whenReady().then(async () => {
  await createWindow();
  // Don't await bootstrapQuotes - let it run in background
  // The initial payload should return immediately with empty quotes
  bootstrapQuotes().catch((error) => {
    console.error('Error in bootstrapQuotes:', error);
  });
  startPipelines();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      void createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', () => {
  finnhubStream?.stop();
  bondPoller?.stop();
});

function startPipelines() {
  if (config.finnhubApiKey && trackedSymbols.length) {
    finnhubStream = new FinnhubStreamer(config.finnhubApiKey, trackedSymbols, handleTrade);
    finnhubStream.start();
  }
  if (config.fredApiKey && config.bondSeries.length) {
    bondPoller = new BondYieldPoller(config.fredApiKey, config.bondSeries, handleBondUpdate);
    bondPoller.start();
  }
}

async function bootstrapQuotes() {
  if (!config.finnhubApiKey) {
    return;
  }
  for (const symbol of trackedSymbols) {
    await fetchQuote(symbol);
    await sleep(250);
  }
}

async function fetchQuote(symbol: string) {
  try {
    const resp = await fetch(
      `https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(symbol)}&token=${config.finnhubApiKey}`,
    );
    if (!resp.ok) {
      return;
    }
    const data = (await resp.json()) as { c?: number; pc?: number };
    if (typeof data.c !== 'number') {
      return;
    }
    updateQuote(symbol, data.c, data.pc ?? undefined, Date.now());
  } catch (error) {
    console.error('fetchQuote error', error);
  }
}

function handleTrade(symbol: string, price: number, timestamp: number) {
  updateQuote(symbol, price, undefined, timestamp);
}

function updateQuote(symbol: string, price: number, prevClose?: number, ts?: number) {
  const lastUpdate = ts ?? Date.now();
  const label = symbolMeta.get(symbol) ?? symbol;
  const previous = quoteStore.get(symbol);
  const resolvedPrev = prevClose ?? previous?.prevClose;
  const history = updateHistory(symbol, { timestamp: lastUpdate, price });

  const snapshot: QuoteSnapshotPayload = {
    symbol,
    label,
    price,
    prevClose: resolvedPrev,
    lastUpdate,
    history,
  };
  quoteStore.set(symbol, snapshot);
  broadcast('market:quote', snapshot);
}

function updateHistory(symbol: string, point: PricePoint): PricePoint[] {
  const existing = historyStore.get(symbol) ?? [];
  existing.push(point);
  if (existing.length > HISTORY_LIMIT) {
    existing.splice(0, existing.length - HISTORY_LIMIT);
  }
  historyStore.set(symbol, existing);
  return [...existing];
}

function handleBondUpdate(snapshot: BondSnapshotPayload) {
  bondStore.set(snapshot.seriesId, snapshot);
  broadcast('market:bond', snapshot);
}

function broadcast(channel: string, payload: unknown) {
  if (mainWindow) {
    mainWindow.webContents.send(channel, payload);
  }
}

function pickWidgetDisplay() {
  const displays = screen.getAllDisplays();
  if (!displays.length) {
    return screen.getPrimaryDisplay();
  }
  const sortedById = [...displays].sort((a, b) => a.id - b.id);
  const target = sortedById[TARGET_DISPLAY_INDEX];
  if (target) {
    console.log(`Widget display: using configured index ${TARGET_DISPLAY_INDEX + 1} (id=${target.id})`);
    return target;
  }
  const topMost = displays.reduce((best, current) => {
    if (!best) {
      return current;
    }
    if (current.bounds.y < best.bounds.y) {
      return current;
    }
    if (current.bounds.y === best.bounds.y && current.bounds.x < best.bounds.x) {
      return current;
    }
    return best;
  }, displays[0]);
  console.log(`Widget display: defaulting to top-most display (id=${topMost.id})`);
  return topMost ?? screen.getPrimaryDisplay();
}

class FinnhubStreamer {
  private ws: WebSocket | null = null;
  private stopped = false;

  constructor(
    private apiKey: string,
    private symbols: string[],
    private onTrade: (symbol: string, price: number, ts: number) => void,
  ) {}

  start() {
    if (!this.apiKey || !this.symbols.length) {
      return;
    }
    this.stopped = false;
    this.connect();
  }

  stop() {
    this.stopped = true;
    this.ws?.removeAllListeners();
    this.ws?.close();
  }

  private connect() {
    this.ws = new WebSocket(`wss://ws.finnhub.io?token=${this.apiKey}`);
    this.ws.on('open', () => {
      this.symbols.forEach((symbol) => {
        this.ws?.send(JSON.stringify({ type: 'subscribe', symbol }));
      });
    });
    this.ws.on('message', (buffer) => this.handleMessage(buffer.toString()));
    this.ws.on('error', (error) => console.error('Finnhub WS error', error));
    this.ws.on('close', () => {
      if (this.stopped) {
        return;
      }
      setTimeout(() => this.connect(), STREAM_RECONNECT_MS);
    });
  }

  private handleMessage(raw: string) {
    try {
      const payload = JSON.parse(raw);
      if (payload.type !== 'trade' || !Array.isArray(payload.data)) {
        return;
      }
      payload.data.forEach((trade: any) => {
        if (typeof trade.p !== 'number' || typeof trade.s !== 'string') {
          return;
        }
        const ts = typeof trade.t === 'number' ? trade.t : Date.now();
        this.onTrade(trade.s, trade.p, ts);
      });
    } catch (error) {
      console.error('Finnhub message parse error', error);
    }
  }
}

class BondYieldPoller {
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private apiKey: string,
    private series: BondSeries[],
    private onUpdate: (snapshot: BondSnapshotPayload) => void,
  ) {}

  start() {
    if (!this.apiKey || !this.series.length) {
      return;
    }
    void this.poll();
    this.timer = setInterval(() => {
      void this.poll();
    }, BOND_REFRESH_MS);
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
    }
  }

  private async poll() {
    for (const series of this.series) {
      await this.fetchSeries(series);
      await sleep(400);
    }
  }

  private async fetchSeries(series: BondSeries) {
    try {
      const url = new URL('https://api.stlouisfed.org/fred/series/observations');
      url.searchParams.set('series_id', series.seriesId);
      url.searchParams.set('api_key', this.apiKey);
      url.searchParams.set('file_type', 'json');
      url.searchParams.set('sort_order', 'desc');
      url.searchParams.set('limit', '1');
      const resp = await fetch(url.toString());
      if (!resp.ok) {
        return;
      }
      const data = (await resp.json()) as { observations?: { value?: string; date?: string }[] };
      const observation = data.observations?.[0];
      if (!observation || !observation.value || observation.value === '.' || !observation.date) {
        return;
      }
      const snapshot: BondSnapshotPayload = {
        seriesId: series.seriesId,
        label: series.label,
        value: Number(observation.value),
        asOf: observation.date,
      };
      this.onUpdate(snapshot);
    } catch (error) {
      console.error('Bond fetch error', error);
    }
  }
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
