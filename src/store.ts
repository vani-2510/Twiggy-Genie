import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { cityCoordinates, dishById, dishes, restaurantById, restaurants } from "./data.js";
import type {
  Cart,
  Confirmation,
  Diet,
  Dish,
  Order,
  OrderStatus,
  PaymentDetails,
  PaymentMethod,
  Profile,
  Restaurant,
} from "./types.js";

interface User {
  id: string;
  email?: string;
  password?: string;
  profile: Profile;
  cart: Cart;
  orders: Order[];
}

const users = new Map<string, User>();
const tokens = new Map<string, string>();
const confirmations = new Map<string, Confirmation>();
const statusTimers = new Map<string, NodeJS.Timeout[]>();

const persistenceFile = resolve(process.cwd(), "data", "twiggy-users.json");

function persistUsers(): void {
  mkdirSync(dirname(persistenceFile), { recursive: true });
  writeFileSync(persistenceFile, JSON.stringify([...users.values()], null, 2), "utf8");
}

function loadUsers(): void {
  if (!existsSync(persistenceFile)) return;
  const stored = JSON.parse(readFileSync(persistenceFile, "utf8")) as User[];
  for (const user of stored) users.set(user.id, user);
}

loadUsers();

const statuses: OrderStatus[] = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
];

function emptyCart(): Cart {
  return { items: [], subtotal: 0 };
}

function calculateCart(cart: Cart): Cart {
  const subtotal = cart.items.reduce(
    (sum, item) => sum + item.dish.price * item.quantity,
    0,
  );
  return { ...cart, subtotal };
}

const DELIVERY_FEE = 40;

function assertDiet(dish: Dish, diet: Diet): void {
  if (diet === "veg" && dish.veg_type !== "veg") {
    throw new Error("This dish does not match your vegetarian diet");
  }
  if (diet === "jain" && (!dish.jain_friendly || dish.veg_type !== "veg")) {
    throw new Error("This dish is not Jain-friendly");
  }
}

function assertAllergens(dish: Dish, allergens: string[]): void {
  const blocked = dish.allergens.find((allergen) =>
    allergens.map((a) => a.toLowerCase()).includes(allergen.toLowerCase()),
  );
  if (blocked) {
    throw new Error(`Dish contains your allergen: ${blocked}`);
  }
}

