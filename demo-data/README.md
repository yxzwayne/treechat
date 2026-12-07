# Public demo conversations

These examples adapt themes from local TreeChat conversations. The prompts and responses were rewritten for the demo. Their IDs and ordering timestamps were generated for these fixtures. The sample responses are illustrative and have no model attribution.

- **What should an AI reading companion do?** The showcase compares three responses to one prompt and includes two follow-ups on the middle branch.
- **How does an agent learn from a win?** Three explanations cover demonstrations, delayed rewards, and varied opponents, with follow-ups that turn the discussion into a small experiment.
- **What makes an assistant feel consistent?** Two versions of a question show how editing a prompt creates a sibling branch and preserves the original discussion.

The `sessions/` files use TreeChat's native JSON Lines format. Run the public demo from the repository root to open the reading companion example:

```sh
npm run build
PORT=8790 npm run demo
```

Open [the local demo](http://localhost:8790) and select the middle branch to see both neighbors. Each visitor who edits or sends a reply gets a private temporary copy of the examples.

## Deploy to Render

Connect the `public-demo` branch using `render.yaml`. It creates one free Node web service and declares `treechat.yxzwayne.com` as a custom domain. In Cloudflare, add a DNS-only CNAME named `treechat` pointing at the service's assigned `onrender.com` hostname, then verify the domain in Render. [Render's Cloudflare DNS instructions](https://render.com/docs/configure-cloudflare-dns)

Set `OPENROUTER_DEMO_API_KEY` in the service's environment to enable live replies. Use a dedicated demo key. The server pins two free model IDs and asks OpenRouter for zero-cost endpoints. Each outbound attempt, including a retry, counts toward the limit of four per browser session per UTC day. The service also limits each network address to 12 attempts per UTC day and the whole demo to 16 per minute and 40 per UTC day.

Render Free uses an ephemeral filesystem. Visitor edits and the application's counters reset on service restart. OpenRouter also enforces its own account quota. The sample chats load on every start and are available when the key is absent or the live quota is exhausted. [Render Free service limits](https://render.com/docs/free), [OpenRouter rate limits](https://openrouter.ai/docs/api_reference/limits)
