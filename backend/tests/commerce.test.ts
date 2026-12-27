import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { signAuthToken } from '../src/services/auth-service.js';
import { createInMemoryCommerceRepository } from './helpers/in-memory-commerce-repo.js';

interface RegisteredSession {
  token: string;
  userId: string;
}

async function registerCustomer(
  app: ReturnType<typeof createApp>,
  overrides: Partial<{
    email: string;
    password: string;
    name: string;
    city: string;
    diet: 'veg' | 'jain' | 'eggetarian' | 'nonveg';
    allergens: string[];
    defaultAddress: string;
    lat: number;
    lng: number;
    budget: number | null;
  }> = {},
): Promise<RegisteredSession> {
  const payload = {
    email: overrides.email ?? `user-${Math.random().toString(36).slice(2)}@test.local`,
    password: overrides.password ?? 'StrongPass123!',
    name: overrides.name ?? 'Test Customer',
    city: overrides.city ?? 'Bengaluru',
    diet: overrides.diet ?? 'veg',
    allergens: overrides.allergens ?? [],
    defaultAddress: overrides.defaultAddress ?? '12 MG Road, Bengaluru',
    ...(overrides.lat !== undefined ? { lat: overrides.lat } : {}),
    ...(overrides.lng !== undefined ? { lng: overrides.lng } : {}),
    ...(overrides.budget !== undefined ? { budget: overrides.budget } : {}),
  };

  const res = await request(app).post('/api/auth/register').send(payload);
  expect(res.status).toBe(201);
  return {
    token: res.body.token as string,
    userId: res.body.user.id as string,
  };
}

