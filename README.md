# Glimpse

Explain anything on screen. Select text or snip any area of a page and get an instant, streamed
**explanation**, **simplification**, **translation** or **summary**, right where you're reading.

Glimpse is a Chrome extension (Manifest V3) backed by a small streaming API server that calls
Claude. The server holds the API key, caches answers and enforces rate limits, so the extension
ships no secrets.

## How it works

```
┌──────────── Chrome ────────────┐          ┌──────── apps/server ─────────┐
│ content script (shadow DOM UI) │  port    │ Fastify                      │
│  selection button · snip · panel ──────▶ background ──HTTPS/SSE──▶ /v1/glimpse ──▶ Claude
│ popup (actions + settings)     │  worker  │ JWT auth · cache · rate limit│
└────────────────────────────────┘          └──────────────────────────────┘
```

- **Text**: select text, then click the floating Glimpse button, press `Alt+Shift+G`, or
  right-click → Glimpse.
- **Snip**: press `Alt+Shift+S` (or use the popup or right-click menu) and drag over any area:
  images, charts, code, PDFs, video frames.
- Answers stream into a draggable panel. Switch modes or target language in place, copy, or
  regenerate.
- Each install gets an anonymous token, so there's no sign-up. Identical requests are served from
  the cache.

## Repository layout

| Path              | What                                                                |
| ----------------- | ------------------------------------------------------------------- |
| `apps/extension`  | Chrome extension: background worker, content script UI, popup       |
| `apps/server`     | Fastify API: anonymous auth, streaming `/v1/glimpse`, cache, limits |
| `packages/shared` | Request schemas, modes/languages, SSE encoder/parser shared by both |

## Getting started

Requires Node ≥ 20.11 (see `.nvmrc`) and Chrome ≥ 116.

```bash
npm install

# 1. Configure the server
cp apps/server/.env.example apps/server/.env
#    set ANTHROPIC_API_KEY and AUTH_SECRET (openssl rand -base64 48)

# 2. Run the API (http://localhost:8787)
npm run dev:server

# 3. Build the extension in watch mode (in another terminal)
npm run dev:ext
```

Then open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select
`apps/extension/dist`. After code changes, click the reload icon on the extension card.

The popup shows a green **Online** dot when the extension can reach the server.

## Scripts

| Command                                 | Does                                                  |
| --------------------------------------- | ----------------------------------------------------- |
| `npm run dev:server`                    | API with hot reload (reads `apps/server/.env`)        |
| `npm run dev:ext`                       | Extension build in watch mode → `apps/extension/dist` |
| `npm run build`                         | Production build of server and extension              |
| `npm test`                              | Unit tests (Vitest)                                   |
| `npm run ci`                            | Format check, lint, typecheck, tests, build           |
| `npm run package -w @glimpse/extension` | Build and zip the extension for the Chrome Web Store  |

## Deploying

**Server**: `npm run build -w @glimpse/server`, then run `node apps/server/dist/index.js` with
`NODE_ENV=production`. Production requires `REDIS_URL` (shared cache and rate limits across
instances). Set `ALLOWED_ORIGINS` to your published extension's origin
(`chrome-extension://<id>`), and set `TRUST_PROXY=true` behind a load balancer. All options are
documented in [`apps/server/.env.example`](apps/server/.env.example).

**Extension**: build against your deployed API, then upload the zip:

```bash
GLIMPSE_API_URL=https://api.example.com npm run package -w @glimpse/extension
# → apps/extension/glimpse-<version>.zip
```

The API origin is baked into the build and added to the manifest's host permissions.

## Privacy

Glimpse only sends content when you ask it to: the selected text or snipped image, plus the page
title and hostname for Explain/Summarise. Apart from a one-time anonymous registration (a random
install ID), nothing is sent in the background. Settings sync through your Chrome profile.
