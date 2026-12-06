# Repository Guidelines

TreeChat is a minimal branching web chat application with a shared TypeScript tree module (`shared/`), an Express/TypeScript API server (`server/`), and a React/Vite/TypeScript client (`client/`), storing each conversation as an append-only JSONL tree on disk.

## Essentials

- Managed as a single npm workspaces repo at the root (`npm ci` / `npm install` from repo root).
- Build/dev commands: `docs/BUILD.md`
- TypeScript + code style notes: `docs/TYPESCRIPT.md`
- Testing approach (including bugfix workflow): `docs/TESTING.md`
- Env/storage configuration: `docs/CONFIG.md`
- Commit/PR expectations: `docs/CONTRIBUTING.md`
