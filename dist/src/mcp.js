import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { addToCart, authenticate, cancelOrder, getMenu, placeOrder, previewOrder, searchRestaurants, trackOrder, viewCart, } from "./store.js";
const outputSchema = {
    ok: z.boolean(),
    data: z.any(),
};
function toolResult(data) {
    return {
        content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
        structuredContent: { ok: true, data },
    };
}
export function createMcpServer(token) {
    const user = authenticate(token);
    const server = new McpServer({ name: "twiggy-mcp", version: "1.0.0" });
    server.registerTool("search_restaurants", {
        description: "Search restaurants and matching dishes for the authenticated user.",
        inputSchema: {
            cuisine: z.string().optional(),
            city: z.string().optional(),
            dish_name: z.string().optional(),
            veg: z.boolean().optional(),
            max_price: z.number().positive().optional(),
            min_rating: z.number().min(0).max(5).optional(),
            max_eta: z.number().positive().optional(),
            allergen_free: z.array(z.string()).optional(),
        },
        outputSchema,
    }, async (input) => toolResult(searchRestaurants(user, input)));
    server.registerTool("get_menu", {
        description: "Get a restaurant menu with profile safety labels.",
        inputSchema: { restaurant_id: z.string() },
        outputSchema,
    }, async ({ restaurant_id }) => toolResult(getMenu(user, restaurant_id)));
    server.registerTool("add_to_cart", {
        description: "Add a safe dish to the authenticated user's cart.",
        inputSchema: {
            dish_id: z.string(),
            quantity: z.number().int().min(1).max(20),
            max_item_price: z.number().positive().optional(),
            allow_budget_override: z.boolean().optional(),
            exclude_allergens: z.array(z.string()).optional(),
        },
        outputSchema,
    }, async ({ dish_id, quantity, max_item_price, allow_budget_override, exclude_allergens, }) => toolResult(addToCart(user, dish_id, quantity, max_item_price, allow_budget_override, exclude_allergens)));
    server.registerTool("view_cart", {
        description: "View the authenticated user's cart.",
        inputSchema: {},
        outputSchema,
    }, async () => toolResult(viewCart(user)));
    server.registerTool("preview_order", {
        description: "Create a five-minute confirmation id for the current cart.",
        inputSchema: {},
        outputSchema,
    }, async () => toolResult(previewOrder(user)));
    server.registerTool("place_order", {
        description: "Place an order using a valid unexpired confirmation id and payment method.",
        inputSchema: {
            confirmation_id: z.string(),
            payment_method: z.enum(["cash_on_delivery", "upi", "card"]),
            payment_details: z.union([
                z.object({
                    upi_id: z.string(),
                    account_holder: z.string(),
                }),
                z.object({
                    card_holder: z.string(),
                    card_number: z.string(),
                    card_expiry: z.string(),
                    card_cvv: z.string(),
                }),
            ]).optional(),
        },
        outputSchema,
    }, async ({ confirmation_id, payment_method, payment_details }) => toolResult(placeOrder(user, confirmation_id, payment_method, payment_details)));
    server.registerTool("track_order", {
        description: "Track an order owned by the authenticated user.",
        inputSchema: { order_id: z.string() },
        outputSchema,
    }, async ({ order_id }) => toolResult(trackOrder(user, order_id)));
    server.registerTool("cancel_order", {
        description: "Cancel an order owned by the authenticated user.",
        inputSchema: { order_id: z.string() },
        outputSchema,
    }, async ({ order_id }) => toolResult(cancelOrder(user, order_id)));
    return server;
}
