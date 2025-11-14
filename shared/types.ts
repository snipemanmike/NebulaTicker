export interface StreamItem {
  label: string;
  symbol: string;
}

export interface StreamGroup {
  title: string;
  items: StreamItem[];
}

export interface BondSeries {
  label: string;
  seriesId: string;
}

export interface WidgetConfigPayload {
  streams: StreamGroup[];
  bondSeries: BondSeries[];
}

export interface PricePoint {
  timestamp: number;
  price: number;
}

export interface QuoteSnapshotPayload {
  symbol: string;
  label: string;
  price: number;
  prevClose?: number;
  lastUpdate: number;
  history: PricePoint[];
}

export interface BondSnapshotPayload {
  seriesId: string;
  label: string;
  value: number;
  asOf: string;
}

export interface MarketInitPayload {
  config: WidgetConfigPayload;
  quotes: QuoteSnapshotPayload[];
  bonds: BondSnapshotPayload[];
}
