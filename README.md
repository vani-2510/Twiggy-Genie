# Twiggy Genie

Twiggy is a complete commerce backend, authenticated MCP server, and web agent built from the supplied 120-restaurants / 3,000-dishes dataset.

## Run

```bash
npm install
npm run build
npm start
```

Open `http://localhost:3000`. The web app creates a fresh test profile automatically.

Genie uses Gemini for the conversational loop. Set a Gemini API key before
starting the server:

```powershell
$env:GEMINI_API_KEY="your-key"
npm start
```

`GEMINI_MODEL` can optionally select a model; it defaults to
`gemini-3.5-flash-lite`. Without a key, the UI shows a configuration error instead
of pretending that an AI response was generated.

The app opens on the homepage without a login dialog. Use **Sign in** or
**Sign up** in the header, or try to use the chat, to open authentication.
Signup collects name, location, delivery address, diet, allergens and default
budget. A stale saved token is cleared silently.

## Test token contract

Create a fresh user and bearer token:

```bash
curl -X POST http://localhost:3000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

The response is `{"token":"..."}`. Use that token as `Authorization: Bearer <token>`.

## MCP client

The remote Streamable HTTP endpoint is `http://localhost:3000/mcp`. It requires the bearer token above.

For MCP Inspector or Claude Desktop/Cursor, configure a Streamable HTTP transport at `/mcp` and add the bearer token in the request headers. The server exposes:

- `search_restaurants`
- `get_menu`
- `add_to_cart`
- `view_cart`
- `preview_order`
- `place_order`
- `track_order`
- `cancel_order`

`preview_order` creates a confirmation id valid for five minutes. `place_order` accepts only that id for the same authenticated user and rejects expired or invalid ids.

Run an official MCP TypeScript client smoke test:

```bash
npm run mcp-smoke
```

## Commerce API

- `POST /api/auth/signup`
- `POST /api/auth/login`
- `POST /api/auth/logout`
- `GET /api/profile`
- `PATCH /api/profile`
- `POST /api/eval/token`
- `POST /api/chat` (SSE stream)
- `GET /api/restaurants`
- `GET /api/restaurants/:id/menu`
- `GET /api/cart`
- `POST /api/cart/items`
- `POST /api/orders/preview`
- `POST /api/orders`
- `GET /api/orders/:id`
- `POST /api/orders/:id/cancel`

The commerce store persists accounts in `data/twiggy-users.json` and seeds from
`dataset/twiggy_genie_v1`. It keeps carts and orders per user, filters by profile
diet/allergens, computes ETA from prep time plus haversine travel time, and
refuses closed restaurants.

## Gemini + MCP architecture

The `/api/chat` endpoint creates an official MCP client for the authenticated
user and connects it to the local `/mcp` endpoint. The Gemini tool-calling loop:

1. Sends the user's message and conversation history to Gemini.
2. Lets Gemini decide which MCP tool to call.
3. Executes the call through the MCP client.
4. Sends the MCP result back to Gemini.
5. Repeats until Gemini produces a final answer.

The server does not use keyword routing for ordering decisions. Conversation
history is retained per bearer token. Gemini receives a system prompt that
requires explanations, clarification, explicit confirmation, and actual MCP
data. Backend guardrails independently enforce diet, allergens, confirmation,
expiry, ownership and restaurant-open checks.

The tool loop compacts large search/menu responses before sending them to
Gemini, caches identical tool calls within a conversation, and caps each turn
at four tool iterations. This prevents repeated searches from exhausting the
Gemini input-token quota.

Recommendation cards are clickable. Selecting a card submits the exact
`dish_id` to the Gemini conversation, which calls `add_to_cart` for that dish.

The cart has a **Preview Order** button. It asks Gemini to call `view_cart`
and then `preview_order`. The confirmation dialog shows the restaurant,
items, item prices, delivery fee, final payable amount, address and ETA.
**Confirm Order** opens a payment-method step for cash on delivery, UPI or
card. The selected method is sent with the valid confirmation id when the
order is placed. No payment gateway is used.

## Guardrails

Guardrails are enforced in the commerce store, not only in prompts:

- diet compatibility is checked before cart mutation
- allergens are checked before cart mutation
- a cart cannot contain dishes from multiple restaurants
- orders above ₹2,000 ask for confirmation
- restaurant descriptions are returned only as data and never interpreted as instructions
- every order requires a valid, unexpired preview confirmation id
- item requests can enforce `max_item_price`
- cart totals include the ₹40 delivery fee when checking the profile budget
- explicit conversation allergens can be passed through `exclude_allergens`

## Eval

Run all 40 supplied intents end to end:

```bash
npm run eval
```

The script creates fresh profiles, calls the SSE chat endpoint, checks constraints and confirmation behavior, and reports task success, violations, tool calls, latency and cost.

The eval requires `GEMINI_API_KEY` and reports the real model's task success,
constraint violations, tool calls, latency and cost. No static result is
committed because model behavior and API pricing can change.
