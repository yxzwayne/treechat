# Configuration (Env + Storage)

The server loads environment variables via `dotenv` (put secrets in `server/.env`, which is gitignored).

Common variables:

- `TREECHAT_DATA_DIR` (defaults to `~/.treechat/data`)
- `OPENROUTER_API_KEY` (preferred) or `OPENAI_API_KEY`
- `OPENROUTER_BASE_URL` (defaults to `https://openrouter.ai/api/v1`)
- `OPENROUTER_SITE_URL`, `OPENROUTER_APP_NAME` (OpenRouter attribution headers)
- `OPENROUTER_MODELS_TTL_MS` (catalog refresh interval in milliseconds, defaults to `60000`)
- `USE_MOCK=1` (stream chat responses locally in mock mode)
- `PORT` (defaults to `8787`)
- `SERVE_CLIENT=1` (serve built `client/dist` static files from Express)
- `STATIC_DIR` (optional override for the static client bundle path)

Notes:

- If `USE_MOCK` is unset and no API key is configured, the server defaults to mock mode.
- Conversations are stored as append-only JSONL files under `$TREECHAT_DATA_DIR/sessions/<uuid>.jsonl`. Deleting a message appends a non-destructive `delete` tombstone entry that hides the node and its descendants from both backend context assembly and the UI.
- Model configuration and cached OpenRouter catalog data live under `$TREECHAT_DATA_DIR/models/`. The server refreshes the catalog at startup and on the configured interval, even when no one is using the app. If OpenRouter is unavailable, TreeChat keeps serving the last successful catalog.
