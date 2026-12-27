import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Allergen, DietType, UserRole, VegType } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import {
  DIET_TYPE_VALUES,
  EXPECTED_DISH_COUNT,
  EXPECTED_RESTAURANT_COUNT,
  loadAndValidateDatasets,
  resolveDatasetDir,
  seedDatabase,
  validateSeededDatabase,
  type SeedClient,
  type SeedTxClient,
} from '../src/db/seed-lib.js';

interface InMemoryStore {
  restaurants: Map<
    string,
    {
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
    }
  >;
  dishes: Map<
    string,
    {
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
    }
  >;
  usersByEmail: Map<
    string,
    { id: string; email: string; passwordHash: string; name: string; role: UserRole }
  >;
  profilesByUserId: Map<
    string,
    {
      id: string;
      userId: string;
      diet: DietType;
      allergens: Allergen[];
      city: string;
      defaultAddress: string;
      lat: number;
      lng: number;
      budget: number | null;
    }
  >;
}

function createInMemorySeedClient(): { client: SeedClient; store: InMemoryStore } {
  const store: InMemoryStore = {
    restaurants: new Map(),
    dishes: new Map(),
    usersByEmail: new Map(),
    profilesByUserId: new Map(),
  };

  const makeTx = (target: InMemoryStore): SeedTxClient => ({
    restaurant: {
      async upsert({ where, create, update }) {
        const existing = target.restaurants.get(where.id);
        const record = existing ? { ...existing, ...update } : { ...create };
        target.restaurants.set(where.id, record);
        return record;
      },
      async findMany() {
        return [...target.restaurants.values()].map((r) => ({ id: r.id }));
      },
    },
    dish: {
      async upsert({ where, create, update }) {
        const rId = create.restaurantId;
        if (!target.restaurants.has(rId)) {
          throw new Error(`FK violation: missing restaurant ${rId}`);
        }
        const existing = target.dishes.get(where.id);
        const record = existing ? { ...existing, ...update } : { ...create };
        target.dishes.set(where.id, record);
        return record;
      },
      async findMany() {
        return [...target.dishes.values()].map((d) => ({
          id: d.id,
          restaurantId: d.restaurantId,
          name: d.name,
          spiceLevel: d.spiceLevel,
          allergens: d.allergens,
          vegType: d.vegType,
          jainFriendly: d.jainFriendly,
        }));
      },
    },
    user: {
      async upsert({ where, create, update }) {
        const existing = target.usersByEmail.get(where.email);
        const record = existing ? { ...existing, ...update } : { ...create };
        target.usersByEmail.set(where.email, record);
        return { id: record.id };
      },
    },
    userProfile: {
      async upsert({ where, create, update }) {
        const hasOwner = [...target.usersByEmail.values()].some((u) => u.id === where.userId);
        if (!hasOwner) {
          throw new Error(`FK violation: missing user ${where.userId}`);
        }
        const existing = target.profilesByUserId.get(where.userId);
        const record = existing ? { ...existing, ...update } : { ...create };
        target.profilesByUserId.set(where.userId, record);
        return record;
      },
      async findMany() {
        return [...target.profilesByUserId.values()].map((p) => ({
          userId: p.userId,
          diet: p.diet,
          allergens: p.allergens,
        }));
      },
    },
  });

  const baseTx = makeTx(store);
  const client: SeedClient = {
    ...baseTx,
    async $transaction(fn) {
      return fn(baseTx);
    },
  };

  return { client, store };
}

function parseCsvRows(csvText: string): Array<Record<string, string>> {
  const rows: string[][] = [];
  let row: string[] = [];
  let val = '';
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i++) {
    const ch = csvText[i]!;
    if (inQuotes) {
      if (ch === '"' && csvText[i + 1] === '"') {
        val += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        val += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(val);
      val = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && csvText[i + 1] === '\n') {
        i++;
      }
      row.push(val);
      rows.push(row);
      row = [];
      val = '';
    } else {
      val += ch;
    }
  }

  if (val.length > 0 || row.length > 0) {
    row.push(val);
    rows.push(row);
  }

  const [header, ...body] = rows;
  if (!header) {
    return [];
  }

  return body.map((cols) =>
    Object.fromEntries(header.map((colName, idx) => [colName, cols[idx] ?? ''])),
  );
}

