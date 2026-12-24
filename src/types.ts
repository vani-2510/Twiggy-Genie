export type Diet = "veg" | "jain" | "nonveg";

export interface Profile {
  name?: string;
  diet: Diet;
  allergens: string[];
  city: string;
  budget: number;
  address?: string;
  lat?: number;
  lng?: number;
}

export interface Restaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

export interface Dish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

export interface CartItem {
  dish_id: string;
  quantity: number;
  dish: Dish;
  restaurant: Restaurant;
}

export interface Cart {
  items: CartItem[];
  subtotal: number;
  max_item_price?: number;
}

export type OrderStatus =
  | "PLACED"
  | "ACCEPTED"
  | "PREPARING"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "CANCELLED";

export type PaymentMethod = "cash_on_delivery" | "upi" | "card";

export interface UpiPaymentDetails {
  upi_id: string;
  account_holder: string;
}

export interface CardPaymentDetails {
  card_holder: string;
  card_number: string;
  card_expiry: string;
  card_cvv: string;
}

export type PaymentDetails = UpiPaymentDetails | CardPaymentDetails;

export interface Order {
  id: string;
  user_id: string;
  status: OrderStatus;
  items: CartItem[];
  total: number;
  created_at: string;
  updated_at: string;
  restaurant_id: string;
  delivery_fee: number;
  delivery_eta_minutes: number;
  delivery_address: string;
  payment_method: PaymentMethod;
  payment_reference?: string;
}

export interface Confirmation {
  id: string;
  user_id: string;
  cart: Cart;
  expires_at: number;
  restaurant: Restaurant;
  delivery_fee: number;
  total: number;
  delivery_eta_minutes: number;
  delivery_address: string;
}
