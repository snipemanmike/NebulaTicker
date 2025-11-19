import { useEffect, useState, useCallback } from 'react';
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  DragOverlay,
  DragEndEvent,
  DragStartEvent,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  rectSortingStrategy,
  useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Settings, Sun, Moon, X, Search } from 'lucide-react';

import type {
  MarketInitPayload,
  QuoteSnapshotPayload,
  WidgetConfigPayload,
  StreamItem,
  LayoutConfig,
  SearchResult,
} from '../shared/types';
import Sparkline from './components/Sparkline';

// --- Types ---

interface QuoteMap {
  [symbol: string]: QuoteSnapshotPayload;
}

// --- Components ---

const App = () => {
  const [ready, setReady] = useState(false);
  const [items, setItems] = useState<StreamItem[]>([]);
  const [layout, setLayout] = useState<LayoutConfig>({ rows: 1, cols: 4 });
  const [quotes, setQuotes] = useState<QuoteMap>({});
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [showSettings, setShowSettings] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [bondSeries, setBondSeries] = useState<any[]>([]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  // Init
  useEffect(() => {
    const api = window.marketAPI;
    if (!api) return;

    api.requestInitial().then((payload: MarketInitPayload) => {
      setItems(payload.config.items);
      setLayout(payload.config.layout);
      setBondSeries(payload.config.bondSeries);
      
      setQuotes(
        payload.quotes.reduce<QuoteMap>((acc, snapshot) => {
          acc[snapshot.symbol] = snapshot;
          return acc;
        }, {})
      );
      setReady(true);

      // Subs
      api.onQuoteUpdate((snapshot) => {
        setQuotes((prev) => ({ ...prev, [snapshot.symbol]: snapshot }));
      });
    }).catch(console.error);
  }, []);

  // Theme effect
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  const handleDragStart = (event: DragStartEvent) => {
    setActiveId(String(event.active.id));
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    setActiveId(null);

    if (over && active.id !== over.id) {
      setItems((items) => {
        const oldIndex = items.findIndex((i) => i.id === active.id);
        const newIndex = items.findIndex((i) => i.id === over.id);
        const newItems = arrayMove(items, oldIndex, newIndex);
        saveConfig(newItems, layout);
        return newItems;
      });
    }
  };

  const saveConfig = (newItems: StreamItem[], newLayout: LayoutConfig) => {
    window.marketAPI.saveConfig({
      items: newItems,
      layout: newLayout,
      bondSeries: bondSeries,
      streams: [], // Deprecated
    });
  };

  const updateItemSymbol = (id: string, symbol: string, label: string) => {
    const newItems = items.map((item) =>
      item.id === id ? { ...item, symbol, label } : item
    );
    setItems(newItems);
    saveConfig(newItems, layout);
  };

  const updateLayout = (rows: number, cols: number, tintCards?: boolean, transparency?: number) => {
    const newLayout = { 
      rows, 
      cols, 
      tintCards: tintCards ?? layout.tintCards,
      transparency: transparency ?? layout.transparency 
    };
    
    // If we have more slots than items, add empty/default items
    // If we have fewer slots than items, we don't necessarily delete them, they just won't be shown in grid,
    // but it's better to sync items array size.
    
    const totalSlots = rows * cols;
    
    let newItems = [...items];
    
    if (totalSlots > items.length) {
      // Add empty cards
      const needed = totalSlots - items.length;
      const placeholderSymbols = ['SPY', 'QQQ', 'IWM', 'GLD', 'SLV', 'USO', 'TLT', 'HYG', 'LQD', 'EEM', 'VTI', 'BND', 'AGG', 'JNK', 'SHY'];
      
      for (let i = 0; i < needed; i++) {
        // Cycle through placeholders based on total count to avoid duplicates if possible or just be deterministic
        const symbol = placeholderSymbols[(items.length + i) % placeholderSymbols.length];
        newItems.push({
          id: crypto.randomUUID(),
          symbol: symbol,
          label: symbol
        });
      }
    } else if (totalSlots < items.length) {
       // Optionally trim, or just keep them hidden. Trimming is cleaner for "blank cards" logic.
       newItems = newItems.slice(0, totalSlots);
    }

    setLayout(newLayout);
    setItems(newItems);
    saveConfig(newItems, newLayout);
  };

  const activeItem = items.find((i) => i.id === activeId);

  if (!ready) return <div className="loading">Loading...</div>;

  return (
    <div className="app-container">
      <div className="header">
        <div className="header-title">Market Pulse</div>
        <div className="header-controls">
          <button className="icon-btn" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
            {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
          </button>
          <button className="icon-btn" onClick={() => setShowSettings(!showSettings)}>
            <Settings size={14} />
          </button>
        </div>
      </div>

      {showSettings && (
        <SettingsPanel 
          layout={layout} 
          onChange={(r, c, t, tr) => updateLayout(r, c, t, tr)} 
          onClose={() => setShowSettings(false)}
        />
      )}

      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
      >
        <div 
          className="grid-container"
          style={{
            gridTemplateColumns: `repeat(${layout.cols}, 1fr)`,
            gridTemplateRows: `repeat(${layout.rows}, 100px)`
          }}
        >
          <SortableContext items={items} strategy={rectSortingStrategy}>
            {items.map((item) => (
              <SortableTickerCard
                key={item.id}
                item={item}
                snapshot={quotes[item.symbol]}
                onUpdateSymbol={updateItemSymbol}
                tintCards={layout.tintCards}
                transparency={layout.transparency}
              />
            ))}
          </SortableContext>
        </div>
        
        <DragOverlay>
          {activeItem ? (
            <TickerCard 
              item={activeItem} 
              snapshot={quotes[activeItem.symbol]} 
              isOverlay 
              tintCards={layout.tintCards}
              transparency={layout.transparency}
            />
          ) : null}
        </DragOverlay>
      </DndContext>
    </div>
  );
};

// --- Sortable Item Wrapper ---

const SortableTickerCard = ({ item, snapshot, onUpdateSymbol, tintCards, transparency }: any) => {
  const [isEditing, setIsEditing] = useState(false);
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: item.id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
    zIndex: isDragging ? 999 : isEditing ? 1000 : 1,
  };

  return (
    <div ref={setNodeRef} style={style} {...attributes} {...listeners}>
      <TickerCard 
        item={item} 
        snapshot={snapshot} 
        onUpdateSymbol={onUpdateSymbol}
        onEditingChange={setIsEditing}
        tintCards={tintCards}
        transparency={transparency}
      />
    </div>
  );
};

// --- Ticker Card Component ---

const TickerCard = ({ 
  item, 
  snapshot, 
  isOverlay, 
  onUpdateSymbol,
  onEditingChange,
  tintCards,
  transparency
}: { 
  item: StreamItem; 
  snapshot?: QuoteSnapshotPayload; 
  isOverlay?: boolean;
  onUpdateSymbol?: (id: string, symbol: string, label: string) => void;
  onEditingChange?: (editing: boolean) => void;
  tintCards?: boolean;
  transparency?: number;
}) => {
  const [isEditing, setIsEditing] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResult[]>([]);

  const isEmpty = !item.symbol;

  const delta = snapshot ? getDelta(snapshot) : null;
  const changeClass = delta ? getDeltaClass(delta) : '';
  
  // Compute tint and transparency style
  let cardStyle: React.CSSProperties = {};
  
  // Base transparency
  if (transparency !== undefined) {
     // We apply transparency to the background color specifically
     // But since we use CSS variables for --card-bg, we might need to set it inline
     // A simple way is to set opacity of the background, but that affects text if we use opacity property.
     // Better: use rgba for background.
     // Assuming dark theme mostly, or we can use CSS variable manipulation
     // simpler approach:
     cardStyle.backgroundColor = `rgba(15, 23, 42, ${transparency / 100})`;
     // For light mode this might look weird if hardcoded, but let's stick to the requested feature
     // If we want to respect theme, we'd need to know current theme or use CSS vars with opacity.
     // Let's use a CSS var override.
     // 'rgba(var(--card-bg-rgb), opacity)' would be ideal if we had rgb vars.
     // For now, let's assume the user wants to control the alpha of the card background.
     // Since we don't have easy access to the theme color values here without more refactoring,
     // let's try to use opacity on the whole card but reset it for text? No, that's hard.
     // Let's use the existing CSS variable but override the alpha.
     // Actually, the best way is to set a CSS variable "--bg-opacity" on this element
     // and update the CSS to use it. But for now, let's try inline background with a fallback.
     
     // Let's try a style hack:
     // background: `color-mix(in srgb, var(--card-bg), transparent ${100 - transparency}%)`
     // This is modern CSS, might work in Electron (Chromium).
     cardStyle.backgroundColor = `color-mix(in srgb, var(--card-bg), transparent ${100 - transparency}%)`;
  }

  if (tintCards && delta && !isEmpty && !isEditing) {
    const alpha = transparency ? (transparency / 100) * 0.15 : 0.15; // Scale tint alpha by overall transparency
    if (delta.change > 0) {
      cardStyle = {
        ...cardStyle,
        backgroundImage: `linear-gradient(rgba(16, 185, 129, ${alpha}), rgba(16, 185, 129, ${alpha}))`,
        borderColor: 'rgba(16, 185, 129, 0.3)'
      };
    } else if (delta.change < 0) {
      cardStyle = {
         ...cardStyle,
        backgroundImage: `linear-gradient(rgba(239, 68, 68, ${alpha}), rgba(239, 68, 68, ${alpha}))`,
        borderColor: 'rgba(239, 68, 68, 0.3)'
      };
    }
  }
  
  useEffect(() => {
    if (!isEditing) {
      setQuery('');
      setResults([]);
    }
    onEditingChange?.(isEditing);
  }, [isEditing, onEditingChange]);

  // Debounced search
  useEffect(() => {
    if (!query || query.length < 2) {
      setResults([]);
      return;
    }
    const timer = setTimeout(() => {
      window.marketAPI.searchSymbol(query).then(setResults);
    }, 400);
    return () => clearTimeout(timer);
  }, [query]);

  const handleClick = () => {
    if (!isOverlay && !isEditing && onUpdateSymbol) {
      setIsEditing(true);
    }
  };

  const handleSelect = (res: SearchResult) => {
    if (onUpdateSymbol) {
      onUpdateSymbol(item.id, res.symbol, res.description || res.symbol);
    }
    setIsEditing(false);
  };

  // If empty, show placeholder styling
  if (isEmpty && !isEditing) {
      return (
        <div 
            className={`ticker-card empty ${isOverlay ? 'dnd-drag-overlay' : ''}`}
            onClick={handleClick}
            style={{ justifyContent: 'center', alignItems: 'center', cursor: 'pointer', opacity: 0.5, borderStyle: 'dashed' }}
        >
            <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>+ Add Symbol</div>
        </div>
      );
  }

  return (
    <div 
      className={`ticker-card ${isEditing ? 'editing' : ''} ${isOverlay ? 'dnd-drag-overlay' : ''}`}
      onClick={handleClick}
      style={cardStyle}
    >
      {isEditing ? (
        <div className="edit-view" onPointerDown={(e) => e.stopPropagation()}>
           <div style={{ display: 'flex', gap: 4 }}>
            <input 
              autoFocus
              className="search-input"
              placeholder="Search symbol..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setIsEditing(false);
              }}
              onClick={(e) => e.stopPropagation()}
            />
            <button className="icon-btn" onClick={(e) => { e.stopPropagation(); setIsEditing(false); }}>
              <X size={14} />
            </button>
           </div>
           <div className="search-results">
             {results.map((r) => (
               <div key={r.symbol} className="search-result-item" onClick={(e) => { e.stopPropagation(); handleSelect(r); }}>
                 <b>{r.displaySymbol}</b> - {r.description.substring(0, 15)}...
               </div>
             ))}
             {query.length > 1 && results.length === 0 && (
               <div className="search-result-item">No results</div>
             )}
           </div>
        </div>
      ) : (
        <>
          <div className="card-header">
            <span>{item.label.substring(0, 12)}</span>
            <span className={`card-delta ${changeClass}`}>
              {snapshot?.prevClose ? formatDelta(snapshot) : '--'}
            </span>
          </div>
          
          <div className="card-price">
            {snapshot ? formatPrice(snapshot.price) : '--'}
          </div>
          
          <div className="card-sparkline">
             <Sparkline 
               data={snapshot?.history ?? []} 
               positive={!delta || delta.change >= 0} 
               width={120} 
               height={30} 
             />
          </div>
          
          <div className="card-footer">
             <span>{item.symbol}</span>
             <span>{snapshot ? new Date(snapshot.lastUpdate).toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'}) : ''}</span>
          </div>
        </>
      )}
    </div>
  );
};