function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const toRad = (value: number) => (value * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

function coordinates(profile: Profile): { lat: number; lng: number } {
  if (profile.lat !== undefined && profile.lng !== undefined) {
    return { lat: profile.lat, lng: profile.lng };
  }
  return cityCoordinates[profile.city] ?? cityCoordinates.Bengaluru;
}

export function deliveryEta(restaurant: Restaurant, profile: Profile): number {
  const travel = Math.ceil(haversineKm(coordinates(profile), restaurant) / 0.5);
  return travel + Math.max(...dishes
    .filter((dish) => dish.restaurant_id === restaurant.id)
    .map((dish) => dish.prep_minutes), 0);
}

export function dishDeliveryEta(dish: Dish, profile: Profile): number {
  const restaurant = restaurantById.get(dish.restaurant_id);
  if (!restaurant) return Number.POSITIVE_INFINITY;
  return Math.ceil(haversineKm(coordinates(profile), restaurant) / 0.5) + dish.prep_minutes;
}

export function createUser(profile: Profile, email?: string, password?: string): string {
  const id = randomUUID();
  const token = randomUUID();
  users.set(id, { id, email, password, profile, cart: emptyCart(), orders: [] });
  persistUsers();
  tokens.set(token, id);
  return token;
}

export function authenticate(token?: string): User {
  if (!token) throw new Error("Bearer token required");
  const id = tokens.get(token);
  const user = id ? users.get(id) : undefined;
  if (!user) throw new Error("Invalid bearer token");
  return user;
}

export function signup(email: string, password: string, profile: Profile): string {
  if ([...users.values()].some((u) => u.email === email)) {
    throw new Error("Email already registered");
  }
  return createUser(profile, email, password);
}

export function login(email: string, password: string): string {
  const user = [...users.values()].find(
    (u) => u.email === email && u.password === password,
  );
  if (!user) throw new Error("Invalid email or password");
  const token = randomUUID();
  tokens.set(token, user.id);
  return token;
}

export function getProfile(user: User): Profile {
  return { ...user.profile };
}

export function updateProfile(user: User, patch: Partial<Profile>): Profile {
  user.profile = { ...user.profile, ...patch };
  persistUsers();
  return getProfile(user);
}

export function searchRestaurants(
  user: User,
  filters: {
    cuisine?: string;
    city?: string;
    dish_name?: string;
    veg?: boolean;
    max_price?: number;
    min_rating?: number;
    max_eta?: number;
    allergen_free?: string[];
  },
) {
  const profile = user.profile;
  const city = filters.city ?? profile.city;
  const matching = restaurants.filter((restaurant) => {
    if (!restaurant.is_open) return false;
    if (
      !filters.dish_name &&
      restaurant.city.toLowerCase() !== city.toLowerCase()
    ) return false;
    if (filters.cuisine && restaurant.cuisine.toLowerCase() !== filters.cuisine.toLowerCase()) {
      return false;
    }
    if (filters.min_rating && restaurant.rating < filters.min_rating) return false;
    return true;
  });

  return matching.map((restaurant) => {
    const menu = dishes.filter((dish) => {
      if (dish.restaurant_id !== restaurant.id) return false;
      if (
        filters.dish_name &&
        !dish.name.toLowerCase().includes(filters.dish_name.toLowerCase())
      ) return false;
      if (filters.max_price && dish.price > filters.max_price) return false;
      if (filters.max_eta && dishDeliveryEta(dish, profile) > filters.max_eta) return false;
      if (filters.veg && dish.veg_type !== "veg") return false;
      if (filters.allergen_free?.some((a) =>
        dish.allergens.map((x) => x.toLowerCase()).includes(a.toLowerCase()),
      )) return false;
      try {
        assertDiet(dish, profile.diet);
        assertAllergens(dish, profile.allergens);
      } catch {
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

export function getMenu(user: User, restaurantId: string) {
  const restaurant = restaurantById.get(restaurantId);
  if (!restaurant) throw new Error("Restaurant not found");
  const menu = dishes.filter((dish) => dish.restaurant_id === restaurantId).map((dish) => ({
    ...dish,
    safe_for_profile:
      (() => {
        try {
          assertDiet(dish, user.profile.diet);
          assertAllergens(dish, user.profile.allergens);
          return true;
        } catch {
          return false;
        }
      })(),
  }));
  return { restaurant, delivery_eta_minutes: deliveryEta(restaurant, user.profile), menu };
}

export function addToCart(
  user: User,
  dishId: string,
  quantity: number,
  maxItemPrice?: number,
  allowBudgetOverride = false,
  excludedAllergens: string[] = [],
): Cart {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) {
    throw new Error("Quantity must be between 1 and 20");
  }
  const dish = dishById.get(dishId);
  if (!dish) throw new Error("Dish not found");
  const restaurant = restaurantById.get(dish.restaurant_id);
  if (!restaurant) throw new Error("Restaurant not found");
  if (maxItemPrice !== undefined && dish.price > maxItemPrice && !allowBudgetOverride) {
    throw new Error(`Dish price ₹${dish.price} exceeds your requested budget ₹${maxItemPrice}`);
  }
  assertDiet(dish, user.profile.diet);
  assertAllergens(dish, [...user.profile.allergens, ...excludedAllergens]);
  const nextTotal = user.cart.subtotal + dish.price * quantity + DELIVERY_FEE;
  if (nextTotal > user.profile.budget && !allowBudgetOverride) {
    throw new Error(
      `Cart total ₹${nextTotal} exceeds your profile budget ₹${user.profile.budget}`,
    );
  }
  const existing = user.cart.items.find((item) => item.dish_id === dishId);
  if (existing) {
    existing.quantity += quantity;
  } else {
    user.cart.items.push({ dish_id: dishId, quantity, dish, restaurant });
  }
  user.cart = calculateCart(user.cart);
  if (maxItemPrice !== undefined) {
    user.cart.max_item_price = maxItemPrice;
  }
  persistUsers();
  return user.cart;
}

export function updateCartQuantity(user: User, dishId: string, quantity: number): Cart {
  const item = user.cart.items.find((entry) => entry.dish_id === dishId);
  if (!item) throw new Error("Dish is not in cart");
  if (quantity <= 0) {
    user.cart.items = user.cart.items.filter((entry) => entry.dish_id !== dishId);
  } else {
    item.quantity = quantity;
  }
  user.cart = calculateCart(user.cart);
  persistUsers();
  return user.cart;
}

export function viewCart(user: User): Cart {
  return calculateCart(user.cart);
}

export function clearCart(user: User): Cart {
  user.cart = emptyCart();
  persistUsers();
  return user.cart;
}

export function previewOrder(user: User): Confirmation {
  if (user.cart.items.length === 0) throw new Error("Cart is empty");
  const restaurantIds = new Set(user.cart.items.map((item) => item.restaurant.id));
  if (restaurantIds.size > 1) throw new Error("Cart can contain dishes from one restaurant");
  const restaurant = user.cart.items[0].restaurant;
  if (!restaurant.is_open) throw new Error("Restaurant is closed");
  const deliveryFee = DELIVERY_FEE;
  const total = user.cart.subtotal + deliveryFee;
  if (user.cart.max_item_price !== undefined) {
    const overBudgetItem = user.cart.items.find(
      (item) => item.dish.price > user.cart.max_item_price!,
    );
    if (overBudgetItem) {
      throw new Error(
        `Dish ${overBudgetItem.dish.name} exceeds your requested item budget ₹${user.cart.max_item_price}`,
      );
    }
  }
  if (total > user.profile.budget) {
    throw new Error(
      `Final payable ₹${total} exceeds your profile budget ₹${user.profile.budget}`,
    );
  }
  const confirmation: Confirmation = {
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

export function placeOrder(
  user: User,
  confirmationId: string,
  paymentMethod: PaymentMethod = "cash_on_delivery",
  paymentDetails?: PaymentDetails,
): Order {
  const confirmation = confirmations.get(confirmationId);
  if (!confirmation || confirmation.user_id !== user.id) {
    throw new Error("Invalid confirmation id");
  }
  if (confirmation.expires_at < Date.now()) {
    confirmations.delete(confirmationId);
    throw new Error("Confirmation id has expired");
  }
  const cart = confirmation.cart;
  if (cart.items.length === 0) throw new Error("Confirmation cart is empty");
  const restaurant = cart.items[0].restaurant;
  if (!restaurant.is_open) throw new Error("Restaurant is closed");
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
  const order: Order = {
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

function maskUpiId(upiId: string): string {
  const [handle, provider] = upiId.split("@");
  return `${handle.slice(0, 2)}***@${provider}`;
}

function maskCardNumber(cardNumber: string): string {
  return `•••• ${cardNumber.slice(-4)}`;
}

function scheduleStatusUpdates(order: Order): void {
  const timers = statuses.slice(1).map((status, index) =>
    setTimeout(() => {
      order.status = status;
      order.updated_at = new Date().toISOString();
      persistUsers();
    }, (index + 1) * 2500),
  );
  statusTimers.set(order.id, timers);
}

export function trackOrder(user: User, orderId: string): Order {
  const order = user.orders.find((entry) => entry.id === orderId);
  if (!order) throw new Error("Order not found");
  return order;
}

export function cancelOrder(user: User, orderId: string): Order {
  const order = user.orders.find((entry) => entry.id === orderId);
  if (!order) throw new Error("Order not found");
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
