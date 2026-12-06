# Testing

All three workspace packages (`shared`, `server`, `client`) run tests via Vitest.

- Run all tests from the repo root: `npm test`
- Run strict typechecking across all packages: `npm run typecheck`
- Run a full production build: `npm run build`
- For bug reports: add a failing regression test first, then fix until `npm test` and `npm run build` pass.