// --- Settings Panel ---

const SettingsPanel = ({ 
  layout, 
  onChange, 
  onClose 
}: { 
  layout: LayoutConfig; 
  onChange: (r: number, c: number) => void;
  onClose: () => void;
}) => {
  return (
    <div className="settings-overlay" onPointerDown={(e) => e.stopPropagation()}>
      <div className="header-title" style={{ marginBottom: 16, display: 'flex', justifyContent: 'space-between' }}>
        <span>Layout Settings</span>
        <X size={16} style={{ cursor: 'pointer' }} onClick={onClose} />
      </div>
      
      <div className="settings-row">
        <div className="settings-row-header">
           <label>Rows</label>
           <span>{layout.rows}</span>
        </div>
        <input 
          type="range" 
          className="slider-input" 
          value={layout.rows} 
          min={1} 
          max={15}
          step={1}
          onChange={(e) => onChange(Number(e.target.value), layout.cols)} 
        />
      </div>
      
      <div className="settings-row">
        <div className="settings-row-header">
           <label>Columns</label>
           <span>{layout.cols}</span>
        </div>
        <input 
          type="range" 
          className="slider-input" 
          value={layout.cols} 
          min={1} 
          max={15}
          step={1}
          onChange={(e) => onChange(layout.rows, Number(e.target.value))} 
        />
      </div>

      <div className="settings-row">
        <div className="settings-row-header" style={{ marginBottom: 4 }}>
           <label>Card Tinting</label>
           <input 
             type="checkbox"
             checked={!!layout.tintCards}
             onChange={(e) => onChange(layout.rows, layout.cols, e.target.checked)}
             style={{ accentColor: 'var(--accent-color)' }}
           />
        </div>
        <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
           Color background based on price change
        </div>
      </div>

      <div className="settings-row">
        <div className="settings-row-header">
           <label>Transparency</label>
           <span>{100 - (layout.transparency ?? 95)}%</span>
        </div>
        <input 
          type="range" 
          className="slider-input" 
          value={100 - (layout.transparency ?? 95)} 
          min={0} 
          max={100}
          step={5}
          onChange={(e) => onChange(layout.rows, layout.cols, layout.tintCards, 100 - Number(e.target.value))} 
        />
      </div>
    </div>
  );
};

// --- Helpers ---

function formatPrice(price: number) {
  if (Math.abs(price) >= 1000) return price.toLocaleString(undefined, { maximumFractionDigits: 2, minimumFractionDigits: 2 });
  if (Math.abs(price) >= 1) return price.toFixed(2);
  return price.toFixed(4);
}

function getDelta(snapshot: QuoteSnapshotPayload) {
  if (!snapshot.prevClose) return null;
  const change = snapshot.price - snapshot.prevClose;
  const percent = (change / snapshot.prevClose) * 100;
  return { change, percent };
}

function formatDelta(snapshot: QuoteSnapshotPayload) {
  const delta = getDelta(snapshot);
  if (!delta) return '--';
  const sign = delta.change >= 0 ? '+' : '';
  return `${sign}${delta.percent.toFixed(2)}%`;
}

function getDeltaClass(delta: { change: number } | null) {
  if (!delta) return '';
  return delta.change > 0 ? 'is-up' : delta.change < 0 ? 'is-down' : '';
}

export default App;
