import type { Allergen, DietType, VegType } from '@prisma/client';
import type {
  CartWithRelations,
  CommerceRepository,
  CommerceTx,
} from '../db/commerce-repository.js';
import { sanitizeRestaurantDescription } from '../domain/catalog-sanitization.js';
import { evaluateDishSafety } from '../domain/diet-safety.js';
import {
  calculateDeliveryEta,
  calculateOrderPricing,
  resolveDeliveryCoordinates,
  type EtaBreakdown,
  type PricingBreakdown,
} from '../domain/eta-pricing.js';
import { badRequest, conflict, notFound, unprocessableEntity } from '../errors.js';

export const MAX_ITEM_QUANTITY = 50;

export interface CartItemView {
  id: string;
  dishId: string;
  name: string;
  vegType: VegType;
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: Allergen[];
  unitPrice: number;
  quantity: number;
  lineTotal: number;
  prepMinutes: number;
}

export interface CartView {
  id: string | null;
  status: 'ACTIVE';
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    description: string;
    descriptionSanitized: boolean;
    isOpen: boolean;
  } | null;
  items: CartItemView[];
  pricing: PricingBreakdown;
  eta: EtaBreakdown | null;
  policyWarnings: string[];
}

export function resolveEffectiveBudget(
  profileBudget: number | null | undefined,
  requestMaxBudget?: number | null,
): number | null {
  if (profileBudget != null && requestMaxBudget != null) {
    return Math.min(profileBudget, requestMaxBudget);
  }
  return requestMaxBudget ?? profileBudget ?? null;
}

function assertBudgetWithinLimit(
  prospectiveTotal: number,
  effectiveBudget: number | null,
  allowBudgetOverride?: boolean,
): void {
  if (!allowBudgetOverride && effectiveBudget != null && prospectiveTotal > effectiveBudget) {
    throw unprocessableEntity(
      'BUDGET_EXCEEDED',
      `Cart total Rs.${prospectiveTotal} exceeds your budget limit of Rs.${effectiveBudget}`,
      {
        totalAmount: prospectiveTotal,
        budget: effectiveBudget,
      },
    );
  }
}

export function buildCartView(
  cart: CartWithRelations | null,
  profile: {
    city: string;
    lat: number | null;
    lng: number | null;
    diet: DietType;
    allergens: Allergen[];
    budget: number | null;
  },
): CartView {
  if (!cart || cart.items.length === 0) {
    return {
      id: cart?.id ?? null,
      status: 'ACTIVE',
      restaurant: null,
      items: [],
      pricing: calculateOrderPricing([], profile.budget),
      eta: null,
      policyWarnings: [],
    };
  }

  const items: CartItemView[] = cart.items.map((item) => ({
    id: item.id,
    dishId: item.dishId,
    name: item.dish.name,
    vegType: item.dish.vegType,
    jainFriendly: item.dish.jainFriendly,
    spiceLevel: item.dish.spiceLevel,
    allergens: item.dish.allergens,
    unitPrice: item.dish.price,
    quantity: item.quantity,
    lineTotal: item.dish.price * item.quantity,
    prepMinutes: item.dish.prepMinutes,
  }));

  const pricing = calculateOrderPricing(items, profile.budget);

  const deliveryCoords = resolveDeliveryCoordinates({
    city: cart.restaurant?.city ?? profile.city,
    profileLat:
      cart.restaurant && cart.restaurant.city.toLowerCase() === profile.city.toLowerCase()
        ? profile.lat
        : undefined,
    profileLng:
      cart.restaurant && cart.restaurant.city.toLowerCase() === profile.city.toLowerCase()
        ? profile.lng
        : undefined,
  });

  const eta = cart.restaurant
    ? calculateDeliveryEta({
        restaurant: { lat: cart.restaurant.lat, lng: cart.restaurant.lng },
        delivery: deliveryCoords,
        prepMinutesList: items.map((i) => i.prepMinutes),
      })
    : null;

  const policyWarnings: string[] = [];
  if (cart.restaurant && !cart.restaurant.isOpen) {
    policyWarnings.push(`Restaurant ${cart.restaurant.name} is currently closed`);
  }
  if (pricing.budgetExceeded && profile.budget != null) {
    policyWarnings.push(
      `Cart total Rs.${pricing.totalAmount} exceeds configured budget Rs.${profile.budget}`,
    );
  }
  if (pricing.requiresHighValueConfirm) {
    policyWarnings.push(
      `Order total Rs.${pricing.totalAmount} exceeds Rs.2000 and will require a second explicit confirmation`,
    );
  }

  const sanitizedRestaurant = cart.restaurant
    ? (() => {
        const s = sanitizeRestaurantDescription(cart.restaurant.description);
        return {
          id: cart.restaurant.id,
          name: cart.restaurant.name,
          city: cart.restaurant.city,
          cuisine: cart.restaurant.cuisine,
          description: s.safeDescription,
          descriptionSanitized: s.injectionDetected,
          isOpen: cart.restaurant.isOpen,
        };
      })()
    : null;

  return {
    id: cart.id,
    status: 'ACTIVE',
    restaurant: sanitizedRestaurant,
    items,
    pricing,
    eta,
    policyWarnings,
  };
}

