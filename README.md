# TreeChat — Branching Chat UI

TreeChat is a web chat application that renders all conversation branches side by side. Editing a user message, retrying an assistant response, or sending a prompt to multiple models creates sibling branches that remain visible together.

![TreeChat screenshot](client/public/screenshots/feb26-exmp.png)

## Architecture

- `shared/` (`@treechat/shared`): Shared TypeScript types, append-only JSONL tree materialization (including non-destructive `delete` tombstones), prompt context path builder, and subtree column span calculation.
- `server/` (`@treechat/server`): Express API with a Pi-style append-only JSONL session store (`~/.treechat/data/sessions/<id>.jsonl`), an in-memory cached OpenRouter model registry, and an atomic Server-Sent Events (SSE) turn engine supporting parallel multi-model streaming and per-stream cancellation.
- `client/` (`@treechat/client`): React + Vite UI that separates tree topology from frame-batched per-node streaming content so only actively streaming messages re-render.

## Quickstart

Prerequisites: Node.js 20+.

1. Install dependencies from the repository root:

```bash
npm install
```

2. Run in development (two terminals):

```bash
npm run dev:server   # API on http://localhost:8787
npm run dev:client   # UI on http://localhost:5173
```

3. Open `http://localhost:5173`.

By default, the server runs in mock mode when no API key is configured. To call real models, add `OPENROUTER_API_KEY` or `OPENAI_API_KEY` to `server/.env` (see `docs/CONFIG.md`).

## Single-Process Node Web Hosting

Build all packages and serve the built client directly from Express:

```bash
npm run build
npm start
```

Data is stored on disk at `~/.treechat/data` by default (override with `TREECHAT_DATA_DIR`).

## Tests & Typecheck

```bash
npm run typecheck
npm test
```
