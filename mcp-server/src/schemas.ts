import {
  ALLERGEN_VALUES,
  DIET_TYPE_VALUES,
  VEG_TYPE_VALUES,
} from '@twiggy-genie/backend/db/seed-lib';
import { z } from 'zod';

const AllergenEnum = z.enum(ALLERGEN_VALUES);
const DietEnum = z.enum(DIET_TYPE_VALUES);
const VegTypeEnum = z.enum(VEG_TYPE_VALUES);

const PricingSchema = z.object({
  currency: z.literal('INR'),
  subtotal: z.number().int().nonnegative(),
  deliveryFee: z.number().int().nonnegative(),
  taxAmount: z.number().int().nonnegative(),
  totalAmount: z.number().int().nonnegative(),
  requiresHighValueConfirm: z.boolean(),
  budgetExceeded: z.boolean(),
});

const EtaSchema = z.object({
  prepMinutes: z.number().int().nonnegative(),
  travelMinutes: z.number().int().nonnegative(),
  distanceKm: z.number().nonnegative(),
  etaMinutes: z.number().int().nonnegative(),
});

const CartSchema = z.object({
  id: z.string().nullable(),
  status: z.literal('ACTIVE'),
  restaurant: z
    .object({
      id: z.string(),
      name: z.string(),
      city: z.string(),
      cuisine: z.string(),
      description: z.string(),
      descriptionSanitized: z.boolean(),
      isOpen: z.boolean(),
    })
    .nullable(),
  items: z.array(
    z.object({
      id: z.string(),
      dishId: z.string(),
      name: z.string(),
      vegType: VegTypeEnum,
      jainFriendly: z.boolean(),
      spiceLevel: z.number().int().min(0).max(5),
      allergens: z.array(AllergenEnum),
      unitPrice: z.number().int().positive(),
      quantity: z.number().int().positive(),
      lineTotal: z.number().int().positive(),
      prepMinutes: z.number().int().positive(),
    }),
  ),
  pricing: PricingSchema,
  eta: EtaSchema.nullable(),
  policyWarnings: z.array(z.string()),
});

const OrderSchema = z.object({
  id: z.string(),
  userId: z.string(),
  restaurantId: z.string(),
  status: z.enum([
    'PLACED',
    'CONFIRMED',
    'PREPARING',
    'OUT_FOR_DELIVERY',
    'DELIVERED',
    'CANCELLED',
  ]),
  deliveryAddress: z.string(),
  deliveryLat: z.number().nullable(),
  deliveryLng: z.number().nullable(),
  totalAmount: z.number().int().nonnegative(),
  etaMinutes: z.number().int().nonnegative(),
  highValueConfirmed: z.boolean(),
  placedAt: z.string(),
  updatedAt: z.string(),
  cancellable: z.boolean(),
  trackingSteps: z.array(
    z.object({
      step: z.string(),
      completed: z.boolean(),
      current: z.boolean(),
    }),
  ),
  restaurant: z.object({
    id: z.string(),
    name: z.string(),
    city: z.string(),
    cuisine: z.string(),
    description: z.string(),
    descriptionSanitized: z.boolean(),
    isOpen: z.boolean(),
  }),
  items: z.array(
    z.object({
      id: z.string(),
      dishId: z.string(),
      dishName: z.string(),
      unitPrice: z.number().int().positive(),
      quantity: z.number().int().positive(),
      lineTotal: z.number().int().positive(),
    }),
  ),
});

export const SearchRestaurantsInputSchema = z
  .object({
    city: z.string().trim().min(1).max(80).optional(),
    cuisine: z.string().trim().min(1).max(80).optional(),
    q: z.string().trim().min(1).max(120).optional(),
    diet: DietEnum.optional(),
    excludeAllergens: z.array(AllergenEnum).optional(),
    minPrice: z.number().int().min(0).max(100000).optional(),
    maxPrice: z.number().int().positive().max(100000).optional(),
    priceBand: z.number().int().min(1).max(4).optional(),
    maxPriceBand: z.number().int().min(1).max(4).optional(),
    minRating: z.number().min(0).max(5).optional(),
    minSpice: z.number().int().min(0).max(5).optional(),
    maxSpice: z.number().int().min(0).max(5).optional(),
    isOpen: z.boolean().optional(),
    useProfile: z.boolean().default(false),
    sortBy: z.enum(['rating', 'price_band', 'name']).default('rating'),
    limit: z.number().int().min(1).max(120).default(20),
    offset: z.number().int().min(0).max(1000).default(0),
  })
  .strict();

export const SearchRestaurantsOutputSchema = z.object({
  restaurants: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      city: z.string(),
      cuisine: z.string(),
      description: z.string(),
      descriptionSanitized: z.boolean(),
      lat: z.number(),
      lng: z.number(),
      rating: z.number(),
      openHours: z.string(),
      isOpen: z.boolean(),
      priceBand: z.number().int(),
      matchingDishesCount: z.number().int().nonnegative(),
      minDishPrice: z.number().int().nullable(),
      maxDishPrice: z.number().int().nullable(),
      estimatedMinEtaMinutes: z.number().int().nullable(),
    }),
  ),
  pagination: z.object({
    total: z.number().int().nonnegative(),
    limit: z.number().int().positive(),
    offset: z.number().int().nonnegative(),
  }),
});

