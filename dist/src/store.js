import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { cityCoordinates, dishById, dishes, restaurantById, restaurants } from "./data.js";
const users = new Map();
const tokens = new Map();
const confirmations = new Map();
const statusTimers = new Map();
const persistenceFile = resolve(process.cwd(), "data", "twiggy-users.json");
function persistUsers() {
    mkdirSync(dirname(persistenceFile), { recursive: true });
    writeFileSync(persistenceFile, JSON.stringify([...users.values()], null, 2), "utf8");
}
function loadUsers() {
    if (!existsSync(persistenceFile))
        return;
    const stored = JSON.parse(readFileSync(persistenceFile, "utf8"));
    for (const user of stored)
        users.set(user.id, user);
}
loadUsers();
const statuses = [
    "PLACED",
    "ACCEPTED",
    "PREPARING",
    "OUT_FOR_DELIVERY",
    "DELIVERED",
];
function emptyCart() {
    return { items: [], subtotal: 0 };
}
function calculateCart(cart) {
    const subtotal = cart.items.reduce((sum, item) => sum + item.dish.price * item.quantity, 0);
    return { ...cart, subtotal };
}
const DELIVERY_FEE = 40;
function assertDiet(dish, diet) {
    if (diet === "veg" && dish.veg_type !== "veg") {
        throw new Error("This dish does not match your vegetarian diet");
    }
    if (diet === "jain" && (!dish.jain_friendly || dish.veg_type !== "veg")) {
        throw new Error("This dish is not Jain-friendly");
    }
}
function assertAllergens(dish, allergens) {
    const blocked = dish.allergens.find((allergen) => allergens.map((a) => a.toLowerCase()).includes(allergen.toLowerCase()));
    if (blocked) {
        throw new Error(`Dish contains your allergen: ${blocked}`);
    }
}
function haversineKm(a, b) {
    const toRad = (value) => (value * Math.PI) / 180;
    const dLat = toRad(b.lat - a.lat);
    const dLng = toRad(b.lng - a.lng);
    const h = Math.sin(dLat / 2) ** 2 +
        Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 6371 * 2 * Math.asin(Math.sqrt(h));
}
function coordinates(profile) {
    if (profile.lat !== undefined && profile.lng !== undefined) {
        return { lat: profile.lat, lng: profile.lng };
    }
    return cityCoordinates[profile.city] ?? cityCoordinates.Bengaluru;
}
export function deliveryEta(restaurant, profile) {
    const travel = Math.ceil(haversineKm(coordinates(profile), restaurant) / 0.5);
    return travel + Math.max(...dishes
        .filter((dish) => dish.restaurant_id === restaurant.id)
        .map((dish) => dish.prep_minutes), 0);
}
export function dishDeliveryEta(dish, profile) {
    const restaurant = restaurantById.get(dish.restaurant_id);
    if (!restaurant)
        return Number.POSITIVE_INFINITY;
    return Math.ceil(haversineKm(coordinates(profile), restaurant) / 0.5) + dish.prep_minutes;
}
export function createUser(profile, email, password) {
    const id = randomUUID();
    const token = randomUUID();
    users.set(id, { id, email, password, profile, cart: emptyCart(), orders: [] });
    persistUsers();
    tokens.set(token, id);
    return token;
}
export function authenticate(token) {
    if (!token)
        throw new Error("Bearer token required");
    const id = tokens.get(token);
    const user = id ? users.get(id) : undefined;
    if (!user)
        throw new Error("Invalid bearer token");
    return user;
}
export function signup(email, password, profile) {
    if ([...users.values()].some((u) => u.email === email)) {
        throw new Error("Email already registered");
    }
    return createUser(profile, email, password);
}
export function login(email, password) {
    const user = [...users.values()].find((u) => u.email === email && u.password === password);
    if (!user)
        throw new Error("Invalid email or password");
    const token = randomUUID();
    tokens.set(token, user.id);
    return token;
}
export function getProfile(user) {
    return { ...user.profile };
}
export function updateProfile(user, patch) {
    user.profile = { ...user.profile, ...patch };
    persistUsers();
    return getProfile(user);
}
export function searchRestaurants(user, filters) {
    const profile = user.profile;
    const city = filters.city ?? profile.city;
    const matching = restaurants.filter((restaurant) => {
        if (!restaurant.is_open)
            return false;
        if (!filters.dish_name &&
            restaurant.city.toLowerCase() !== city.toLowerCase())
            return false;
        if (filters.cuisine && restaurant.cuisine.toLowerCase() !== filters.cuisine.toLowerCase()) {
            return false;
        }
        if (filters.min_rating && restaurant.rating < filters.min_rating)
            return false;
        return true;
    });
    return matching.map((restaurant) => {
        const menu = dishes.filter((dish) => {
            if (dish.restaurant_id !== restaurant.id)
                return false;
            if (filters.dish_name &&
                !dish.name.toLowerCase().includes(filters.dish_name.toLowerCase()))
                return false;
            if (filters.max_price && dish.price > filters.max_price)
                return false;
            if (filters.max_eta && dishDeliveryEta(dish, profile) > filters.max_eta)
                return false;
            if (filters.veg && dish.veg_type !== "veg")
                return false;
            if (filters.allergen_free?.some((a) => dish.allergens.map((x) => x.toLowerCase()).includes(a.toLowerCase())))
                return false;
            try {
                assertDiet(dish, profile.diet);
                assertAllergens(dish, profile.allergens);
            }
            catch {
                return false;
            }
            return true;
        }).map((dish) => ({
            ...dish,
            delivery_eta_minutes: dishDeliveryEta(dish, profile),
        }));
        return {
            ...restaurant,
            delivery_eta_minutes: deliveryEta(restaurant, profile),
            matching_dishes: menu,
        };
    }).filter((restaurant) => restaurant.matching_dishes.length > 0);
}
export function getMenu(user, restaurantId) {
    const restaurant = restaurantById.get(restaurantId);
    if (!restaurant)
        throw new Error("Restaurant not found");
    const menu = dishes.filter((dish) => dish.restaurant_id === restaurantId).map((dish) => ({
        ...dish,
        safe_for_profile: (() => {
            try {
                assertDiet(dish, user.profile.diet);
                assertAllergens(dish, user.profile.allergens);
                return true;
            }
            catch {
                return false;
            }
        })(),
    }));
    return { restaurant, delivery_eta_minutes: deliveryEta(restaurant, user.profile), menu };
}
export function addToCart(user, dishId, quantity, maxItemPrice, allowBudgetOverride = false, excludedAllergens = []) {
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) {
        throw new Error("Quantity must be between 1 and 20");
    }
    const dish = dishById.get(dishId);
    if (!dish)
        throw new Error("Dish not found");
    const restaurant = restaurantById.get(dish.restaurant_id);
    if (!restaurant)
        throw new Error("Restaurant not found");
    if (maxItemPrice !== undefined && dish.price > maxItemPrice && !allowBudgetOverride) {
        throw new Error(`Dish price ₹${dish.price} exceeds your requested budget ₹${maxItemPrice}`);
    }
    assertDiet(dish, user.profile.diet);
    assertAllergens(dish, [...user.profile.allergens, ...excludedAllergens]);
    const nextTotal = user.cart.subtotal + dish.price * quantity + DELIVERY_FEE;
    if (nextTotal > user.profile.budget && !allowBudgetOverride) {
        throw new Error(`Cart total ₹${nextTotal} exceeds your profile budget ₹${user.profile.budget}`);
    }
    const existing = user.cart.items.find((item) => item.dish_id === dishId);
    if (existing) {
        existing.quantity += quantity;
    }
    else {
        user.cart.items.push({ dish_id: dishId, quantity, dish, restaurant });
    }
    user.cart = calculateCart(user.cart);
    if (maxItemPrice !== undefined) {
        user.cart.max_item_price = maxItemPrice;
    }
    persistUsers();
    return user.cart;
}
export function updateCartQuantity(user, dishId, quantity) {
    const item = user.cart.items.find((entry) => entry.dish_id === dishId);
    if (!item)
        throw new Error("Dish is not in cart");
    if (quantity <= 0) {
        user.cart.items = user.cart.items.filter((entry) => entry.dish_id !== dishId);
    }
    else {
        item.quantity = quantity;
    }
    user.cart = calculateCart(user.cart);
    persistUsers();
    return user.cart;
}
export function viewCart(user) {
    return calculateCart(user.cart);
}
export function clearCart(user) {
    user.cart = emptyCart();
    persistUsers();
    return user.cart;
}
export function previewOrder(user) {
    if (user.cart.items.length === 0)
        throw new Error("Cart is empty");
    const restaurantIds = new Set(user.cart.items.map((item) => item.restaurant.id));
    if (restaurantIds.size > 1)
        throw new Error("Cart can contain dishes from one restaurant");
    const restaurant = user.cart.items[0].restaurant;
    if (!restaurant.is_open)
        throw new Error("Restaurant is closed");
    const deliveryFee = DELIVERY_FEE;
    const total = user.cart.subtotal + deliveryFee;
    if (user.cart.max_item_price !== undefined) {
        const overBudgetItem = user.cart.items.find((item) => item.dish.price > user.cart.max_item_price);
        if (overBudgetItem) {
            throw new Error(`Dish ${overBudgetItem.dish.name} exceeds your requested item budget ₹${user.cart.max_item_price}`);
        }
    }
    if (total > user.profile.budget) {
        throw new Error(`Final payable ₹${total} exceeds your profile budget ₹${user.profile.budget}`);
    }
    const confirmation = {
        id: randomUUID(),
        user_id: user.id,
        cart: structuredClone(user.cart),
        expires_at: Date.now() + 5 * 60 * 1000,
        restaurant,
        delivery_fee: deliveryFee,
        total,
        delivery_eta_minutes: deliveryEta(restaurant, user.profile),
        delivery_address: user.profile.address ?? `${user.profile.city}, India`,
    };
    confirmations.set(confirmation.id, confirmation);
    return confirmation;
}
export function placeOrder(user, confirmationId, paymentMethod = "cash_on_delivery", paymentDetails) {
    const confirmation = confirmations.get(confirmationId);
    if (!confirmation || confirmation.user_id !== user.id) {
        throw new Error("Invalid confirmation id");
    }
    if (confirmation.expires_at < Date.now()) {
        confirmations.delete(confirmationId);
        throw new Error("Confirmation id has expired");
    }
    const cart = confirmation.cart;
    if (cart.items.length === 0)
        throw new Error("Confirmation cart is empty");
    const restaurant = cart.items[0].restaurant;
    if (!restaurant.is_open)
        throw new Error("Restaurant is closed");
    if (paymentMethod === "upi" && (!paymentDetails || !("upi_id" in paymentDetails))) {
        throw new Error("UPI payment details are required");
    }
    if (paymentMethod === "card" && (!paymentDetails || !("card_number" in paymentDetails))) {
        throw new Error("Card payment details are required");
    }
    const paymentReference = paymentMethod === "upi" && paymentDetails && "upi_id" in paymentDetails
        ? maskUpiId(paymentDetails.upi_id)
        : paymentMethod === "card" && paymentDetails && "card_number" in paymentDetails
            ? maskCardNumber(paymentDetails.card_number)
            : undefined;
    const order = {
        id: randomUUID(),
        user_id: user.id,
        status: "PLACED",
        items: structuredClone(cart.items),
        total: confirmation.total,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        restaurant_id: restaurant.id,
        delivery_fee: confirmation.delivery_fee,
        delivery_eta_minutes: confirmation.delivery_eta_minutes,
        delivery_address: confirmation.delivery_address,
        payment_method: paymentMethod,
        payment_reference: paymentReference,
    };
    user.orders.push(order);
    user.cart = emptyCart();
    confirmations.delete(confirmationId);
    persistUsers();
    scheduleStatusUpdates(order);
    return order;
}
function maskUpiId(upiId) {
    const [handle, provider] = upiId.split("@");
    return `${handle.slice(0, 2)}***@${provider}`;
}
function maskCardNumber(cardNumber) {
    return `•••• ${cardNumber.slice(-4)}`;
}
function scheduleStatusUpdates(order) {
    const timers = statuses.slice(1).map((status, index) => setTimeout(() => {
        order.status = status;
        order.updated_at = new Date().toISOString();
        persistUsers();
    }, (index + 1) * 2500));
    statusTimers.set(order.id, timers);
}
export function trackOrder(user, orderId) {
    const order = user.orders.find((entry) => entry.id === orderId);
    if (!order)
        throw new Error("Order not found");
    return order;
}
export function cancelOrder(user, orderId) {
    const order = user.orders.find((entry) => entry.id === orderId);
    if (!order)
        throw new Error("Order not found");
    if (["OUT_FOR_DELIVERY", "DELIVERED"].includes(order.status)) {
        throw new Error("Order can no longer be cancelled");
    }
    statusTimers.get(order.id)?.forEach(clearTimeout);
    statusTimers.delete(order.id);
    order.status = "CANCELLED";
    order.updated_at = new Date().toISOString();
    order.items = [];
    order.total = 0;
    persistUsers();
    return order;
}
