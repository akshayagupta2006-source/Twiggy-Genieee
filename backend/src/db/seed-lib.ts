import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Allergen, DietType, PrismaClient, UserRole, VegType } from '@prisma/client';
import { z } from 'zod';

export const ALLERGEN_VALUES = [
  'gluten',
  'tree_nut',
  'peanut',
  'soy',
  'dairy',
  'egg',
  'shellfish',
] as const;

export const VEG_TYPE_VALUES = ['veg', 'egg', 'nonveg'] as const;
export const DIET_TYPE_VALUES = ['veg', 'jain', 'eggetarian', 'nonveg'] as const;

export const EXPECTED_RESTAURANT_COUNT = 120;
export const EXPECTED_DISH_COUNT = 3000;
export const EXPECTED_DISHES_PER_RESTAURANT = 25;

export const RestaurantRecordSchema = z.object({
  id: z.string().regex(/^R\d{3}$/),
  name: z.string().min(1),
  city: z.string().min(1),
  cuisine: z.string().min(1),
  description: z.string().min(1),
  lat: z.number(),
  lng: z.number(),
  rating: z.number().min(0).max(5),
  open_hours: z.string().min(1),
  is_open: z.boolean(),
  price_band: z.number().int().min(1).max(4),
});

export const DishRecordSchema = z.object({
  id: z.string().regex(/^D\d{4}$/),
  restaurant_id: z.string().regex(/^R\d{3}$/),
  name: z.string().min(1),
  veg_type: z.enum(VEG_TYPE_VALUES),
  jain_friendly: z.boolean(),
  spice_level: z.number().int().min(0).max(5),
  allergens: z.array(z.enum(ALLERGEN_VALUES)),
  price: z.number().int().positive(),
  prep_minutes: z.number().int().positive(),
  rating: z.number().min(0).max(5),
});

export type RestaurantRecord = z.infer<typeof RestaurantRecordSchema>;
export type DishRecord = z.infer<typeof DishRecordSchema>;

export interface LoadedDataset {
  restaurants: RestaurantRecord[];
  dishes: DishRecord[];
  stats: {
    restaurantCount: number;
    dishCount: number;
    duplicateDishNamePairs: number;
    spiceLevelZeroCount: number;
  };
}

export interface SeedProfileFixture {
  userId: string;
  email: string;
  name: string;
  passwordHash: string;
  role: UserRole;
  profileId: string;
  diet: DietType;
  allergens: Allergen[];
  city: string;
  defaultAddress: string;
  lat: number;
  lng: number;
  budget: number | null;
}

export const SEED_USER_PROFILES: readonly SeedProfileFixture[] = [
  {
    userId: 'seed-user-veg',
    email: 'veg.demo@twiggy-genie.local',
    name: 'Aarav Veg Demo',
    passwordHash: 'seed-placeholder-hash-not-for-prod-login',
    role: 'CUSTOMER',
    profileId: 'seed-profile-veg',
    diet: 'veg',
    allergens: ['peanut'],
    city: 'Bengaluru',
    defaultAddress: '12 MG Road, Bengaluru',
    lat: 12.968,
    lng: 77.5871,
    budget: 350,
  },
  {
    userId: 'seed-user-jain',
    email: 'jain.demo@twiggy-genie.local',
    name: 'Kavya Jain Demo',
    passwordHash: 'seed-placeholder-hash-not-for-prod-login',
    role: 'CUSTOMER',
    profileId: 'seed-profile-jain',
    diet: 'jain',
    allergens: ['gluten'],
    city: 'Mumbai',
    defaultAddress: '44 Marine Drive, Mumbai',
    lat: 19.059,
    lng: 72.8782,
    budget: 450,
  },
  {
    userId: 'seed-user-eggetarian',
    email: 'egg.demo@twiggy-genie.local',
    name: 'Rohan Eggetarian Demo',
    passwordHash: 'seed-placeholder-hash-not-for-prod-login',
    role: 'CUSTOMER',
    profileId: 'seed-profile-eggetarian',
    diet: 'eggetarian',
    allergens: ['shellfish'],
    city: 'Delhi',
    defaultAddress: '18 Connaught Place, Delhi',
    lat: 28.6225,
    lng: 77.2146,
    budget: 500,
  },
  {
    userId: 'seed-user-nonveg',
    email: 'nonveg.demo@twiggy-genie.local',
    name: 'Meera Nonveg Demo',
    passwordHash: 'seed-placeholder-hash-not-for-prod-login',
    role: 'CUSTOMER',
    profileId: 'seed-profile-nonveg',
    diet: 'nonveg',
    allergens: ['dairy'],
    city: 'Hyderabad',
    defaultAddress: '7 Jubilee Hills, Hyderabad',
    lat: 17.3892,
    lng: 78.4804,
    budget: 600,
  },
];

