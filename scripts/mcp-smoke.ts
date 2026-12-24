import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { createApp } from "../src/server.js";

const app = createApp();
const server = app.listen(0);
await new Promise<void>((resolve) => server.once("listening", resolve));
const address = server.address();
if (!address || typeof address === "string") throw new Error("No server address");
const base = `http://127.0.0.1:${address.port}`;

const tokenResponse = await fetch(`${base}/api/eval/token`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 }),
});
const { token } = await tokenResponse.json() as { token: string };

const client = new Client({ name: "twiggy-smoke", version: "1.0.0" });
const transport = new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {
  requestInit: { headers: { Authorization: `Bearer ${token}` } },
});
await client.connect(transport);
const tools = await client.listTools();
const search = await client.callTool({
  name: "search_restaurants",
  arguments: { city: "Bengaluru", veg: true, max_price: 300 },
});
const add = await client.callTool({
  name: "add_to_cart",
  arguments: { dish_id: "D0001", quantity: 1 },
});
const preview = await client.callTool({
  name: "preview_order",
  arguments: {},
});
const confirmationId = (preview.structuredContent as { data: { id: string } }).data.id;
const placed = await client.callTool({
  name: "place_order",
  arguments: { confirmation_id: confirmationId, payment_method: "cash_on_delivery" },
});
const invalidPlace = await client.callTool({
  name: "place_order",
  arguments: { confirmation_id: "invalid", payment_method: "cash_on_delivery" },
});
console.log(JSON.stringify({
  tools: tools.tools.map((tool) => tool.name),
  searchIsError: search.isError,
  addIsError: add.isError,
  placedStatus: (placed.structuredContent as { data: { status: string } }).data.status,
  invalidPlaceIsError: invalidPlace.isError,
}, null, 2));
await transport.close();
server.close();
