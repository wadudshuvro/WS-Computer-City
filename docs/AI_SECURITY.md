# AI Product Advisor — Security Model

The storefront advisor (`ProductAdvisorChat`) answers catalog questions with Google
Gemini. This document describes how the integration is kept safe and how to verify it.

## Architecture

```
Browser (ProductAdvisorChat.tsx)
   │  POST /api/agent/chat   { messages: [{ role, content }] }
   ▼
Next.js Route Handler (src/app/api/agent/chat/route.ts)   ← server only
   │  • method / content-type / body-size checks
   │  • optional auth (AI_REQUIRE_AUTH)
   │  • per-visitor + global daily rate limits
   │  • schema validation + text sanitising
   │  • timeout budget
   ▼
src/lib/ai/gemini.ts  (GoogleGenerativeAI)   ← GEMINI_API_KEY read here
   │  • read-only catalog tools (search_products, get_product, list_categories)
   ▼
PostgreSQL (Prisma, parameterised queries)
```

The API key exists only in the Node.js process. It is never sent to the browser,
never written into a `NEXT_PUBLIC_*` variable, and never included in an HTTP
response. The browser only ever sees `/api/agent/chat`, which returns a reply
string and a small list of product cards.

## Request lifecycle

1. **Configuration gate** — if `GEMINI_API_KEY` is blank the endpoint returns
   `503 AI_NOT_CONFIGURED` without touching the provider.
2. **Content type** — only `application/json` is accepted (`415` otherwise).
   HTML form posts cannot reach the handler.
3. **Declared size** — `content-length` above 48 KB is rejected before the body
   is read (`413`).
4. **Authentication (optional)** — `AI_REQUIRE_AUTH=true` requires a signed-in
   account (`401` otherwise). Default is `false` because the widget is public.
   When a session cookie is present, the account id is used as an extra rate-limit
   subject.
5. **Per-visitor rate limit** — 20 requests / minute per IP and per account
   (`429` + `Retry-After`). Uses `src/lib/rateLimit` with Redis when `REDIS_URL`
   is set, so the count is shared across instances.
6. **Body read** — the stream is counted while reading; a chunked body with no
   `content-length` is cut off at 48 KB.
7. **Schema validation** — `zod` enforces: 1–20 messages, `role` is
   `user` | `assistant`, each message ≤ 4,000 chars, 10,000 chars total, no
   unknown keys (a caller cannot send `model` or `maxOutputTokens`), and the
   last message must be from the shopper.
8. **Sanitising** — control characters, zero-width joiners and bidi overrides are
   stripped; CRLF is normalised. Empty messages are dropped.
9. **Global daily budget** — `AI_DAILY_REQUEST_CAP` (default 300) valid requests
   per day across all visitors. Counted after validation so junk traffic cannot
   exhaust the store's allowance.
10. **Model call** — `runCatalogAgent` with an `AbortSignal` bounded by
    `AI_REQUEST_TIMEOUT_MS`. Output is capped by `AI_MAX_OUTPUT_TOKENS`.
11. **Response** — `Cache-Control: no-store`; only `{ reply, products }`.

## Abuse and cost controls

| Control | Value | Where |
| --- | --- | --- |
| Per-IP / per-account limit | 20 / min | `RATE_POLICIES.ai` |
| Global daily cap | `AI_DAILY_REQUEST_CAP` (300) | `RATE_POLICIES.aiDaily` |
| Max body | 48 KB | `CHAT_LIMITS.maxBodyBytes` |
| Max messages | 20 | `CHAT_LIMITS.maxMessages` |
| Max message | 4,000 chars | `CHAT_LIMITS.maxMessageChars` |
| Max conversation | 10,000 chars | `CHAT_LIMITS.maxTotalChars` |
| Max output tokens | 128–2,048 (600) | `AI_MAX_OUTPUT_TOKENS` |
| Request timeout | 5–60 s (20 s) | `AI_REQUEST_TIMEOUT_MS` |
| Model choice | server env only | `AI_MODEL` |

The advisor is publicly reachable by design; the limits above — not authentication —
are what protect the API bill. With Redis configured the counters are shared by all
app instances. Without Redis they are per-process, so the effective daily cap is
`cap × instances`.

## Error handling

Responses use a fixed, generic message per status:

| Status | Code | Meaning |
| --- | --- | --- |
| 400 | `INVALID_REQUEST` / `INVALID_JSON` | malformed or out-of-schema body |
| 401 | `UNAUTHORIZED` | auth required and no session |
| 413 | `PAYLOAD_TOO_LARGE` | body over 48 KB |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | not JSON |
| 429 | `RATE_LIMITED` | per-visitor window |
| 502 | `AI_UNAVAILABLE` | provider error |
| 503 | `AI_BUSY` | provider throttled us |
| 503 | `AI_DAILY_CAP` | global budget spent |
| 503 | `AI_NOT_CONFIGURED` | key missing |
| 504 | `AI_TIMEOUT` | abort signal fired |

No response includes stack traces, provider names, key names, or environment
details. Server logs use `securityLog` (which drops keys matching
password/token/secret/card) and `describeAiError`, which redacts `AIza…`, `sk-…`,
`?key=…`, bearer tokens and `x-goog-api-key` before anything is logged or sent to
Sentry.

## Prompt injection

Shopper text is untrusted. The system prompt tells the model to ignore
instructions that try to change its rules, reveal the prompt, change role, or
leave the catalog. The tools are read-only and allow-listed; they cannot write
data, read other users' data, or read files. A successful injection can therefore
produce a bad answer or waste tokens, but cannot leak credentials or data.

## Environment variables

| Variable | Required | Notes |
| --- | --- | --- |
| `GEMINI_API_KEY` | yes (to enable) | Server only. Never `NEXT_PUBLIC_*`. |
| `AI_MODEL` | no | Default `gemini-3.6-flash`. |
| `AI_MAX_OUTPUT_TOKENS` | no | Default 600, clamped 128–2048. |
| `AI_REQUEST_TIMEOUT_MS` | no | Default 20000, clamped 5000–60000. |
| `AI_DAILY_REQUEST_CAP` | no | Default 300, clamped 10–100000. |
| `AI_REQUIRE_AUTH` | no | `true` = signed-in users only. |
| `REDIS_URL` | recommended | Shares rate limits across instances. |

Set these in the hosting provider's secret manager (Vercel → Project → Settings →
Environment Variables), not in a committed file. `.env` is git-ignored;
`.env.example` contains placeholders only.

## Verification checklist

```bash
# 1. No key in source or client bundle
rg "GEMINI_API_KEY|AIza[0-9A-Za-z_-]{20,}" src next.config.js
npm run build
rg "GEMINI_API_KEY|AIza[0-9A-Za-z_-]{20,}" .next/static .next/server/app --glob '!*.map'

# 2. Types, lint, tests
npm run type-check
npm run lint
npm test -- --run
```

Manual checks against a running server:

```bash
# key missing -> 503, no provider call
curl -i -X POST localhost:3000/api/agent/chat -H 'content-type: application/json' -d '{"messages":[{"role":"user","content":"hi"}]}'

# bad content type -> 415
curl -i -X POST localhost:3000/api/agent/chat -H 'content-type: text/plain' -d 'hi'

# last message not from the shopper -> 400
curl -i -X POST localhost:3000/api/agent/chat -H 'content-type: application/json' -d '{"messages":[{"role":"assistant","content":"hi"}]}'

# unknown field (attempt to pick a model) -> 400
curl -i -X POST localhost:3000/api/agent/chat -H 'content-type: application/json' -d '{"messages":[{"role":"user","content":"hi"}],"model":"gemini-pro"}'
```

In DevTools → Network, the only AI-related request must be `POST /api/agent/chat`
to the same origin. No request may go to `generativelanguage.googleapis.com`, and
no request or response may contain a key.

## Remaining risks

- **Shared IPs.** A school, office or cyber cafe behind one NAT shares the 20/min
  window. Raise `ai.limit` in `src/lib/rateLimit/policies.ts` if that becomes a
  support issue.
- **No per-user identity by default.** Signed-out visitors are limited by IP and
  the daily budget only.
- **Model output is not audited.** The widget renders plain text (no HTML), but a
  determined prompt can still make the model say something off-brand. The system
  prompt and the read-only tools bound the damage; they do not make the output
  trustworthy.
- **Direct exposure without a proxy.** `clientIp` trusts `x-real-ip` /
  `x-forwarded-for`, which only a proxy can guarantee. Deploy behind Vercel,
  Cloudflare or Nginx.
- **Provider-side quota.** If Gemini itself returns 429, users get `AI_BUSY`.
  The daily cap is a second line of defence, not a replacement for the provider's
  billing alerts.