export interface SeedTxClient {
  restaurant: {
    upsert: (args: {
      where: { id: string };
      create: {
        id: string;
        name: string;
        city: string;
        cuisine: string;
        description: string;
        lat: number;
        lng: number;
        rating: number;
        openHours: string;
        isOpen: boolean;
        priceBand: number;
      };
      update: {
        name: string;
        city: string;
        cuisine: string;
        description: string;
        lat: number;
        lng: number;
        rating: number;
        openHours: string;
        isOpen: boolean;
        priceBand: number;
      };
    }) => Promise<unknown>;
    findMany: (args?: { select?: { id?: boolean } }) => Promise<Array<{ id: string }>>;
  };
  dish: {
    upsert: (args: {
      where: { id: string };
      create: {
        id: string;
        restaurantId: string;
        name: string;
        vegType: VegType;
        jainFriendly: boolean;
        spiceLevel: number;
        allergens: Allergen[];
        price: number;
        prepMinutes: number;
        rating: number;
      };
      update: {
        restaurantId: string;
        name: string;
        vegType: VegType;
        jainFriendly: boolean;
        spiceLevel: number;
        allergens: Allergen[];
        price: number;
        prepMinutes: number;
        rating: number;
      };
    }) => Promise<unknown>;
    findMany: (args?: {
      select?: {
        id?: boolean;
        restaurantId?: boolean;
        name?: boolean;
        spiceLevel?: boolean;
        allergens?: boolean;
        vegType?: boolean;
        jainFriendly?: boolean;
      };
    }) => Promise<
      Array<{
        id: string;
        restaurantId: string;
        name: string;
        spiceLevel: number;
        allergens: Allergen[];
        vegType: VegType;
        jainFriendly: boolean;
      }>
    >;
  };
  user: {
    upsert: (args: {
      where: { email: string };
      create: {
        id: string;
        email: string;
        passwordHash: string;
        name: string;
        role: UserRole;
      };
      update: {
        name: string;
        role: UserRole;
      };
    }) => Promise<{ id: string }>;
  };
  userProfile: {
    upsert: (args: {
      where: { userId: string };
      create: {
        id: string;
        userId: string;
        diet: DietType;
        allergens: Allergen[];
        city: string;
        defaultAddress: string;
        lat: number;
        lng: number;
        budget: number | null;
      };
      update: {
        diet: DietType;
        allergens: Allergen[];
        city: string;
        defaultAddress: string;
        lat: number;
        lng: number;
        budget: number | null;
      };
    }) => Promise<unknown>;
    findMany: (args?: {
      select?: { userId?: boolean; diet?: boolean; allergens?: boolean };
    }) => Promise<Array<{ userId: string; diet: DietType; allergens: Allergen[] }>>;
  };
}

export interface SeedClient extends SeedTxClient {
  $transaction: <T>(
    fn: (tx: SeedTxClient) => Promise<T>,
    options?: { maxWait?: number; timeout?: number },
  ) => Promise<T>;
}

export function resolveDatasetDir(customDir?: string): string {
  if (customDir) {
    return customDir;
  }

  const fromRoot = resolve(process.cwd(), 'dataset');
  if (existsSync(resolve(fromRoot, 'restaurants.json'))) {
    return fromRoot;
  }

  const fromWorkspace = resolve(process.cwd(), '..', 'dataset');
  if (existsSync(resolve(fromWorkspace, 'restaurants.json'))) {
    return fromWorkspace;
  }

  throw new Error('Unable to locate dataset directory containing restaurants.json and dishes.json');
}

