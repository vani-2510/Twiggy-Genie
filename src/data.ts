import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Dish, Restaurant } from "./types.js";

const datasetRoot = join(process.cwd(), "dataset", "twiggy_genie_v1");

export const restaurants: Restaurant[] = JSON.parse(
  readFileSync(join(datasetRoot, "restaurants.json"), "utf8"),
);
export const dishes: Dish[] = JSON.parse(
  readFileSync(join(datasetRoot, "dishes.json"), "utf8"),
);

export const restaurantById = new Map(restaurants.map((r) => [r.id, r]));
export const dishById = new Map(dishes.map((d) => [d.id, d]));

export const cityCoordinates: Record<string, { lat: number; lng: number }> = {
  Bengaluru: { lat: 12.9716, lng: 77.5946 },
  Mumbai: { lat: 19.076, lng: 72.8777 },
  Delhi: { lat: 28.6139, lng: 77.209 },
  Hyderabad: { lat: 17.385, lng: 78.4867 },
  Chennai: { lat: 13.0827, lng: 80.2707 },
  Pune: { lat: 18.5204, lng: 73.8567 },
};