export const GetMenuInputSchema = z
  .object({
    restaurantId: z.string().trim().min(1).max(32),
    diet: DietEnum.optional(),
    excludeAllergens: z.array(AllergenEnum).optional(),
    minPrice: z.number().int().min(0).max(100000).optional(),
    maxPrice: z.number().int().positive().max(100000).optional(),
    minSpice: z.number().int().min(0).max(5).optional(),
    maxSpice: z.number().int().min(0).max(5).optional(),
    q: z.string().trim().min(1).max(120).optional(),
    safeOnly: z.boolean().default(false),
    useProfile: z.boolean().default(true),
  })
  .strict();

export const GetMenuOutputSchema = z.object({
  restaurant: z.object({
    id: z.string(),
    name: z.string(),
    city: z.string(),
    cuisine: z.string(),
    description: z.string(),
    descriptionSanitized: z.boolean(),
    lat: z.number(),
    lng: z.number(),
    rating: z.number(),
    openHours: z.string(),
    isOpen: z.boolean(),
    priceBand: z.number().int(),
    estimatedTravelMinutes: z.number().int().nullable(),
  }),
  dishes: z.array(
    z.object({
      id: z.string(),
      restaurantId: z.string(),
      name: z.string(),
      vegType: VegTypeEnum,
      jainFriendly: z.boolean(),
      spiceLevel: z.number().int().min(0).max(5),
      allergens: z.array(AllergenEnum),
      price: z.number().int().positive(),
      prepMinutes: z.number().int().positive(),
      rating: z.number(),
      safety: z.object({
        compatible: z.boolean(),
        dietCompatible: z.boolean(),
        allergenConflicts: z.array(AllergenEnum),
        rejectionCode: z.enum(['DIET_INCOMPATIBLE', 'ALLERGEN_CONFLICT']).optional(),
        reason: z.string().optional(),
      }),
    }),
  ),
  meta: z.object({
    totalDishes: z.number().int().nonnegative(),
    returnedDishes: z.number().int().nonnegative(),
    appliedSafetyRules: z.object({
      diet: DietEnum,
      allergens: z.array(AllergenEnum),
    }),
  }),
});

export const AddToCartInputSchema = z
  .object({
    mode: z.enum(['add', 'set', 'remove', 'clear']).default('add'),
    dishId: z.string().trim().min(1).max(32).optional(),
    quantity: z.number().int().min(0).max(50).default(1),
    replaceCart: z.boolean().default(false),
    maxBudget: z.number().int().positive().max(100000).optional(),
    allowBudgetOverride: z.boolean().default(false),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.mode !== 'clear' && !v.dishId) {
      ctx.addIssue({
        code: 'custom',
        path: ['dishId'],
        message: 'dishId is required unless mode is clear',
      });
    }
    if (v.mode === 'add' && v.quantity < 1) {
      ctx.addIssue({
        code: 'custom',
        path: ['quantity'],
        message: 'quantity must be at least 1 in add mode',
      });
    }
  });

export const CartOutputSchema = z.object({
  cart: CartSchema,
});

export const ViewCartInputSchema = z.object({}).strict();

export const PreviewOrderInputSchema = z
  .object({
    deliveryAddress: z.string().trim().min(3).max(300).optional(),
    deliveryLat: z.number().min(-90).max(90).optional(),
    deliveryLng: z.number().min(-180).max(180).optional(),
    maxBudget: z.number().int().positive().max(100000).optional(),
    allowBudgetOverride: z.boolean().default(false),
  })
  .strict()
  .refine(
    (v) =>
      (v.deliveryLat === undefined && v.deliveryLng === undefined) ||
      (v.deliveryLat !== undefined && v.deliveryLng !== undefined),
    { message: 'deliveryLat and deliveryLng must be provided together' },
  );

export const PreviewOrderOutputSchema = z.object({
  preview: z.object({
    confirmationId: z.string(),
    status: z.enum([
      'PENDING',
      'CONFIRMED',
      'HIGH_VALUE_CONFIRMED',
      'CONSUMED',
      'EXPIRED',
      'REJECTED',
    ]),
    expiresAt: z.string(),
    requiresHighValueConfirm: z.boolean(),
    readyToPlace: z.boolean(),
    deliveryAddress: z.string(),
    deliveryCoordinates: z.object({
      lat: z.number(),
      lng: z.number(),
    }),
    pricing: PricingSchema,
    eta: EtaSchema,
    restaurant: z.object({
      id: z.string(),
      name: z.string(),
      city: z.string(),
      cuisine: z.string(),
      description: z.string(),
      descriptionSanitized: z.boolean(),
    }),
    items: z.array(
      z.object({
        dishId: z.string(),
        dishName: z.string(),
        unitPrice: z.number().int().positive(),
        quantity: z.number().int().positive(),
        lineTotal: z.number().int().positive(),
      }),
    ),
  }),
});

export const PlaceOrderInputSchema = z
  .object({
    confirmationId: z.string().trim().min(1).max(64),
    confirmed: z.boolean(),
    highValueConfirmed: z.boolean().optional(),
    allowBudgetOverride: z.boolean().default(false),
  })
  .strict();

export const OrderOutputSchema = z.object({
  order: OrderSchema,
});

export const TrackOrderInputSchema = z
  .object({
    orderId: z.string().trim().min(1).max(64),
  })
  .strict();

export const CancelOrderInputSchema = z
  .object({
    orderId: z.string().trim().min(1).max(64),
  })
  .strict();