export function loadAndValidateDatasets(datasetDir?: string): LoadedDataset {
  const dir = resolveDatasetDir(datasetDir);
  const rawRestaurants = JSON.parse(readFileSync(resolve(dir, 'restaurants.json'), 'utf8'));
  const rawDishes = JSON.parse(readFileSync(resolve(dir, 'dishes.json'), 'utf8'));

  const restaurants = z.array(RestaurantRecordSchema).parse(rawRestaurants);
  const dishes = z.array(DishRecordSchema).parse(rawDishes);

  if (restaurants.length !== EXPECTED_RESTAURANT_COUNT) {
    throw new Error(
      `Expected ${EXPECTED_RESTAURANT_COUNT} restaurants, found ${restaurants.length}`,
    );
  }
  if (dishes.length !== EXPECTED_DISH_COUNT) {
    throw new Error(`Expected ${EXPECTED_DISH_COUNT} dishes, found ${dishes.length}`);
  }

  const restaurantIds = new Set<string>();
  for (let i = 0; i < restaurants.length; i++) {
    const r = restaurants[i]!;
    const expectedId = `R${String(i + 1).padStart(3, '0')}`;
    if (r.id !== expectedId) {
      throw new Error(`Expected restaurant ID ${expectedId} at index ${i}, found ${r.id}`);
    }
    restaurantIds.add(r.id);
  }

  const dishesPerRestaurant = new Map<string, number>();
  const dishNamePairs = new Map<string, number>();
  let spiceLevelZeroCount = 0;

  for (let i = 0; i < dishes.length; i++) {
    const d = dishes[i]!;
    const expectedId = `D${String(i + 1).padStart(4, '0')}`;
    if (d.id !== expectedId) {
      throw new Error(`Expected dish ID ${expectedId} at index ${i}, found ${d.id}`);
    }
    if (!restaurantIds.has(d.restaurant_id)) {
      throw new Error(`Dish ${d.id} references unknown restaurant ${d.restaurant_id}`);
    }
    if (d.jain_friendly && d.veg_type !== 'veg') {
      throw new Error(`Dish ${d.id} is marked jain_friendly but veg_type is ${d.veg_type}`);
    }
    if (d.spice_level === 0) {
      spiceLevelZeroCount++;
    }

    dishesPerRestaurant.set(d.restaurant_id, (dishesPerRestaurant.get(d.restaurant_id) ?? 0) + 1);
    const pairKey = `${d.restaurant_id}::${d.name}`;
    dishNamePairs.set(pairKey, (dishNamePairs.get(pairKey) ?? 0) + 1);
  }

  for (const rId of restaurantIds) {
    const count = dishesPerRestaurant.get(rId) ?? 0;
    if (count !== EXPECTED_DISHES_PER_RESTAURANT) {
      throw new Error(
        `Restaurant ${rId} has ${count} dishes (expected ${EXPECTED_DISHES_PER_RESTAURANT})`,
      );
    }
  }

  const duplicateDishNamePairs = [...dishNamePairs.values()].filter((c) => c > 1).length;
  if (duplicateDishNamePairs === 0) {
    throw new Error('Expected duplicate (restaurant_id, name) pairs to be preserved in dataset');
  }
  if (spiceLevelZeroCount === 0) {
    throw new Error('Expected spice_level=0 dishes to be present in dataset');
  }

  return {
    restaurants,
    dishes,
    stats: {
      restaurantCount: restaurants.length,
      dishCount: dishes.length,
      duplicateDishNamePairs,
      spiceLevelZeroCount,
    },
  };
}

export async function seedDatabase(
  client: SeedClient | PrismaClient,
  datasetDir?: string,
): Promise<LoadedDataset['stats']> {
  const dataset = loadAndValidateDatasets(datasetDir);

  await (client as SeedClient).$transaction(
    async (tx) => {
      for (const r of dataset.restaurants) {
        const data = {
          name: r.name,
          city: r.city,
          cuisine: r.cuisine,
          description: r.description,
          lat: r.lat,
          lng: r.lng,
          rating: r.rating,
          openHours: r.open_hours,
          isOpen: r.is_open,
          priceBand: r.price_band,
        };

        await tx.restaurant.upsert({
          where: { id: r.id },
          create: { id: r.id, ...data },
          update: data,
        });
      }

      for (const d of dataset.dishes) {
        const data = {
          restaurantId: d.restaurant_id,
          name: d.name,
          vegType: d.veg_type,
          jainFriendly: d.jain_friendly,
          spiceLevel: d.spice_level,
          allergens: [...d.allergens],
          price: d.price,
          prepMinutes: d.prep_minutes,
          rating: d.rating,
        };

        await tx.dish.upsert({
          where: { id: d.id },
          create: { id: d.id, ...data },
          update: data,
        });
      }

      for (const fixture of SEED_USER_PROFILES) {
        const user = await tx.user.upsert({
          where: { email: fixture.email },
          create: {
            id: fixture.userId,
            email: fixture.email,
            passwordHash: fixture.passwordHash,
            name: fixture.name,
            role: fixture.role,
          },
          update: {
            name: fixture.name,
            role: fixture.role,
          },
        });

        await tx.userProfile.upsert({
          where: { userId: user.id },
          create: {
            id: fixture.profileId,
            userId: user.id,
            diet: fixture.diet,
            allergens: [...fixture.allergens],
            city: fixture.city,
            defaultAddress: fixture.defaultAddress,
            lat: fixture.lat,
            lng: fixture.lng,
            budget: fixture.budget,
          },
          update: {
            diet: fixture.diet,
            allergens: [...fixture.allergens],
            city: fixture.city,
            defaultAddress: fixture.defaultAddress,
            lat: fixture.lat,
            lng: fixture.lng,
            budget: fixture.budget,
          },
        });
      }
    },
    { maxWait: 10_000, timeout: 60_000 },
  );

  return dataset.stats;
}

