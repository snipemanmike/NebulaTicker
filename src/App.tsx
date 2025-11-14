import { useEffect, useMemo, useState } from 'react';
import type { MarketInitPayload, QuoteSnapshotPayload, WidgetConfigPayload } from '../shared/types';
import Sparkline from './components/Sparkline';

interface QuoteMap {
  [symbol: string]: QuoteSnapshotPayload;
}

const App = () => {
  const [config, setConfig] = useState<WidgetConfigPayload | null>(null);
  const [quotes, setQuotes] = useState<QuoteMap>({});
  const [clock, setClock] = useState(() => new Date());
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const timer = setInterval(() => setClock(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    let unsubQuote: (() => void) | undefined;
    let cancelled = false;
    
    // Wait for marketAPI to be available
    let retryCount = 0;
    const MAX_RETRIES = 100; // 10 seconds
    
    const checkAPI = () => {
      if (cancelled) return;
      const api = window.marketAPI || (window as any).marketAPI;
      
      if (!api) {
        retryCount++;
        if (retryCount >= MAX_RETRIES) {
          console.error('[App] marketAPI bridge never became available.');
          setError('marketAPI bridge unavailable.');
          setReady(true);
          return;
        }
        const delay = Math.min(50 + retryCount * 10, 200);
        setTimeout(checkAPI, delay);
        return;
      }
      
      // API is available!
      console.log('[App] marketAPI is available, requesting initial data...');
      api
        .requestInitial()
        .then((payload: MarketInitPayload) => {
          if (cancelled) return;
          console.log('[App] Initial payload received.');
          setConfig(payload.config);
          setQuotes(
            payload.quotes.reduce<QuoteMap>((acc, snapshot) => {
              acc[snapshot.symbol] = snapshot;
              return acc;
            }, {}),
          );
          setReady(true);

          // Set up subscriptions
          unsubQuote = api.onQuoteUpdate((snapshot) => {
            setQuotes((prev) => ({ ...prev, [snapshot.symbol]: snapshot }));
          });
        })
        .catch((error: unknown) => {
          if (cancelled) return;
          console.error('[App] Failed to load initial payload', error);
          setError(error instanceof Error ? error.message : String(error));
          setReady(true);
        });
    };
    
    checkAPI();

    return () => {
      cancelled = true;
      unsubQuote?.();
    };
  }, []);

  // Debug: Log when config changes
  useEffect(() => {
    if (config) {
      console.log('[App] Config state updated:', config);
    }
  }, [config]);

  const visibleTickers = useMemo(() => {
    if (!config) {
      return [];
    }
    const flattened = config.streams.flatMap((group) => group.items);
    if (flattened.length <= 1) {
      return flattened;
    }
    // Drop the last entry so one fewer card renders than configured
    return flattened.slice(0, flattened.length - 1);
  }, [config]);

  if (!config) {
    return (
      <div className="app">
        <div className="panel loading">
          {error ? (
            <div>
              <p>Error: {error}</p>
              <p>Check console for details</p>
            </div>
          ) : ready ? (
            <div>
              <p>No config loaded</p>
              <p style={{ fontSize: '12px', opacity: 0.7 }}>
                Ready: {String(ready)}, Config: {config ? 'exists' : 'null'}
              </p>
              <p style={{ fontSize: '12px', opacity: 0.7 }}>
                Check DevTools console for logs
              </p>
            </div>
          ) : (
            'Launching widget...'
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="app">
      <div className="ticker-row">
        {visibleTickers.map((item) => (
          <TickerCard key={item.symbol} label={item.label} snapshot={quotes[item.symbol]} />
        ))}
        {visibleTickers.length === 0 && (
          <div className="empty-message">
            <p>No tickers found in config.json</p>
            <small>Last checked: {clock.toLocaleTimeString()}</small>
          </div>
        )}
      </div>
    </div>
  );
};

export default App;

const TickerCard = ({ label, snapshot }: { label: string; snapshot?: QuoteSnapshotPayload }) => {
  const delta = snapshot ? getDelta(snapshot) : null;
  const changeClass = delta ? getDeltaClass(delta) : '';
  const updated = snapshot ? new Date(snapshot.lastUpdate) : null;

  return (
    <div className="ticker-card">
      <div className="ticker-card__header">
        <div className="ticker-card__label">{label}</div>
        <div className={`ticker-card__delta ${changeClass}`}>
          {snapshot && snapshot.prevClose ? formatDelta(snapshot) : '--'}
        </div>
      </div>
      <div className="ticker-card__price">{snapshot ? formatPrice(snapshot.price) : '--'}</div>
      <Sparkline data={snapshot?.history ?? []} positive={!delta || delta.change >= 0} width={130} height={32} />
      <div className="ticker-card__time">
        {updated ? updated.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : 'Waiting...'}
      </div>
    </div>
  );
};

function formatPrice(price: number | undefined) {
  if (typeof price !== 'number') {
    return '--';
  }
  if (Math.abs(price) >= 1000) {
    return price.toLocaleString(undefined, { maximumFractionDigits: 2, minimumFractionDigits: 2 });
  }
  if (Math.abs(price) >= 1) {
    return price.toFixed(2);
  }
  return price.toFixed(4);
}

function getDelta(snapshot: QuoteSnapshotPayload) {
  if (!snapshot.prevClose || snapshot.prevClose === 0) {
    return null;
  }
  const change = snapshot.price - snapshot.prevClose;
  const percent = (change / snapshot.prevClose) * 100;
  return { change, percent };
}

function formatDelta(snapshot: QuoteSnapshotPayload) {
  const delta = getDelta(snapshot);
  if (!delta) {
    return '--';
  }
  const sign = delta.change >= 0 ? '+' : '';
  return `${sign}${delta.change.toFixed(2)}  (${sign}${delta.percent.toFixed(2)}%)`;
}

function getDeltaClass(delta: { change: number } | null) {
  if (!delta) {
    return '';
  }
  if (delta.change > 0) {
    return 'is-up';
  }
  if (delta.change < 0) {
    return 'is-down';
  }
  return '';
}

