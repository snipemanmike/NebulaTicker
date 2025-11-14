# Market Pulse Ribbon

> Rename the repo however you like — this readme assumes **Market Pulse Ribbon** as a placeholder.

An Electron + React ticker that floats across the top of your monitor like a translucent trading desk ribbon. It streams equities, crypto, metals, and commodities directly from Finnhub, hydrates sparklines locally, and pins itself on monitor three (or the highest monitor available) so you can keep the market in sight while you work.

![screenshot](docs/image.png "sample layout")

## Highlights

- **Always-on-top ribbon** – frameless, transparent BrowserWindow sized to 300 px tall and stretched across monitor 3.
- **Live quotes** – Finnhub WebSocket stream drives prices, deltas, and sparkline history without extra API calls.
- **Customizable lineup** – edit `config.json` to add/remove symbol groups; the UI automatically flattens them into a single row of cards.
- **Bond support** – optional FRED polling keeps Treasury yields in sync (UI currently hides bonds, but data still flows for future panels).
- **Type-safe shared contracts** – renderer, main, and preload share TypeScript types through `shared/types.ts`.

## Requirements

- Node.js 18+
- Finnhub API key (streaming + REST bootstrap)
- FRED API key (optional, for Treasury yields)

## Setup

1. **Install dependencies**
   ```powershell
   npm install
   ```
2. **Configure symbols & API keys**
   - Copy `config.example.json` to `config.json`.
   - Set `finnhub_api_key` and `fred_api_key`.
   - Edit the `streams` array to pick the symbols and labels you want in the ribbon.
   - `bond_series` is optional; keep or remove depending on future UI plans.
3. **Run in development**
   ```powershell
   npm run dev
   ```
   This launches:
   - `vite dev` for the renderer
   - `tsc --watch` for the Electron main/preload bundle
   - `nodemon` to restart Electron whenever the compiled code changes
4. **Build production bundle**
   ```powershell
   npm run start   # builds renderer + electron, then launches the packaged Electron app
   ```

## Scripts

| Command              | Description |
| -------------------- | ----------- |
| `npm run dev`        | Concurrent dev server + Electron watcher |
| `npm run build`      | Builds renderer & Electron bundles |
| `npm run build:renderer` | Production Vite build |
| `npm run build:electron` | Compile Electron main/preload TS (outputs to `dist-electron/`) |
| `npm run start`      | Build everything and run Electron |

## Configuration Notes

- Symbols use Finnhub notation (`SPY`, `BINANCE:BTCUSDT`, `OANDA:XAU_USD`, etc.).
- Cards are rendered in the order defined in `streams`; the UI intentionally hides the last entry to keep spacing clean on the 300 px ribbon.
- Change the height or target monitor in `electron/main.ts` (`WIDGET_HEIGHT` and `TARGET_DISPLAY_INDEX`).
- Adjust card sizing, colors, and typography in `src/styles.css`.

## Architecture

- `electron/main.ts` – loads config, starts Finnhub stream + FRED poller, manages history, and exposes IPC endpoints.
- `electron/preload.ts` – context bridge exposing `marketAPI` (`requestInitial`, `onQuoteUpdate`, `onBondUpdate`).
- `src/App.tsx` – minimal React UI that flattens stream configs into a single ticker row of cards.
- `shared/types.ts` – shared interfaces for payloads and configs.

## Known Limitations

- Finnhub free plans allow one WebSocket connection at a time.
- Transparency + always-on-top can behave differently on some GPUs; if the ribbon renders black, try disabling GPU acceleration or adjust `frame/transparent` flags.
- Bonds are fetched but currently hidden; surface them in the UI if needed.

## License

MIT — see `LICENSE`.