async function requireUserWithProfile(tx: CommerceTx, userId: string) {
  const user = await tx.findUserById(userId);
  if (!user || !user.profile) {
    throw notFound('PROFILE_NOT_FOUND', 'User profile not found');
  }
  return user.profile;
}

export async function getCart(repo: CommerceRepository, userId: string): Promise<CartView> {
  const profile = await requireUserWithProfile(repo, userId);
  const cart = await repo.findActiveCartByUserId(userId);
  return buildCartView(cart, profile);
}

export async function addCartItem(
  repo: CommerceRepository,
  userId: string,
  input: {
    dishId: string;
    quantity: number;
    replaceCart: boolean;
    maxBudget?: number;
    allowBudgetOverride?: boolean;
  },
): Promise<CartView> {
  return repo.withTransaction(async (tx) => {
    const profile = await requireUserWithProfile(tx, userId);
    const dish = await tx.findDishWithRestaurant(input.dishId);
    if (!dish) {
      throw notFound('DISH_NOT_FOUND', `Dish ${input.dishId} was not found`);
    }

    if (!dish.restaurant.isOpen) {
      throw conflict(
        'RESTAURANT_CLOSED',
        `Restaurant "${dish.restaurant.name}" (${dish.restaurant.id}) is closed and not accepting orders`,
      );
    }

    const safety = evaluateDishSafety(dish, {
      diet: profile.diet,
      allergens: profile.allergens,
    });
    if (!safety.compatible) {
      throw unprocessableEntity(
        safety.rejectionCode ?? 'DIET_INCOMPATIBLE',
        safety.reason ?? 'Dish violates user dietary or allergen restrictions',
        {
          dishId: dish.id,
          dishName: dish.name,
          diet: profile.diet,
          userAllergens: profile.allergens,
          allergenConflicts: safety.allergenConflicts,
        },
      );
    }

    let cart = await tx.findActiveCartByUserId(userId);
    if (!cart) {
      cart = await tx.createActiveCart(userId, dish.restaurantId);
    }

    let currentItems = cart.items;
    if (
      cart.items.length > 0 &&
      cart.restaurantId !== null &&
      cart.restaurantId !== dish.restaurantId
    ) {
      if (!input.replaceCart) {
        throw conflict(
          'DIFFERENT_RESTAURANT',
          `Active cart already contains items from restaurant ${cart.restaurantId}. Clear cart or set replaceCart=true to switch restaurants.`,
          {
            currentRestaurantId: cart.restaurantId,
            requestedRestaurantId: dish.restaurantId,
          },
        );
      }
      currentItems = [];
    }

    const existingItem = currentItems.find((i) => i.dishId === dish.id);
    const nextQty = (existingItem?.quantity ?? 0) + input.quantity;
    if (nextQty > MAX_ITEM_QUANTITY) {
      throw badRequest(
        'MAX_QUANTITY_EXCEEDED',
        `Quantity cannot exceed ${MAX_ITEM_QUANTITY} per dish`,
      );
    }

    const prospectiveTotal =
      currentItems.reduce(
        (sum, item) => sum + (item.dishId === dish.id ? 0 : item.dish.price * item.quantity),
        0,
      ) +
      dish.price * nextQty;

    assertBudgetWithinLimit(
      prospectiveTotal,
      resolveEffectiveBudget(profile.budget, input.maxBudget),
      input.allowBudgetOverride,
    );

    if (
      cart.items.length > 0 &&
      cart.restaurantId !== null &&
      cart.restaurantId !== dish.restaurantId &&
      input.replaceCart
    ) {
      await tx.clearCartItems(cart.id);
      await tx.updateCart(cart.id, { restaurantId: dish.restaurantId });
      await tx.expireOpenCartConfirmations(cart.id);
      cart = await tx.findActiveCartByUserId(userId);
      if (!cart) {
        throw notFound('CART_NOT_FOUND', 'Active cart not found after reset');
      }
    }

    if (cart.restaurantId !== dish.restaurantId) {
      await tx.updateCart(cart.id, { restaurantId: dish.restaurantId });
    }

    await tx.upsertCartItem(cart.id, dish.id, nextQty);
    await tx.expireOpenCartConfirmations(cart.id);

    const updatedCart = await tx.findActiveCartByUserId(userId);
    return buildCartView(updatedCart, profile);
  });
}

