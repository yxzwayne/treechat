# Test Instance & Curated Mock Fixtures

Use the test instance whenever an agent or developer wants to inspect every UI element, interaction, and edge case offline without touching real conversations in `~/.treechat/data`.

## Start the Test Instance

```bash
npm run build
npm run test-instance
```

This freshly seeds `.test-instance-data/` (gitignored) with deterministic JSONL sessions and an offline OpenRouter model catalog, then launches a single Node server on `http://localhost:8788` running in deterministic mock streaming mode.

## Deterministic Routes

| Route | What It Exercises |
| --- | --- |
| `/` | New draft chat, empty composer, model selector, Send / Send all, theme toggle, left sidebar |
| `/c/00000000-0000-4000-8000-000000000001` | Multi-branch showcase: 3 parallel model columns, rich Markdown, non-leaf branch reply trigger, edited sibling user prompts, `complete`, `aborted` ("Stopped"), `error` banner, long system prompt in Settings, and a hidden tombstoned subtree |
| `/c/00000000-0000-4000-8000-000000000002` | Long user message collapse/expand (`Maximize2`/`Minimize2`), long unbreakable URL wrapping, fenced code blocks |
| `/c/00000000-0000-4000-8000-000000000003` | Empty persisted conversation banner + initial Composer |
| `/c/00000000-0000-4000-8000-000000000004` | Null summary (`Untitled`) for testing inline rename and 100-character validation |
| `/c/00000000-0000-4000-8000-000000000005` | Deep multi-level branching tree for horizontal scrolling and `--extra-cols` column spacing |
| `/settings` | Settings page (enabled models overview, editable system prompt, low-visibility Design System link at bottom) |
| `/models` | Offline catalog search across 12 curated models and 7 providers, enable/remove model, and default model radio toggle |
| `/design-system` | Interactive gallery of every shadcn/ui component, token, variant, and TreeChat composite state in light and dark themes |

## Mock Streaming Triggers

When sending a message in the test instance:

- Any normal text streams a multi-line Markdown response with a blockquote, list, and code fence.
- Include `[slow]` in your message to stream slowly (~160 ms/token) so you can click **Stop** mid-stream and inspect the `Stopped` badge and partial persistence.
- Include `[error]` in your message to stream a partial prefix and then emit an SSE `error` event so you can inspect the inline error banner.
