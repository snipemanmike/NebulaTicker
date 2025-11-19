export interface StreamItem {
  label: string;
  symbol: string;
  id: string; // Unique ID for drag and drop
}

export interface StreamGroup {
  title: string;
  items: StreamItem[];
}

export interface BondSeries {
  label: string;
  seriesId: string;
}

export interface LayoutConfig {
  rows: number;
  cols: number;
  tintCards?: boolean;
  transparency?: number; // 0 to 100 (opacity percent)
}

export interface WidgetConfigPayload {
  streams: StreamGroup[]; // We might deprecate this or use a single group
  items: StreamItem[]; // Flat list for the new grid
  bondSeries: BondSeries[];
  layout: LayoutConfig;
  finnhubApiKey?: string; // Passed to frontend for search if needed, or handled in backend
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

export interface SearchResult {
  description: string;
  displaySymbol: string;
  symbol: string;
  type: string;
}