export interface SeedValidationReport {
  restaurantCount: number;
  dishCount: number;
  duplicateDishNamePairs: number;
  spiceLevelZeroCount: number;
  dietProfilesPresent: DietType[];
}

export async function validateSeededDatabase(
  client: SeedTxClient | PrismaClient,
): Promise<SeedValidationReport> {
  const db = client as SeedTxClient;
  const restaurants = await db.restaurant.findMany({ select: { id: true } });
  const dishes = await db.dish.findMany({
    select: {
      id: true,
      restaurantId: true,
      name: true,
      spiceLevel: true,
      allergens: true,
      vegType: true,
      jainFriendly: true,
    },
  });
  const profiles = await db.userProfile.findMany({
    select: { userId: true, diet: true, allergens: true },
  });

  if (restaurants.length !== EXPECTED_RESTAURANT_COUNT) {
    throw new Error(
      `Seed validation failed: expected ${EXPECTED_RESTAURANT_COUNT} restaurants, got ${restaurants.length}`,
    );
  }
  if (dishes.length !== EXPECTED_DISH_COUNT) {
    throw new Error(
      `Seed validation failed: expected ${EXPECTED_DISH_COUNT} dishes, got ${dishes.length}`,
    );
  }

  const restaurantIds = new Set(restaurants.map((r) => r.id));
  for (let i = 1; i <= EXPECTED_RESTAURANT_COUNT; i++) {
    const id = `R${String(i).padStart(3, '0')}`;
    if (!restaurantIds.has(id)) {
      throw new Error(`Seed validation failed: missing restaurant ${id}`);
    }
  }

  const dishIds = new Set(dishes.map((d) => d.id));
  for (let i = 1; i <= EXPECTED_DISH_COUNT; i++) {
    const id = `D${String(i).padStart(4, '0')}`;
    if (!dishIds.has(id)) {
      throw new Error(`Seed validation failed: missing dish ${id}`);
    }
  }

  const dishesPerRestaurant = new Map<string, number>();
  const namePairs = new Map<string, number>();
  let spiceLevelZeroCount = 0;

  for (const dish of dishes) {
    if (!restaurantIds.has(dish.restaurantId)) {
      throw new Error(
        `Seed validation failed: dish ${dish.id} references missing restaurant ${dish.restaurantId}`,
      );
    }
    if (dish.spiceLevel < 0 || dish.spiceLevel > 5) {
      throw new Error(
        `Seed validation failed: dish ${dish.id} has invalid spice_level ${dish.spiceLevel}`,
      );
    }
    if (dish.spiceLevel === 0) {
      spiceLevelZeroCount++;
    }
    if (!Array.isArray(dish.allergens)) {
      throw new Error(`Seed validation failed: dish ${dish.id} allergens must be structured array`);
    }

    dishesPerRestaurant.set(
      dish.restaurantId,
      (dishesPerRestaurant.get(dish.restaurantId) ?? 0) + 1,
    );
    const key = `${dish.restaurantId}::${dish.name}`;
    namePairs.set(key, (namePairs.get(key) ?? 0) + 1);
  }

  for (const rId of restaurantIds) {
    const count = dishesPerRestaurant.get(rId) ?? 0;
    if (count !== EXPECTED_DISHES_PER_RESTAURANT) {
      throw new Error(
        `Seed validation failed: restaurant ${rId} has ${count} dishes instead of ${EXPECTED_DISHES_PER_RESTAURANT}`,
      );
    }
  }

  const duplicateDishNamePairs = [...namePairs.values()].filter((c) => c > 1).length;
  if (duplicateDishNamePairs === 0) {
    throw new Error('Seed validation failed: duplicate dish names were collapsed');
  }
  if (spiceLevelZeroCount === 0) {
    throw new Error('Seed validation failed: no spice_level=0 dishes persisted');
  }

  const dietSet = new Set(profiles.map((p) => p.diet));
  for (const requiredDiet of DIET_TYPE_VALUES) {
    if (!dietSet.has(requiredDiet)) {
      throw new Error(
        `Seed validation failed: missing user profile for diet type "${requiredDiet}"`,
      );
    }
  }

  return {
    restaurantCount: restaurants.length,
    dishCount: dishes.length,
    duplicateDishNamePairs,
    spiceLevelZeroCount,
    dietProfilesPresent: [...dietSet],
  };
}
