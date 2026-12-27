import { z } from 'zod';
import { ALLERGEN_VALUES, DIET_TYPE_VALUES } from '../db/seed-lib.js';

const AllergenEnum = z.enum(ALLERGEN_VALUES);
const DietEnum = z.enum(DIET_TYPE_VALUES);

function parseCommaOrArrayAllergens(raw: unknown): unknown {
  if (raw === undefined || raw === null || raw === '') {
    return undefined;
  }
  const tokens = Array.isArray(raw) ? raw : [raw];
  const expanded = tokens
    .flatMap((entry) => String(entry).split(','))
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  return expanded.length > 0 ? expanded : undefined;
}

function parseOptionalBoolean(raw: unknown): unknown {
  if (raw === undefined || raw === null || raw === '') {
    return undefined;
  }
  if (typeof raw === 'boolean') {
    return raw;
  }
  if (raw === 'true' || raw === '1') {
    return true;
  }
  if (raw === 'false' || raw === '0') {
    return false;
  }
  return raw;
}

export const RegisterSchema = z.object({
  email: z.string().trim().email().max(255),
  password: z.string().min(8).max(128),
  name: z.string().trim().min(1).max(120),
  city: z.string().trim().min(1).max(80),
  diet: DietEnum.default('veg'),
  allergens: z.array(AllergenEnum).default([]),
  defaultAddress: z.string().trim().min(3).max(300).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  budget: z.number().int().positive().max(100000).nullable().optional(),
});

export const LoginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
});

export const UpdateProfileSchema = z
  .object({
    diet: DietEnum.optional(),
    allergens: z.array(AllergenEnum).optional(),
    city: z.string().trim().min(1).max(80).optional(),
    defaultAddress: z.string().trim().min(3).max(300).nullable().optional(),
    lat: z.number().min(-90).max(90).nullable().optional(),
    lng: z.number().min(-180).max(180).nullable().optional(),
    budget: z.number().int().positive().max(100000).nullable().optional(),
  })
  .refine(
    (v) =>
      (v.lat === undefined && v.lng === undefined) || (v.lat !== undefined && v.lng !== undefined),
    {
      message: 'lat and lng must be provided together',
    },
  );

export const SearchRestaurantsQuerySchema = z.object({
  city: z.string().trim().min(1).max(80).optional(),
  cuisine: z.string().trim().min(1).max(80).optional(),
  q: z.string().trim().min(1).max(120).optional(),
  diet: DietEnum.optional(),
  excludeAllergens: z.preprocess(parseCommaOrArrayAllergens, z.array(AllergenEnum).optional()),
  minPrice: z.coerce.number().int().min(0).max(100000).optional(),
  maxPrice: z.coerce.number().int().positive().max(100000).optional(),
  priceBand: z.coerce.number().int().min(1).max(4).optional(),
  maxPriceBand: z.coerce.number().int().min(1).max(4).optional(),
  minRating: z.coerce.number().min(0).max(5).optional(),
  minSpice: z.coerce.number().int().min(0).max(5).optional(),
  maxSpice: z.coerce.number().int().min(0).max(5).optional(),
  isOpen: z.preprocess(parseOptionalBoolean, z.boolean().optional()),
  sortBy: z.enum(['rating', 'price_band', 'name']).default('rating'),
  limit: z.coerce.number().int().min(1).max(120).default(20),
  offset: z.coerce.number().int().min(0).max(1000).default(0),
});

export const RestaurantIdParamSchema = z.object({
  restaurantId: z.string().trim().min(1).max(32),
});

export const MenuQuerySchema = z.object({
  diet: DietEnum.optional(),
  excludeAllergens: z.preprocess(parseCommaOrArrayAllergens, z.array(AllergenEnum).optional()),
  minPrice: z.coerce.number().int().min(0).max(100000).optional(),
  maxPrice: z.coerce.number().int().positive().max(100000).optional(),
  minSpice: z.coerce.number().int().min(0).max(5).optional(),
  maxSpice: z.coerce.number().int().min(0).max(5).optional(),
  q: z.string().trim().min(1).max(120).optional(),
  safeOnly: z.preprocess(parseOptionalBoolean, z.boolean().default(false)),
  useProfile: z.preprocess(parseOptionalBoolean, z.boolean().default(false)),
});

export const AddCartItemSchema = z.object({
  dishId: z.string().trim().min(1).max(32),
  quantity: z.number().int().min(1).max(50).default(1),
  replaceCart: z.boolean().default(false),
  maxBudget: z.number().int().positive().max(100000).optional(),
  allowBudgetOverride: z.boolean().default(false),
});

export const UpdateCartItemSchema = z.object({
  quantity: z.number().int().min(0).max(50),
  maxBudget: z.number().int().positive().max(100000).optional(),
  allowBudgetOverride: z.boolean().default(false),
});

export const CartItemParamSchema = z.object({
  itemId: z.string().trim().min(1).max(64),
});

export const OrderPreviewSchema = z
  .object({
    deliveryAddress: z.string().trim().min(3).max(300).optional(),
    deliveryLat: z.number().min(-90).max(90).optional(),
    deliveryLng: z.number().min(-180).max(180).optional(),
    maxBudget: z.number().int().positive().max(100000).optional(),
    allowBudgetOverride: z.boolean().default(false),
  })
  .refine(
    (v) =>
      (v.deliveryLat === undefined && v.deliveryLng === undefined) ||
      (v.deliveryLat !== undefined && v.deliveryLng !== undefined),
    {
      message: 'deliveryLat and deliveryLng must be provided together',
    },
  );

export const ConfirmationIdParamSchema = z.object({
  confirmationId: z.string().trim().min(1).max(64),
});

export const ConfirmOrderPreviewSchema = z.object({
  highValueConfirm: z.boolean().default(false),
});

export const PlaceOrderSchema = z.object({
  confirmationId: z.string().trim().min(1).max(64),
  allowBudgetOverride: z.boolean().default(false),
});

export const AgentChatRequestSchema = z.object({
  conversationId: z.string().trim().min(1).max(64).optional(),
  message: z.string().trim().min(1).max(2000),
  stream: z.boolean().default(false),
});

export const ConversationIdParamSchema = z.object({
  conversationId: z.string().trim().min(1).max(64),
});

export const OrderIdParamSchema = z.object({
  orderId: z.string().trim().min(1).max(64),
});

export const UpdateOrderStatusSchema = z.object({
  status: z.enum(['CONFIRMED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED']),
});