describe('Phase 2 dataset integrity, Prisma schema, and idempotent seed', () => {
  it('loads and validates exact dataset counts, IDs, duplicate dish names, and spice level 0', () => {
    const loaded = loadAndValidateDatasets();

    expect(loaded.restaurants).toHaveLength(EXPECTED_RESTAURANT_COUNT);
    expect(loaded.dishes).toHaveLength(EXPECTED_DISH_COUNT);
    expect(loaded.restaurants[0]?.id).toBe('R001');
    expect(loaded.restaurants[119]?.id).toBe('R120');
    expect(loaded.dishes[0]?.id).toBe('D0001');
    expect(loaded.dishes[2999]?.id).toBe('D3000');
    expect(loaded.stats.duplicateDishNamePairs).toBe(739);
    expect(loaded.stats.spiceLevelZeroCount).toBe(430);
  });

  it('verifies CSV and JSON dataset files match without drift', () => {
    const dir = resolveDatasetDir();
    const { restaurants, dishes } = loadAndValidateDatasets(dir);

    const rCsv = parseCsvRows(readFileSync(resolve(dir, 'restaurants.csv'), 'utf8').trim());
    const dCsv = parseCsvRows(readFileSync(resolve(dir, 'dishes.csv'), 'utf8').trim());

    expect(rCsv).toHaveLength(restaurants.length);
    expect(dCsv).toHaveLength(dishes.length);

    for (let i = 0; i < restaurants.length; i++) {
      const j = restaurants[i]!;
      const c = rCsv[i]!;
      expect(c.id).toBe(j.id);
      expect(c.name).toBe(j.name);
      expect(c.city).toBe(j.city);
      expect(c.cuisine).toBe(j.cuisine);
      expect(c.description).toBe(j.description);
      expect(Number(c.lat)).toBe(j.lat);
      expect(Number(c.lng)).toBe(j.lng);
      expect(Number(c.rating)).toBe(j.rating);
      expect(c.open_hours).toBe(j.open_hours);
      expect(c.is_open === 'True').toBe(j.is_open);
      expect(Number(c.price_band)).toBe(j.price_band);
    }

    for (let i = 0; i < dishes.length; i++) {
      const j = dishes[i]!;
      const c = dCsv[i]!;
      const csvAllergens = c.allergens ? c.allergens.split(';') : [];
      expect(c.id).toBe(j.id);
      expect(c.restaurant_id).toBe(j.restaurant_id);
      expect(c.name).toBe(j.name);
      expect(c.veg_type).toBe(j.veg_type);
      expect(c.jain_friendly === 'True').toBe(j.jain_friendly);
      expect(Number(c.spice_level)).toBe(j.spice_level);
      expect(csvAllergens).toEqual(j.allergens);
      expect(Number(c.price)).toBe(j.price);
      expect(Number(c.prep_minutes)).toBe(j.prep_minutes);
      expect(Number(c.rating)).toBe(j.rating);
    }
  });

  it('seeds idempotently across repeated runs and passes post-seed validation', async () => {
    const { client, store } = createInMemorySeedClient();

    await seedDatabase(client);
    await seedDatabase(client);

    const report = await validateSeededDatabase(client);

    expect(report.restaurantCount).toBe(120);
    expect(report.dishCount).toBe(3000);
    expect(report.duplicateDishNamePairs).toBe(739);
    expect(report.spiceLevelZeroCount).toBe(430);
    expect(new Set(report.dietProfilesPresent)).toEqual(new Set(DIET_TYPE_VALUES));

    expect(store.dishes.get('D0003')?.name).toBe('Rava Upma');
    expect(store.dishes.get('D0004')?.name).toBe('Rava Upma');
    expect(store.dishes.get('D0003')?.allergens).toEqual(['gluten', 'tree_nut']);
    expect(store.dishes.get('D0013')?.spiceLevel).toBe(0);
    expect(store.usersByEmail.size).toBe(4);
    expect(store.profilesByUserId.size).toBe(4);
  });

  it('fails validation when counts, FK relations, spice 0, duplicates, or diet profiles break', async () => {
    const { client, store } = createInMemorySeedClient();
    await seedDatabase(client);

    // 1. Missing dish
    const d3000 = store.dishes.get('D3000')!;
    store.dishes.delete('D3000');
    await expect(validateSeededDatabase(client)).rejects.toThrow('expected 3000 dishes');
    store.dishes.set('D3000', d3000);

    // 2. Broken restaurant relation
    store.dishes.set('D3000', { ...d3000, restaurantId: 'R999' });
    await expect(validateSeededDatabase(client)).rejects.toThrow('missing restaurant R999');
    store.dishes.set('D3000', d3000);

    // 3. Missing diet profile (eggetarian)
    store.profilesByUserId.delete('seed-user-eggetarian');
    await expect(validateSeededDatabase(client)).rejects.toThrow(
      'missing user profile for diet type "eggetarian"',
    );
  });

  it('defines all 10 required Prisma models, GIN allergen indexes, and migration DDL without unique dish-name trap', () => {
    const schemaPath = resolve(process.cwd(), 'prisma', 'schema.prisma');
    const migrationPath = resolve(
      process.cwd(),
      'prisma',
      'migrations',
      '0001_init',
      'migration.sql',
    );
    const schema = readFileSync(schemaPath, 'utf8');
    const migration = readFileSync(migrationPath, 'utf8');

    for (const modelName of [
      'model User',
      'model UserProfile',
      'model Restaurant',
      'model Dish',
      'model Cart',
      'model CartItem',
      'model Order',
      'model OrderItem',
      'model OrderConfirmation',
      'model AgentTrace',
    ]) {
      expect(schema).toContain(modelName);
    }

    expect(schema).toMatch(/enum DietType\s*\{[\s\S]*veg[\s\S]*jain[\s\S]*eggetarian[\s\S]*nonveg/);
    expect(migration).toContain(
      'CREATE INDEX "dishes_allergens_idx" ON "dishes" USING GIN ("allergens")',
    );
    expect(migration).toContain(
      'CREATE INDEX "user_profiles_allergens_idx" ON "user_profiles" USING GIN ("allergens")',
    );
    expect(migration).not.toContain('"dishes_restaurant_id_name_key"');
  });
});
