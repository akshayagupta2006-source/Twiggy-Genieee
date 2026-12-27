import type { Allergen, DietType, Dish, Restaurant } from '@prisma/client';
import type { CommerceRepository } from '../db/commerce-repository.js';
import { sanitizeRestaurantDescription } from '../domain/catalog-sanitization.js';
import { evaluateDishSafety, type ProfileSafetyRules } from '../domain/diet-safety.js';
import { calculateDeliveryEta, resolveDeliveryCoordinates } from '../domain/eta-pricing.js';
import { notFound } from '../errors.js';

export interface SearchRestaurantsParams {
  city?: string;
  cuisine?: string;
  q?: string;
  diet?: DietType;
  excludeAllergens?: Allergen[];
  minPrice?: number;
  maxPrice?: number;
  priceBand?: number;
  maxPriceBand?: number;
  minRating?: number;
  minSpice?: number;
  maxSpice?: number;
  isOpen?: boolean;
  sortBy: 'rating' | 'price_band' | 'name';
  limit: number;
  offset: number;
}

export interface RestaurantSearchItem {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  descriptionSanitized: boolean;
  lat: number;
  lng: number;
  rating: number;
  openHours: string;
  isOpen: boolean;
  priceBand: number;
  matchingDishesCount: number;
  minDishPrice: number | null;
  maxDishPrice: number | null;
  estimatedMinEtaMinutes: number | null;
}

export interface MenuDishItem extends Dish {
  safety: {
    compatible: boolean;
    dietCompatible: boolean;
    allergenConflicts: Allergen[];
    rejectionCode?: 'DIET_INCOMPATIBLE' | 'ALLERGEN_CONFLICT';
    reason?: string;
  };
}

function serializeRestaurant(
  restaurant: Restaurant,
  matchedDishes: Dish[],
  deliveryCoords: { lat: number; lng: number } | null,
): RestaurantSearchItem {
  const sanitized = sanitizeRestaurantDescription(restaurant.description);
  const prices = matchedDishes.map((d) => d.price);
  const preps = matchedDishes.map((d) => d.prepMinutes);
  const estimatedMinEtaMinutes =
    deliveryCoords && preps.length > 0
      ? calculateDeliveryEta({
          restaurant: { lat: restaurant.lat, lng: restaurant.lng },
          delivery: deliveryCoords,
          prepMinutesList: [Math.min(...preps)],
        }).etaMinutes
      : null;

  return {
    id: restaurant.id,
    name: restaurant.name,
    city: restaurant.city,
    cuisine: restaurant.cuisine,
    description: sanitized.safeDescription,
    descriptionSanitized: sanitized.injectionDetected,
    lat: restaurant.lat,
    lng: restaurant.lng,
    rating: restaurant.rating,
    openHours: restaurant.openHours,
    isOpen: restaurant.isOpen,
    priceBand: restaurant.priceBand,
    matchingDishesCount: matchedDishes.length,
    minDishPrice: prices.length > 0 ? Math.min(...prices) : null,
    maxDishPrice: prices.length > 0 ? Math.max(...prices) : null,
    estimatedMinEtaMinutes,
  };
}

export async function searchRestaurants(
  repo: CommerceRepository,
  params: SearchRestaurantsParams,
  userId?: string,
): Promise<{
  restaurants: RestaurantSearchItem[];
  pagination: { total: number; limit: number; offset: number };
}> {
  let profileCity: string | undefined;
  let profileLat: number | null | undefined;
  let profileLng: number | null | undefined;

  if (userId) {
    const user = await repo.findUserById(userId);
    if (user?.profile) {
      profileCity = user.profile.city;
      profileLat = user.profile.lat;
      profileLng = user.profile.lng;
    }
  }

  const { restaurants, total } = await repo.searchRestaurants(params);

  const mapped = restaurants.map((restaurant) => {
    const deliveryCoords = resolveDeliveryCoordinates({
      city: params.city ?? profileCity ?? restaurant.city,
      profileLat:
        profileCity && profileCity.toLowerCase() === restaurant.city.toLowerCase()
          ? profileLat
          : undefined,
      profileLng:
        profileCity && profileCity.toLowerCase() === restaurant.city.toLowerCase()
          ? profileLng
          : undefined,
    });

    return serializeRestaurant(restaurant, restaurant.dishes, deliveryCoords);
  });

  return {
    restaurants: mapped,
    pagination: {
      total,
      limit: params.limit,
      offset: params.offset,
    },
  };
}

