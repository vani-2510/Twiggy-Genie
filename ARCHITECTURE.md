# Twiggy Genie Architecture

## Overview

Twiggy Genie is a single Node.js/Express service. It serves the browser app, exposes a bearer-token commerce API and MCP endpoint, and calls Gemini for conversational ordering. Restaurant and dish data is loaded from JSON files at startup. User accounts, carts, and orders are saved to a JSON file.

## Architecture diagram

```mermaid
flowchart LR
    Browser[Browser UI\npublic/] -->|HTTPS, REST, SSE| Express[Express server\nsrc/server.ts]
    MCPClient[External MCP client] -->|POST /mcp\nBearer token| Express
    Express --> Store[Commerce store\nsrc/store.ts]
    Express --> Agent[Chat agent\nsrc/agent.ts]
    Agent -->|Gemini API\nGEMINI_API_KEY| Gemini[Google Gemini]
    Agent -->|Streamable HTTP\nBearer token| MCP[MCP server\nsrc/mcp.ts]
    MCP --> Store
    Store --> Dataset[Restaurant and dish JSON\ndataset/twiggy_genie_v1]
    Store --> UserFile[(data/twiggy-users.json)]
    Agent -. conversation state in memory .-> Runtime[(Node process memory)]
    Store -. tokens and pending confirmations in memory .-> Runtime
```

The browser and external MCP clients both reach the same Express service. The chat agent uses an MCP client to call tools on the service's `/mcp` endpoint. MCP tools delegate commerce operations to the same store used by the REST API.

## Main request flows

### Chat and ordering

1. The browser sends an authenticated request to `POST /api/chat`.
2. Express validates the bearer token and starts a server-sent events (SSE) response.
3. The agent sends the conversation to Gemini. Gemini may request a commerce tool.
4. The agent calls the app's MCP endpoint with the user's bearer token. The MCP server invokes store operations such as restaurant search, cart updates, or order preview.
5. Tool results go back through the agent to Gemini. The agent streams messages and UI events to the browser.
6. An order preview creates a short-lived, user-bound confirmation ID. Placing the order requires that ID and a payment method.

Diet, allergen, price, restaurant-open, order ownership, and confirmation checks run in the store, so they also apply to MCP calls.

### Data loading and persistence

- Restaurant and dish JSON is read synchronously from `dataset/twiggy_genie_v1` when the server starts. ID maps are built for lookup.
- Users, profiles, carts, and orders are loaded from `data/twiggy-users.json` at startup and synchronously rewritten after mutations.
- The service expects these paths relative to its working directory. On Railway, mount persistent storage at `/app/data` to preserve the user file across restarts.

## Data model

| Entity | Important fields | Relationship and purpose |
| --- | --- | --- |
| `Profile` | name, diet, allergens, city, budget, address, lat/lng | Belongs to a user; drives filtering and delivery estimates. |
| `Restaurant` | id, name, city, cuisine, location, rating, open status | One restaurant has many dishes. Seeded dataset record. |
| `Dish` | id, restaurant_id, name, veg type, Jain flag, allergens, price, prep time | References one restaurant; used for search and cart items. |
| `User` (internal) | id, optional email/password, profile, cart, orders | Stored in `data/twiggy-users.json`. Password is currently stored as plain text. |
| `Cart` | items, subtotal, optional max item price | Held on the user. Each item carries dish and restaurant snapshots; a cart is restricted to one restaurant at preview time. |
| `Order` | id, user_id, status, items, total, timestamps, delivery and payment fields | Belongs to a user; appended to that user's persisted order list. Payment reference is masked. |
| `Confirmation` | id, user_id, cart snapshot, expiry, total, delivery details | Temporary in-memory record; expires after five minutes and is required to place an order. |
| Bearer token | opaque random token mapped to user ID | Held in memory; currently not persisted across process restarts. |

Restaurant and dish records are dataset entities rather than database tables. The app currently has no relational database or external payment processor.

## Deployment configuration

- **Build:** `npm run build`
- **Start:** `npm start`
- **Required secret:** `GEMINI_API_KEY` (or `GOOGLE_API_KEY`)
- **Optional setting:** `GEMINI_MODEL`; defaults in `src/agent.ts`
- **Port:** read from Railway's `PORT` environment variable, with local fallback `3000`
- **Persistent file:** mount a Railway volume at `/app/data` for `twiggy-users.json`
- **Public routes:** the Express service serves `public/`, the `/api/*` endpoints, and `/mcp`

## Design trade-offs and limitations

| Choice | Benefit | Cost or limitation |
| --- | --- | --- |
| One Express process serves UI, API, MCP, and agent | Simple deployment and shared store/guardrails | Components scale and restart together; a service restart affects all traffic. |
| JSON dataset loaded into memory | Easy to inspect and fast for the supplied static catalog | Catalog updates require a deploy/restart; no database queries or live inventory. |
| JSON file for users, carts, and orders | Minimal setup and straightforward demo persistence | Synchronous whole-file writes are not safe for concurrent replicas and are not a production database. Use a managed database for real usage. |
| In-memory bearer tokens, conversations, confirmations, and timers | Simple runtime state and fast access | These are lost on restart and are not shared across replicas. Users must log in again; pending confirmations and simulated order timers reset. |
| Gemini makes conversational decisions while MCP tools execute actions | Natural language flow with a typed tool boundary and store-enforced checks | Requires an external Gemini API key and network access; model latency, availability, and usage cost affect chat. |
| SSE streams agent events to the browser | Supports live responses and tool progress | The host and any proxy must allow long-lived HTTP responses. |
| Simulated payment methods and order status progression | Lets the demo show checkout and tracking flows without payment infrastructure | No actual payment is charged and order status is simulated; do not collect real card data. |

## Production considerations

This implementation is a demo architecture. Before using real customer accounts or orders, move user and order state to a managed database, hash passwords, use a real session/token strategy, add operational backups and monitoring, and integrate a compliant payment provider rather than accepting card details in the app. Do not commit real user data or API keys to the repository.
