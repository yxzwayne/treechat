# Build & Development

This repository uses npm workspaces with three packages: `shared/`, `server/`, and `client/`.

## Install

```bash
npm install
```

## Local Development

Run server and client in separate terminals:

- Server: `npm run dev:server` (defaults to `PORT=8787`)
- Client: `npm run dev:client` (defaults to `5173`; Vite proxies `/api/*` to `http://localhost:8787`)

## Production Build & Standard Node Hosting

```bash
npm run build
npm start
```

`npm start` launches the compiled Express server with `SERVE_CLIENT=1`, serving the static `client/dist` bundle alongside `/api/*` and `/health`.
