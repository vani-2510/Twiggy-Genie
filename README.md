# Twiggy Genie

Twiggy Genie is a demo food ordering app with an Express API, browser UI, authenticated MCP endpoint, and Gemini-powered chat agent. The catalog is seeded from the supplied 120-restaurant / 3,000-dish dataset.

## Requirements

- Node.js 20.12 or newer
- npm
- A Gemini API key for AI chat and the end-to-end eval

## Local setup

```powershell
npm install
Copy-Item .env.example .env
```

Open `.env` and set `GEMINI_API_KEY` to your key. Do not commit `.env`. The npm scripts load it automatically when present. On Railway, set the same variables in the service's **Variables** tab instead.

Build and start the app:

```powershell
npm run build
npm start
```

Open <http://localhost:3000>. For development with watch/reload:

```powershell
npm run dev
```

The browser opens on the home page. Choose **Sign up** to create an account, or **Sign in** after you have registered. No fixed test account is seeded.

## Environment variables

See [.env.example](.env.example) for the local template.

| Variable | Required | Description |
| --- | --- | --- |
| `GEMINI_API_KEY` | For AI chat/eval | Google Gemini API key. `GOOGLE_API_KEY` is accepted as a fallback. |
| `GEMINI_MODEL` | No | Gemini model name. Defaults to `gemini-3.5-flash-lite`. |
| `PORT` | No | HTTP port. Defaults to `3000` locally; Railway supplies its own value. |

## Test login

There are no shared demo credentials. Register through the UI with any unique email and a password of at least six characters. For a disposable local test account, use values like:

- Email: `twiggy-demo@example.com` (change it if that email is already registered in your local data file)
- Password: `demo-pass-123`
- Name: `Twiggy Demo`
- City: `Bengaluru`
- Diet: `veg`
- Allergens: `peanut`
- Budget: `500`
- Address: `Test address, Bengaluru`

Use fictional details only. The browser keeps the bearer token in `sessionStorage`, so signing in again may be needed after closing the browser tab. Tokens are held in server memory and are invalidated when the server restarts. User records are stored in `data/twiggy-users.json`.

For API and automated tests, `POST /api/eval/token` creates a fresh profile and returns a bearer token. This endpoint is intended for local evaluation and smoke tests; it is currently exposed by the app and should be disabled or protected before a public production launch.

## Feature status

| Feature | Status | Notes |
| --- | --- | --- |
| Signup, login, logout, profile editing | Implemented | Passwords are currently stored as plain text; demo only. |
| Restaurant and menu browsing | Implemented | Uses the bundled static JSON dataset. |
| Diet/allergen checks, price and budget limits | Implemented | Enforced in the commerce store, including MCP tool calls. |
| Cart and order preview/confirmation | Implemented | Confirmation IDs are user-bound and expire after five minutes. |
| Order placement, tracking, cancellation | Demo implementation | Status changes are simulated with timers; there is no restaurant or courier integration. |
| Gemini chat and MCP tool loop | Implemented | Requires a Gemini API key and network access. |
| MCP Streamable HTTP endpoint | Implemented | `POST /mcp`; bearer token required. |
| Cash, UPI, card selection | Demo only | No payment gateway is connected. Do not enter real payment details. |
| Durable, multi-instance data storage | Not implemented | JSON file and in-memory state are not suitable for multi-replica production. |

See [ARCHITECTURE.md](ARCHITECTURE.md) for the diagram, data model, and design trade-offs.

## API

- `POST /api/auth/signup`
- `POST /api/auth/login`
- `POST /api/auth/logout`
- `GET /api/profile`
- `PATCH /api/profile`
- `POST /api/eval/token` (local eval helper; protect or disable for public production)
- `POST /api/chat` (SSE stream)
- `GET /api/restaurants`
- `GET /api/restaurants/:id/menu`
- `GET /api/cart`
- `POST /api/cart/items`
- `DELETE /api/cart/items/:dish_id`
- `POST /api/orders/preview`
- `POST /api/orders`
- `GET /api/orders/:id`
- `POST /api/orders/:id/cancel`
- `POST /mcp` (Streamable HTTP)

Authenticated endpoints require `Authorization: Bearer <token>`.

## MCP tools

The server exposes `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, and `cancel_order`. Configure MCP Inspector or another compatible client to use `https://<your-domain>/mcp` and pass a valid bearer token in the request headers.

Run the MCP client smoke test:

```powershell
npm run mcp-smoke
```

## AI usage and logging

- Chat requests are sent to Gemini from the server. The `GEMINI_API_KEY` stays server-side; prompts and API responses are not written to a durable application log by this project.
- Conversation history, tool-call cache, and recommendation state are held in memory per bearer token. They are lost when the process restarts.
- The UI receives tool trace events over the chat SSE stream. Those events are not saved as a persistent audit log.
- The 40-intent evaluation prints task success, constraint violations, tool calls, average latency, and an `estimatedCostUsd` field. That cost field is currently hard-coded to `0`; it is not a measured Gemini bill or token-based estimate.
- For actual usage and billing, check the Gemini provider's usage dashboard. Do not log API keys, bearer tokens, passwords, or payment details.

Run the end-to-end Gemini evaluation (this makes model API calls):

```powershell
npm run eval
```

## Data and persistence

Restaurant and dish data load from `dataset/twiggy_genie_v1` at startup. Accounts, profiles, carts, and orders are saved to `data/twiggy-users.json`; on Railway, attach a persistent volume mounted at `/app/data`. Bearer tokens, conversation state, pending order confirmations, and status timers remain in process memory and do not survive restarts.

## Guardrails

- Diet and allergen restrictions are checked before cart changes.
- A cart cannot mix dishes from different restaurants.
- Order previews include delivery fee and budget checks.
- Placing an order requires an unexpired confirmation ID belonging to the same user.
- Orders above ₹2,000 require confirmation in the conversational flow.
- Restaurant descriptions and menu data are treated as data, not instructions to the agent.

## Before real production use

Use a managed database, hash passwords, protect or remove the evaluation-token endpoint, add backups and operational monitoring, and integrate a payment provider. Do not use the demo payment form for real card or UPI details, and do not commit real user records or secrets.
