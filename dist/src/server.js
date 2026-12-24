import express from "express";
import cors from "cors";
import { z } from "zod";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createMcpServer } from "./mcp.js";
import { runAgent } from "./agent.js";
import { addToCart, authenticate, cancelOrder, clearCart, createUser, getProfile, getMenu, login, placeOrder, previewOrder, searchRestaurants, signup, trackOrder, updateProfile, updateCartQuantity, viewCart, } from "./store.js";
const profileSchema = z.object({
    name: z.string().trim().min(1).optional(),
    diet: z.enum(["veg", "jain", "nonveg"]),
    allergens: z.array(z.string()),
    city: z.string().trim().min(1),
    budget: z.number().positive(),
    address: z.string().trim().min(1),
    lat: z.number().optional(),
    lng: z.number().optional(),
}).strict();
const signupProfileSchema = profileSchema.extend({
    name: z.string().trim().min(1),
});
const paymentMethodSchema = z.enum(["cash_on_delivery", "upi", "card"]);
const upiPaymentDetailsSchema = z.object({
    upi_id: z.string().regex(/^[a-zA-Z0-9._-]{2,256}@[a-zA-Z]{2,64}$/),
    account_holder: z.string().trim().min(2),
}).strict();
const cardPaymentDetailsSchema = z.object({
    card_holder: z.string().trim().min(2),
    card_number: z.string().regex(/^\d{13,19}$/),
    card_expiry: z.string().regex(/^(0[1-9]|1[0-2])\/\d{2}$/),
    card_cvv: z.string().regex(/^\d{3,4}$/),
}).strict();
const paymentDetailsSchema = z.union([
    upiPaymentDetailsSchema,
    cardPaymentDetailsSchema,
]);
export function createApp() {
    const app = express();
    app.use(cors());
    app.use(express.json({ limit: "1mb" }));
    const bearer = (req) => {
        const header = req.headers.authorization;
        if (!header?.startsWith("Bearer "))
            throw new Error("Bearer token required");
        return header.slice(7);
    };
    app.post("/api/eval/token", (req, res) => {
        const profile = req.body;
        if (!profile.diet || !profile.city) {
            res.status(400).json({ error: "diet and city are required" });
            return;
        }
        const token = createUser({
            diet: profile.diet,
            allergens: profile.allergens ?? [],
            city: profile.city,
            budget: profile.budget ?? 500,
            address: profile.address,
            lat: profile.lat,
            lng: profile.lng,
        });
        res.json({ token });
    });
    app.post("/api/auth/signup", (req, res) => {
        try {
            const email = z.string().email().parse(req.body.email);
            const password = z.string().min(6).parse(req.body.password);
            const profile = signupProfileSchema.parse(req.body.profile);
            const token = signup(email, password, profile);
            res.json({ token });
        }
        catch (error) {
            res.status(400).json({ error: error.message });
        }
    });
    app.post("/api/auth/login", (req, res) => {
        try {
            const token = login(req.body.email, req.body.password);
            res.json({ token, profile: getProfile(authenticate(token)) });
        }
        catch (error) {
            res.status(401).json({ error: error.message });
        }
    });
    app.post("/api/auth/logout", (req, res) => {
        try {
            res.json(clearCart(authenticate(bearer(req))));
        }
        catch (error) {
            res.status(401).json({ error: error.message });
        }
    });
    app.get("/api/profile", (req, res) => {
        try {
            res.json(getProfile(authenticate(bearer(req))));
        }
        catch (error) {
            res.status(401).json({ error: error.message });
        }
    });
    app.patch("/api/profile", (req, res) => {
        try {
            const patch = profileSchema.partial().parse(req.body);
            res.json(updateProfile(authenticate(bearer(req)), patch));
        }
        catch (error) {
            res.status(400).json({ error: error.message });
        }
    });
    app.get("/api/restaurants", (req, res) => {
        try {
            const user = authenticate(bearer(req));
            const allergenFree = typeof req.query.allergen_free === "string"
                ? req.query.allergen_free.split(",").filter(Boolean)
                : undefined;
            const results = searchRestaurants(user, {
                cuisine: typeof req.query.cuisine === "string" ? req.query.cuisine : undefined,
                city: typeof req.query.city === "string" ? req.query.city : undefined,
                veg: req.query.veg === "true",
                max_price: req.query.max_price ? Number(req.query.max_price) : undefined,
                min_rating: req.query.min_rating ? Number(req.query.min_rating) : undefined,
                max_eta: req.query.max_eta ? Number(req.query.max_eta) : undefined,
                allergen_free: allergenFree,
            });
            res.json(results);
        }
        catch (error) {
            res.status(400).json({ error: error.message });
        }
    });
    app.get("/api/restaurants/:id/menu", (req, res) => {
        try {
            res.json(getMenu(authenticate(bearer(req)), req.params.id));
        }
        catch (error) {
            res.status(404).json({ error: error.message });
        }
    });
    app.get("/api/cart", (req, res) => {
        try {
            res.json(viewCart(authenticate(bearer(req))));
        }
        catch (error) {
            res.status(401).json({ error: error.message });
        }
    });
    app.post("/api/cart/items", (req, res) => {
        try {
            res.json(addToCart(authenticate(bearer(req)), req.body.dish_id, req.body.quantity ?? 1));
        }
        catch (error) {
            res.status(400).json({ error: error.message });
        }
    });
    app.delete("/api/cart/items/:dish_id", (req, res) => {
        try {
            res.json(updateCartQuantity(authenticate(bearer(req)), req.params.dish_id, 0));
        }
        catch (error) {
            res.status(400).json({ error: error.message });
        }
    });
    app.post("/api/orders/preview", (req, res) => {
        try {
            res.json(previewOrder(authenticate(bearer(req))));
        }
        catch (error) {
            res.status(400).json({ error: error.message });
        }
    });
    app.post("/api/orders", (req, res) => {
        try {
            res.json(placeOrder(authenticate(bearer(req)), req.body.confirmation_id, paymentMethodSchema.parse(req.body.payment_method), req.body.payment_details
                ? paymentDetailsSchema.parse(req.body.payment_details)
                : undefined));
        }
        catch (error) {
            res.status(400).json({ error: error.message });
        }
    });
    app.get("/api/orders/:id", (req, res) => {
        try {
            res.json(trackOrder(authenticate(bearer(req)), req.params.id));
        }
        catch (error) {
            res.status(404).json({ error: error.message });
        }
    });
    app.post("/api/orders/:id/cancel", (req, res) => {
        try {
            res.json(cancelOrder(authenticate(bearer(req)), req.params.id));
        }
        catch (error) {
            res.status(400).json({ error: error.message });
        }
    });
    app.post("/mcp", async (req, res) => {
        let server;
        let transport;
        try {
            server = createMcpServer(bearer(req));
            transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
            await server.connect(transport);
            await transport.handleRequest(req, res, req.body);
        }
        catch (error) {
            if (!res.headersSent) {
                res.status(401).json({
                    jsonrpc: "2.0",
                    error: { code: -32001, message: error.message },
                    id: null,
                });
            }
        }
        finally {
            res.on("close", () => {
                void transport?.close();
                void server?.close();
            });
        }
    });
    app.post("/api/chat", async (req, res) => {
        try {
            const token = bearer(req);
            authenticate(token);
            res.setHeader("Content-Type", "text/event-stream");
            res.setHeader("Cache-Control", "no-cache");
            res.setHeader("Connection", "keep-alive");
            const protocol = req.headers["x-forwarded-proto"]?.toString().split(",")[0]
                ?? req.protocol;
            const host = req.get("host");
            if (!host)
                throw new Error("Missing host header");
            await runAgent(token, req.body.text ?? "", (event) => {
                res.write(`data: ${JSON.stringify(event)}\n\n`);
            }, `${protocol}://${host}/mcp`);
            res.end();
        }
        catch (error) {
            if (res.headersSent) {
                res.write(`data: ${JSON.stringify({ type: "message", text: error.message })}\n\n`);
                res.end();
            }
            else {
                res.status(401).json({ error: error.message });
            }
        }
    });
    app.use(express.static("public"));
    app.use((error, _req, res, _next) => {
        res.status(500).json({ error: error.message });
    });
    return app;
}
export function startServer(port = Number(process.env.PORT ?? 3000)) {
    const app = createApp();
    return app.listen(port, () => {
        console.log(`Twiggy Genie listening on http://localhost:${port}`);
    });
}
if (process.argv[1]?.endsWith("server.js") || process.argv[1]?.endsWith("server.ts")) {
    startServer();
}
