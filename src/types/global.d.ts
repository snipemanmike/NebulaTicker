import type { BondSnapshotPayload, MarketInitPayload, QuoteSnapshotPayload } from '../../shared/types';

declare global {
  interface Window {
    marketAPI: {
      requestInitial: () => Promise<MarketInitPayload>;
      onQuoteUpdate: (callback: (payload: QuoteSnapshotPayload) => void) => () => void;
      onBondUpdate: (callback: (payload: BondSnapshotPayload) => void) => () => void;
    };
  }
}

export {};
