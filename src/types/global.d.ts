import type { BondSnapshotPayload, MarketInitPayload, QuoteSnapshotPayload, WidgetConfigPayload, SearchResult } from '../../shared/types';

declare global {
  interface Window {
    marketAPI: {
      requestInitial: () => Promise<MarketInitPayload>;
      searchSymbol: (query: string) => Promise<SearchResult[]>;
      saveConfig: (config: WidgetConfigPayload) => Promise<void>;
      resizeWindow: () => Promise<void>;
      onQuoteUpdate: (callback: (payload: QuoteSnapshotPayload) => void) => () => void;
      onBondUpdate: (callback: (payload: BondSnapshotPayload) => void) => () => void;
    };
  }
}

export {};