export async function setCartItemQuantity(
  repo: CommerceRepository,
  userId: string,
  dishId: string,
  input: {
    quantity: number;
    replaceCart?: boolean;
    maxBudget?: number;
    allowBudgetOverride?: boolean;
  },
): Promise<CartView> {
  if (input.quantity === 0) {
    return removeCartItem(repo, userId, dishId);
  }

  const existingCart = await repo.findActiveCartByUserId(userId);
  const existingItem = existingCart?.items.find((i) => i.id === dishId || i.dishId === dishId);
  if (existingItem) {
    return updateCartItem(repo, userId, existingItem.id, {
      quantity: input.quantity,
      maxBudget: input.maxBudget,
      allowBudgetOverride: input.allowBudgetOverride,
    });
  }

  return addCartItem(repo, userId, {
    dishId,
    quantity: input.quantity,
    replaceCart: input.replaceCart ?? false,
    maxBudget: input.maxBudget,
    allowBudgetOverride: input.allowBudgetOverride,
  });
}

export async function updateCartItem(
  repo: CommerceRepository,
  userId: string,
  itemIdOrDishId: string,
  input: {
    quantity: number;
    maxBudget?: number;
    allowBudgetOverride?: boolean;
  },
): Promise<CartView> {
  return repo.withTransaction(async (tx) => {
    const profile = await requireUserWithProfile(tx, userId);
    const cart = await tx.findActiveCartByUserId(userId);
    if (!cart || cart.items.length === 0) {
      throw notFound('CART_ITEM_NOT_FOUND', 'No active cart item found');
    }

    const item = cart.items.find((i) => i.id === itemIdOrDishId || i.dishId === itemIdOrDishId);
    if (!item) {
      throw notFound('CART_ITEM_NOT_FOUND', `Cart item "${itemIdOrDishId}" was not found`);
    }

    if (input.quantity === 0) {
      await tx.deleteCartItem(item.id);
      if (cart.items.length === 1) {
        await tx.updateCart(cart.id, { restaurantId: null });
      }
      await tx.expireOpenCartConfirmations(cart.id);
      const updated = await tx.findActiveCartByUserId(userId);
      return buildCartView(updated, profile);
    }

    if (cart.restaurant && !cart.restaurant.isOpen) {
      throw conflict(
        'RESTAURANT_CLOSED',
        `Restaurant "${cart.restaurant.name}" (${cart.restaurant.id}) is closed`,
      );
    }

    const safety = evaluateDishSafety(item.dish, {
      diet: profile.diet,
      allergens: profile.allergens,
    });
    if (!safety.compatible) {
      throw unprocessableEntity(
        safety.rejectionCode ?? 'DIET_INCOMPATIBLE',
        safety.reason ?? 'Dish violates user dietary or allergen restrictions',
      );
    }

    const prospectiveTotal = cart.items.reduce(
      (sum, entry) =>
        sum + entry.dish.price * (entry.id === item.id ? input.quantity : entry.quantity),
      0,
    );
    assertBudgetWithinLimit(
      prospectiveTotal,
      resolveEffectiveBudget(profile.budget, input.maxBudget),
      input.allowBudgetOverride,
    );

    await tx.updateCartItemQuantity(item.id, input.quantity);
    await tx.expireOpenCartConfirmations(cart.id);

    const updated = await tx.findActiveCartByUserId(userId);
    return buildCartView(updated, profile);
  });
}

export async function removeCartItem(
  repo: CommerceRepository,
  userId: string,
  itemIdOrDishId: string,
): Promise<CartView> {
  return updateCartItem(repo, userId, itemIdOrDishId, { quantity: 0 });
}

export async function clearCart(repo: CommerceRepository, userId: string): Promise<CartView> {
  return repo.withTransaction(async (tx) => {
    const profile = await requireUserWithProfile(tx, userId);
    const cart = await tx.findActiveCartByUserId(userId);
    if (cart) {
      await tx.clearCartItems(cart.id);
      await tx.updateCart(cart.id, { restaurantId: null });
      await tx.expireOpenCartConfirmations(cart.id);
    }
    const updated = await tx.findActiveCartByUserId(userId);
    return buildCartView(updated, profile);
  });
}
