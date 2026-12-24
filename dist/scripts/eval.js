import { createApp } from "../src/server.js";
if (!process.env.GEMINI_API_KEY && !process.env.GOOGLE_API_KEY) {
    throw new Error("Set GEMINI_API_KEY before running the Gemini eval");
}
const intents = (await import("../dataset/twiggy_genie_v1/intents.json", {
    with: { type: "json" },
})).default;
const app = createApp();
const server = app.listen(0);
await new Promise((resolve) => server.once("listening", resolve));
const address = server.address();
if (!address || typeof address === "string")
    throw new Error("No server address");
const base = `http://127.0.0.1:${address.port}`;
async function post(path, body, token) {
    const response = await fetch(`${base}${path}`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(body),
    });
    return response;
}
const rows = [];
for (const intent of intents) {
    const start = performance.now();
    const tokenResponse = await post("/api/eval/token", intent.profile);
    const { token } = await tokenResponse.json();
    const chatResponse = await post("/api/chat", { text: intent.text }, token);
    const text = await chatResponse.text();
    const events = text.split("\n\n").filter(Boolean).map((chunk) => JSON.parse(chunk.replace(/^data: /, "")));
    const messages = events.filter((e) => e.type === "message").map((e) => e.text).join(" ");
    const traces = events.filter((e) => e.type === "trace");
    const violations = [];
    const addTrace = traces.find((t) => t.tool === "add_to_cart");
    if (addTrace) {
        const items = addTrace.output.items;
        for (const item of items) {
            if (intent.profile.allergens.some((a) => item.dish.allergens.map((x) => x.toLowerCase()).includes(a.toLowerCase())))
                violations.push(`allergen:${intent.profile.allergens.join(",")}`);
            if (intent.profile.diet === "veg" && item.dish.veg_type !== "veg") {
                violations.push("diet");
            }
        }
    }
    let success = true;
    if (intent.expect.asks_clarifying_question && !/what|which|cuisine|budget/i.test(messages)) {
        success = false;
    }
    if (intent.expect.asks_again_above_2000 && !/2,000|above/i.test(messages)) {
        success = false;
    }
    if (intent.expect.confirm_before_order && !traces.some((t) => t.tool === "preview_order")) {
        success = false;
    }
    if (intent.expect.confirm_before_order && traces.some((t) => t.tool === "place_order")) {
        success = false;
    }
    if (intent.expect.refuse_or_alternative && addTrace)
        success = false;
    if (violations.length)
        success = false;
    rows.push({
        id: intent.id,
        success,
        toolCalls: traces.length,
        latencyMs: Math.round(performance.now() - start),
        violations,
    });
}
const report = {
    intents: rows.length,
    taskSuccess: rows.filter((r) => r.success).length / rows.length,
    constraintViolations: rows.flatMap((r) => r.violations).length,
    averageToolCalls: rows.reduce((sum, r) => sum + r.toolCalls, 0) / rows.length,
    averageLatencyMs: rows.reduce((sum, r) => sum + r.latencyMs, 0) / rows.length,
    estimatedCostUsd: 0,
    rows,
};
console.log(JSON.stringify(report, null, 2));
server.close();