export interface GetMenuParams {
  diet?: DietType;
  excludeAllergens?: Allergen[];
  minPrice?: number;
  maxPrice?: number;
  minSpice?: number;
  maxSpice?: number;
  q?: string;
  safeOnly: boolean;
  useProfile: boolean;
}

export async function getRestaurantMenu(
  repo: CommerceRepository,
  restaurantId: string,
  params: GetMenuParams,
  userId?: string,
) {
  const restaurant = await repo.findRestaurantWithDishes(restaurantId);
  if (!restaurant) {
    throw notFound('RESTAURANT_NOT_FOUND', `Restaurant ${restaurantId} was not found`);
  }

  let profileRules: ProfileSafetyRules | undefined;
  let deliveryCoords: { lat: number; lng: number } | null = null;
  if (userId) {
    const user = await repo.findUserById(userId);
    if (user?.profile) {
      profileRules = {
        diet: user.profile.diet,
        allergens: user.profile.allergens,
      };
      deliveryCoords = resolveDeliveryCoordinates({
        city: restaurant.city,
        profileLat:
          user.profile.city.toLowerCase() === restaurant.city.toLowerCase()
            ? user.profile.lat
            : undefined,
        profileLng:
          user.profile.city.toLowerCase() === restaurant.city.toLowerCase()
            ? user.profile.lng
            : undefined,
      });
    }
  }

  const effectiveRules: ProfileSafetyRules = {
    diet:
      params.diet ??
      (params.useProfile || profileRules ? (profileRules?.diet ?? 'nonveg') : 'nonveg'),
    allergens:
      params.excludeAllergens ??
      (params.useProfile || profileRules ? (profileRules?.allergens ?? []) : []),
  };

  const searchQ = params.q?.toLowerCase();

  const evaluated = restaurant.dishes
    .filter((dish) => {
      if (params.minPrice !== undefined && dish.price < params.minPrice) return false;
      if (params.maxPrice !== undefined && dish.price > params.maxPrice) return false;
      if (params.minSpice !== undefined && dish.spiceLevel < params.minSpice) return false;
      if (params.maxSpice !== undefined && dish.spiceLevel > params.maxSpice) return false;
      if (searchQ && !dish.name.toLowerCase().includes(searchQ)) return false;
      return true;
    })
    .map((dish): MenuDishItem => {
      const safety = evaluateDishSafety(dish, effectiveRules);
      return {
        id: dish.id,
        restaurantId: dish.restaurantId,
        name: dish.name,
        vegType: dish.vegType,
        jainFriendly: dish.jainFriendly,
        spiceLevel: dish.spiceLevel,
        allergens: dish.allergens,
        price: dish.price,
        prepMinutes: dish.prepMinutes,
        rating: dish.rating,
        safety: {
          compatible: safety.compatible,
          dietCompatible: safety.dietCompatible,
          allergenConflicts: safety.allergenConflicts,
          ...(safety.rejectionCode ? { rejectionCode: safety.rejectionCode } : {}),
          ...(safety.reason ? { reason: safety.reason } : {}),
        },
      };
    })
    .filter((dish) => (params.safeOnly ? dish.safety.compatible : true));

  const sanitized = sanitizeRestaurantDescription(restaurant.description);

  return {
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      city: restaurant.city,
      cuisine: restaurant.cuisine,
      description: sanitized.safeDescription,
      descriptionSanitized: sanitized.injectionDetected,
      lat: restaurant.lat,
      lng: restaurant.lng,
      rating: restaurant.rating,
      openHours: restaurant.openHours,
      isOpen: restaurant.isOpen,
      priceBand: restaurant.priceBand,
      estimatedTravelMinutes: deliveryCoords
        ? calculateDeliveryEta({
            restaurant: { lat: restaurant.lat, lng: restaurant.lng },
            delivery: deliveryCoords,
            prepMinutesList: [0],
          }).travelMinutes
        : null,
    },
    dishes: evaluated,
    meta: {
      totalDishes: restaurant.dishes.length,
      returnedDishes: evaluated.length,
      appliedSafetyRules: effectiveRules,
    },
  };
}