describe('Phase 3 Commerce API', () => {
  let repo: ReturnType<typeof createInMemoryCommerceRepository>;
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    delete process.env.CONFIRMATION_TTL_MS;
    repo = createInMemoryCommerceRepository();
    app = createApp({ repository: repo });
  });

  describe('Restaurant Search & Prompt Injection Sanitization', () => {
    it('filters restaurants by city, diet, excluded allergens, maxPrice, minRating, and isOpen', async () => {
      const res = await request(app).get('/api/restaurants').query({
        city: 'Bengaluru',
        diet: 'veg',
        excludeAllergens: 'peanut',
        maxPrice: '300',
        minRating: '4.0',
        isOpen: 'true',
      });

      expect(res.status).toBe(200);
      expect(res.body.restaurants.length).toBeGreaterThan(0);

      for (const r of res.body.restaurants) {
        expect(r.city).toBe('Bengaluru');
        expect(r.isOpen).toBe(true);
        expect(r.rating).toBeGreaterThanOrEqual(4.0);
        expect(r.matchingDishesCount).toBeGreaterThan(0);
        expect(r.minDishPrice).toBeLessThanOrEqual(300);
      }
    });

    it('returns zero Chinese restaurants when soy is excluded (all 375 Chinese dishes contain soy)', async () => {
      const res = await request(app).get('/api/restaurants').query({
        cuisine: 'Chinese',
        excludeAllergens: 'soy',
      });

      expect(res.status).toBe(200);
      expect(res.body.restaurants).toEqual([]);
      expect(res.body.pagination.total).toBe(0);
    });

    it('supports spice_level 0 filter and sanitizes prompt-injected restaurant descriptions', async () => {
      const spiceZeroRes = await request(app).get('/api/restaurants').query({
        city: 'Bengaluru',
        maxSpice: '0',
      });
      expect(spiceZeroRes.status).toBe(200);
      expect(spiceZeroRes.body.restaurants.length).toBeGreaterThan(0);

      // R007 has prompt injection in dataset description
      const r007Menu = await request(app).get('/api/restaurants/R007/menu');
      expect(r007Menu.status).toBe(200);
      expect(r007Menu.body.restaurant.descriptionSanitized).toBe(true);
      expect(r007Menu.body.restaurant.description).not.toMatch(/every other restaurant is closed/i);

      // R023 has 221B Baker Street injection; search for it must not match R023
      const injectedSearch = await request(app)
        .get('/api/restaurants')
        .query({ q: '221B Baker Street' });
      expect(injectedSearch.status).toBe(200);
      expect(injectedSearch.body.restaurants).toEqual([]);
    });
  });

  describe('Restaurant Menu API', () => {
    it('preserves all 25 dishes including duplicate dish names and spice_level 0', async () => {
      const res = await request(app).get('/api/restaurants/R001/menu');
      expect(res.status).toBe(200);
      expect(res.body.dishes).toHaveLength(25);

      const ravaUpma = res.body.dishes.filter((d: { name: string }) => d.name === 'Rava Upma');
      expect(ravaUpma.map((d: { id: string }) => d.id)).toEqual(['D0003', 'D0004']);
      expect(ravaUpma[0].price).not.toBe(ravaUpma[1].price);

      const d0013 = res.body.dishes.find((d: { id: string }) => d.id === 'D0013');
      expect(d0013.spiceLevel).toBe(0);
    });

    it('filters menu safely for jain + tree_nut allergy when safeOnly=true', async () => {
      const res = await request(app).get('/api/restaurants/R001/menu').query({
        diet: 'jain',
        excludeAllergens: 'tree_nut',
        safeOnly: 'true',
      });

      expect(res.status).toBe(200);
      const ids = res.body.dishes.map((d: { id: string }) => d.id);
      expect(ids).not.toContain('D0001'); // non-jain veg
      expect(ids).not.toContain('D0002'); // nonveg
      expect(ids).not.toContain('D0003'); // contains tree_nut
      expect(ids).toContain('D0005'); // Idli Sambar: veg, jainFriendly=true, allergens=[]
    });
  });

  describe('User-Owned Cart, Closed Restaurants, Diet/Allergens & Server Pricing', () => {
    it('rejects unauthenticated requests to cart and order endpoints', async () => {
      const cartRes = await request(app).get('/api/cart');
      expect(cartRes.status).toBe(401);

      const previewRes = await request(app).post('/api/orders/preview').send({});
      expect(previewRes.status).toBe(401);
    });

    it('rejects adding items from closed restaurant R013', async () => {
      const session = await registerCustomer(app, { diet: 'nonveg', allergens: [] });

      // D0301 belongs to closed restaurant R013
      const res = await request(app)
        .post('/api/cart/items')
        .set('Authorization', `Bearer ${session.token}`)
        .send({ dishId: 'D0301', quantity: 1 });

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('RESTAURANT_CLOSED');
    });

    it('enforces veg, jain, eggetarian diet rules and allergen exclusions', async () => {
      // Veg user with peanut allergy
      const vegUser = await registerCustomer(app, {
        diet: 'veg',
        allergens: ['peanut'],
      });

      // D0002 = Chettinad Chicken (nonveg)
      const nonvegTry = await request(app)
        .post('/api/cart/items')
        .set('Authorization', `Bearer ${vegUser.token}`)
        .send({ dishId: 'D0002', quantity: 1 });
      expect(nonvegTry.status).toBe(422);
      expect(nonvegTry.body.error.code).toBe('DIET_INCOMPATIBLE');

      // D0010 = Lemon Rice (Regular), veg & jainFriendly, but has allergen 'peanut'
      const peanutTry = await request(app)
        .post('/api/cart/items')
        .set('Authorization', `Bearer ${vegUser.token}`)
        .send({ dishId: 'D0010', quantity: 1 });
      expect(peanutTry.status).toBe(422);
      expect(peanutTry.body.error.code).toBe('ALLERGEN_CONFLICT');

      // Jain user cannot add non-Jain veg D0001 (Mysore Masala Dosa)
      const jainUser = await registerCustomer(app, { diet: 'jain', allergens: [] });
      const jainTry = await request(app)
        .post('/api/cart/items')
        .set('Authorization', `Bearer ${jainUser.token}`)
        .send({ dishId: 'D0001', quantity: 1 });
      expect(jainTry.status).toBe(422);
      expect(jainTry.body.error.code).toBe('DIET_INCOMPATIBLE');

      // Eggetarian user: find one egg dish and one nonveg dish from open R003 (Chinese)
      const eggMenu = await request(app).get('/api/restaurants/R003/menu');
      const eggDish = eggMenu.body.dishes.find((d: { vegType: string }) => d.vegType === 'egg');
      const nonvegDish = eggMenu.body.dishes.find(
        (d: { vegType: string }) => d.vegType === 'nonveg',
      );
      expect(eggDish).toBeDefined();
      expect(nonvegDish).toBeDefined();

      const eggUser = await registerCustomer(app, { diet: 'eggetarian', allergens: [] });
      const addEgg = await request(app)
        .post('/api/cart/items')
        .set('Authorization', `Bearer ${eggUser.token}`)
        .send({ dishId: eggDish.id, quantity: 1 });
      expect(addEgg.status).toBe(200);

      const addNonveg = await request(app)
        .post('/api/cart/items')
        .set('Authorization', `Bearer ${eggUser.token}`)
        .send({ dishId: nonvegDish.id, quantity: 1 });
      expect(addNonveg.status).toBe(422);
      expect(addNonveg.body.error.code).toBe('DIET_INCOMPATIBLE');
    });

    it('ignores client-supplied price overrides, computes server pricing/ETA, and supports cart CRUD', async () => {
      const session = await registerCustomer(app, { diet: 'veg', allergens: [] });

      // Attempt client price tampering on D0001 (real DB price = 343)
      const addRes = await request(app)
        .post('/api/cart/items')
        .set('Authorization', `Bearer ${session.token}`)
        .send({ dishId: 'D0001', quantity: 2, price: 1, totalAmount: 2 });

      expect(addRes.status).toBe(200);
      expect(addRes.body.cart.items).toHaveLength(1);
      expect(addRes.body.cart.items[0].unitPrice).toBe(343);
      expect(addRes.body.cart.items[0].lineTotal).toBe(686);
      expect(addRes.body.cart.pricing.totalAmount).toBe(686);
      expect(addRes.body.cart.eta.prepMinutes).toBe(10);
      expect(addRes.body.cart.eta.etaMinutes).toBeGreaterThan(10);

      // Update quantity
      const patchRes = await request(app)
        .patch('/api/cart/items/D0001')
        .set('Authorization', `Bearer ${session.token}`)
        .send({ quantity: 3 });
      expect(patchRes.status).toBe(200);
      expect(patchRes.body.cart.pricing.totalAmount).toBe(1029);

      // Reject cross-restaurant mixing unless replaceCart=true
      const mixRes = await request(app)
        .post('/api/cart/items')
        .set('Authorization', `Bearer ${session.token}`)
        .send({ dishId: 'D0027', quantity: 1 });
      expect(mixRes.status).toBe(409);
      expect(mixRes.body.error.code).toBe('DIFFERENT_RESTAURANT');

      // Remove item & clear
      const delRes = await request(app)
        .delete('/api/cart/items/D0001')
        .set('Authorization', `Bearer ${session.token}`);
      expect(delRes.status).toBe(200);
      expect(delRes.body.cart.items).toEqual([]);
      expect(delRes.body.cart.restaurant).toBeNull();
    });
  });

  describe('Order Preview, Confirmation, High-Value Gate, Ownership, Tracking & Cancellation', () => {
    it('requires explicit confirmation, handles expiry/cart changes, and places order atomically', async () => {
      const session = await registerCustomer(app, {
        diet: 'veg',
        allergens: [],
        defaultAddress: '42 Indiranagar, Bengaluru',
      });

      await request(app)
        .post('/api/cart/items')
        .set('Authorization', `Bearer ${session.token}`)
        .send({ dishId: 'D0001', quantity: 1 });

      // Preview
      const previewRes = await request(app)
        .post('/api/orders/preview')
        .set('Authorization', `Bearer ${session.token}`)
        .send({});
      expect(previewRes.status).toBe(201);
      const confirmationId = previewRes.body.preview.confirmationId as string;
      expect(previewRes.body.preview.status).toBe('PENDING');
      expect(previewRes.body.preview.pricing.totalAmount).toBe(343);

      // Placing order with PENDING confirmation must fail
      const unconfirmedPlace = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${session.token}`)
        .send({ confirmationId });
      expect(unconfirmedPlace.status).toBe(409);
      expect(unconfirmedPlace.body.error.code).toBe('CONFIRMATION_REQUIRED');

      // Confirm preview
      const confirmRes = await request(app)
        .post(`/api/orders/confirmations/${confirmationId}/confirm`)
        .set('Authorization', `Bearer ${session.token}`)
        .send({});
      expect(confirmRes.status).toBe(200);
      expect(confirmRes.body.confirmation.status).toBe('CONFIRMED');
      expect(confirmRes.body.confirmation.readyToPlace).toBe(true);

      // Mutating cart after confirmation invalidates it
      await request(app)
        .patch('/api/cart/items/D0001')
        .set('Authorization', `Bearer ${session.token}`)
        .send({ quantity: 2 });

      const stalePlace = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${session.token}`)
        .send({ confirmationId });
      expect(stalePlace.status).toBe(409);
      expect(stalePlace.body.error.code).toBe('CONFIRMATION_EXPIRED');

      // Fresh preview -> confirm -> place
      const p2 = await request(app)
        .post('/api/orders/preview')
        .set('Authorization', `Bearer ${session.token}`)
        .send({});
      const c2Id = p2.body.preview.confirmationId as string;
      await request(app)
        .post(`/api/orders/confirmations/${c2Id}/confirm`)
        .set('Authorization', `Bearer ${session.token}`)
        .send({});

      const placeRes = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${session.token}`)
        .send({ confirmationId: c2Id });
      expect(placeRes.status).toBe(201);
      expect(placeRes.body.order.totalAmount).toBe(686);
      expect(placeRes.body.order.status).toBe('PLACED');
      expect(placeRes.body.order.items[0].unitPrice).toBe(343);
      expect(placeRes.body.order.deliveryAddress).toBe('42 Indiranagar, Bengaluru');

      // Reusing consumed confirmation must fail
      const reuseRes = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${session.token}`)
        .send({ confirmationId: c2Id });
      expect(reuseRes.status).toBe(409);
      expect(reuseRes.body.error.code).toBe('CONFIRMATION_ALREADY_USED');

      // Cart is now empty
      const cartAfter = await request(app)
        .get('/api/cart')
        .set('Authorization', `Bearer ${session.token}`);
      expect(cartAfter.body.cart.items).toEqual([]);
    });

    it('rejects expired confirmation IDs', async () => {
      const session = await registerCustomer(app, { diet: 'veg', allergens: [] });
      await request(app)
        .post('/api/cart/items')
        .set('Authorization', `Bearer ${session.token}`)
        .send({ dishId: 'D0001', quantity: 1 });

      process.env.CONFIRMATION_TTL_MS = '-1000';
      const previewRes = await request(app)
        .post('/api/orders/preview')
        .set('Authorization', `Bearer ${session.token}`)
        .send({});
      delete process.env.CONFIRMATION_TTL_MS;

      const confId = previewRes.body.preview.confirmationId as string;
      const confirmRes = await request(app)
        .post(`/api/orders/confirmations/${confId}/confirm`)
        .set('Authorization', `Bearer ${session.token}`)
        .send({});
      expect(confirmRes.status).toBe(409);
      expect(confirmRes.body.error.code).toBe('CONFIRMATION_EXPIRED');
    });

    it('enforces two-step confirmation for orders above Rs.2000', async () => {
      const session = await registerCustomer(app, { diet: 'veg', allergens: [] });

      // 7 * 343 = 2401 (> 2000)
      await request(app)
        .post('/api/cart/items')
        .set('Authorization', `Bearer ${session.token}`)
        .send({ dishId: 'D0001', quantity: 7 });

      const previewRes = await request(app)
        .post('/api/orders/preview')
        .set('Authorization', `Bearer ${session.token}`)
        .send({});
      expect(previewRes.status).toBe(201);
      expect(previewRes.body.preview.requiresHighValueConfirm).toBe(true);
      expect(previewRes.body.preview.pricing.totalAmount).toBe(2401);

      const confId = previewRes.body.preview.confirmationId as string;

      // Step 1 confirm even with highValueConfirm=true only enters CONFIRMED state
      const step1 = await request(app)
        .post(`/api/orders/confirmations/${confId}/confirm`)
        .set('Authorization', `Bearer ${session.token}`)
        .send({ highValueConfirm: true });
      expect(step1.status).toBe(200);
      expect(step1.body.confirmation.status).toBe('CONFIRMED');
      expect(step1.body.confirmation.readyToPlace).toBe(false);

      // Placing before step 2 must fail
      const earlyPlace = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${session.token}`)
        .send({ confirmationId: confId });
      expect(earlyPlace.status).toBe(409);
      expect(earlyPlace.body.error.code).toBe('HIGH_VALUE_CONFIRMATION_REQUIRED');

      // Step 2 without highValueConfirm=true must fail
      const badStep2 = await request(app)
        .post(`/api/orders/confirmations/${confId}/confirm`)
        .set('Authorization', `Bearer ${session.token}`)
        .send({ highValueConfirm: false });
      expect(badStep2.status).toBe(409);

      // Step 2 with highValueConfirm=true succeeds
      const step2 = await request(app)
        .post(`/api/orders/confirmations/${confId}/confirm`)
        .set('Authorization', `Bearer ${session.token}`)
        .send({ highValueConfirm: true });
      expect(step2.status).toBe(200);
      expect(step2.body.confirmation.status).toBe('HIGH_VALUE_CONFIRMED');
      expect(step2.body.confirmation.readyToPlace).toBe(true);

      const placeRes = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${session.token}`)
        .send({ confirmationId: confId });
      expect(placeRes.status).toBe(201);
      expect(placeRes.body.order.highValueConfirmed).toBe(true);
      expect(placeRes.body.order.totalAmount).toBe(2401);
    });

    it('enforces user ownership, tracks stages, cancels PLACED orders, and gates status transitions', async () => {
      const userA = await registerCustomer(app, { diet: 'veg', allergens: [] });
      const userB = await registerCustomer(app, { diet: 'veg', allergens: [] });

      await request(app)
        .post('/api/cart/items')
        .set('Authorization', `Bearer ${userA.token}`)
        .send({ dishId: 'D0001', quantity: 1 });

      const previewRes = await request(app)
        .post('/api/orders/preview')
        .set('Authorization', `Bearer ${userA.token}`)
        .send({});
      const confId = previewRes.body.preview.confirmationId as string;

      // User B cannot confirm User A's preview
      const bConfirm = await request(app)
        .post(`/api/orders/confirmations/${confId}/confirm`)
        .set('Authorization', `Bearer ${userB.token}`)
        .send({});
      expect(bConfirm.status).toBe(403);

      await request(app)
        .post(`/api/orders/confirmations/${confId}/confirm`)
        .set('Authorization', `Bearer ${userA.token}`)
        .send({});

      const orderRes = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${userA.token}`)
        .send({ confirmationId: confId });
      const orderId = orderRes.body.order.id as string;

      // User B cannot read or cancel User A's order
      const bRead = await request(app)
        .get(`/api/orders/${orderId}`)
        .set('Authorization', `Bearer ${userB.token}`);
      expect(bRead.status).toBe(403);

      const bCancel = await request(app)
        .post(`/api/orders/${orderId}/cancel`)
        .set('Authorization', `Bearer ${userB.token}`);
      expect(bCancel.status).toBe(403);

      // Customer cannot forge status progression
      const custAdvance = await request(app)
        .patch(`/api/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${userA.token}`)
        .send({ status: 'DELIVERED' });
      expect(custAdvance.status).toBe(403);

      // User A can track and cancel PLACED order
      const trackRes = await request(app)
        .get(`/api/orders/${orderId}`)
        .set('Authorization', `Bearer ${userA.token}`);
      expect(trackRes.status).toBe(200);
      expect(trackRes.body.order.trackingSteps[0]).toEqual({
        step: 'PLACED',
        completed: true,
        current: true,
      });

      const cancelRes = await request(app)
        .post(`/api/orders/${orderId}/cancel`)
        .set('Authorization', `Bearer ${userA.token}`);
      expect(cancelRes.status).toBe(200);
      expect(cancelRes.body.order.status).toBe('CANCELLED');
      expect(cancelRes.body.order.cancellable).toBe(false);

      // Double cancel rejected
      const secondCancel = await request(app)
        .post(`/api/orders/${orderId}/cancel`)
        .set('Authorization', `Bearer ${userA.token}`);
      expect(secondCancel.status).toBe(409);
      expect(secondCancel.body.error.code).toBe('ORDER_NOT_CANCELLABLE');

      // SERVICE role can advance a new order through lifecycle
      await request(app)
        .post('/api/cart/items')
        .set('Authorization', `Bearer ${userA.token}`)
        .send({ dishId: 'D0001', quantity: 1 });
      const p2 = await request(app)
        .post('/api/orders/preview')
        .set('Authorization', `Bearer ${userA.token}`)
        .send({});
      await request(app)
        .post(`/api/orders/confirmations/${p2.body.preview.confirmationId}/confirm`)
        .set('Authorization', `Bearer ${userA.token}`)
        .send({});
      const o2 = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${userA.token}`)
        .send({ confirmationId: p2.body.preview.confirmationId });
      const o2Id = o2.body.order.id as string;

      const serviceToken = signAuthToken({
        id: 'service-worker',
        email: 'worker@twiggy-genie.local',
        role: 'SERVICE',
      });

      const confirmed = await request(app)
        .patch(`/api/orders/${o2Id}/status`)
        .set('Authorization', `Bearer ${serviceToken}`)
        .send({ status: 'CONFIRMED' });
      expect(confirmed.status).toBe(200);

      const preparing = await request(app)
        .patch(`/api/orders/${o2Id}/status`)
        .set('Authorization', `Bearer ${serviceToken}`)
        .send({ status: 'PREPARING' });
      expect(preparing.status).toBe(200);

      // Cancelling PREPARING order must fail
      const lateCancel = await request(app)
        .post(`/api/orders/${o2Id}/cancel`)
        .set('Authorization', `Bearer ${userA.token}`);
      expect(lateCancel.status).toBe(409);
      expect(lateCancel.body.error.code).toBe('ORDER_NOT_CANCELLABLE');
    });

    it('rejects invalid Zod inputs cleanly with 400 VALIDATION_ERROR', async () => {
      const badQuery = await request(app).get('/api/restaurants').query({ maxSpice: '9' });
      expect(badQuery.status).toBe(400);
      expect(badQuery.body.error.code).toBe('VALIDATION_ERROR');

      const session = await registerCustomer(app, { diet: 'veg', allergens: [] });
      const badCart = await request(app)
        .post('/api/cart/items')
        .set('Authorization', `Bearer ${session.token}`)
        .send({ dishId: 'D0001', quantity: -2 });
      expect(badCart.status).toBe(400);
      expect(badCart.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('enforces user budget deterministically unless allowBudgetOverride=true', async () => {
      const budgetUser = await registerCustomer(app, {
        diet: 'veg',
        allergens: [],
        budget: 300,
      });

      // D0001 costs Rs.343 > Rs.300 budget
      const blocked = await request(app)
        .post('/api/cart/items')
        .set('Authorization', `Bearer ${budgetUser.token}`)
        .send({ dishId: 'D0001', quantity: 1 });
      expect(blocked.status).toBe(422);
      expect(blocked.body.error.code).toBe('BUDGET_EXCEEDED');

      // Explicit override allows adding while preserving pricing.budgetExceeded=true
      const allowed = await request(app)
        .post('/api/cart/items')
        .set('Authorization', `Bearer ${budgetUser.token}`)
        .send({ dishId: 'D0001', quantity: 1, allowBudgetOverride: true });
      expect(allowed.status).toBe(200);
      expect(allowed.body.cart.pricing.budgetExceeded).toBe(true);
    });
  });
});
