import { randomUUID } from 'node:crypto';
import type {
  AgentTrace,
  Cart,
  CartItem,
  Conversation,
  ConversationMessage,
  Dish,
  OrderConfirmation,
  OrderItem,
  Prisma,
  Restaurant,
  User,
  UserProfile,
} from '@prisma/client';
import type {
  CartWithRelations,
  CommerceRepository,
  CommerceTx,
  OrderWithRelations,
  RestaurantWithDishes,
  SearchRestaurantsFilter,
  UserWithProfile,
} from '@twiggy-genie/backend/db/commerce-repository';
import { loadAndValidateDatasets } from '@twiggy-genie/backend/db/seed-lib';
import { registerUser } from '@twiggy-genie/backend/services/auth-service';
import { addCartItem } from '@twiggy-genie/backend/services/cart-service';
import {
  cancelOrder,
  confirmOrderPreview,
  placeOrder,
  previewOrder,
} from '@twiggy-genie/backend/services/order-service';
import { beforeEach, describe, expect, it } from 'vitest';
import { processMaintenanceJob, processOrderLifecycleJob } from '../src/processors.js';

interface MemoryState {
  users: Map<string, User>;
  profiles: Map<string, UserProfile>;
  restaurants: Map<string, Restaurant>;
  dishes: Map<string, Dish>;
  carts: Map<string, Cart>;
  cartItems: Map<string, CartItem>;
  confirmations: Map<string, OrderConfirmation>;
  orders: Map<string, OrderWithRelations>;
  agentTraces: AgentTrace[];
  conversations: Map<string, Conversation>;
  conversationMessages: Map<string, ConversationMessage[]>;
}

function createWorkerTestRepo(): { repo: CommerceRepository; state: MemoryState } {
  const dataset = loadAndValidateDatasets();
  const restaurants = new Map<string, Restaurant>();
  const dishes = new Map<string, Dish>();

  for (const r of dataset.restaurants) {
    restaurants.set(r.id, {
      id: r.id,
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
    });
  }

  for (const d of dataset.dishes) {
    dishes.set(d.id, {
      id: d.id,
      restaurantId: d.restaurant_id,
      name: d.name,
      vegType: d.veg_type,
      jainFriendly: d.jain_friendly,
      spiceLevel: d.spice_level,
      allergens: [...d.allergens],
      price: d.price,
      prepMinutes: d.prep_minutes,
      rating: d.rating,
    });
  }

  const state: MemoryState = {
    users: new Map(),
    profiles: new Map(),
    restaurants,
    dishes,
    carts: new Map(),
    cartItems: new Map(),
    confirmations: new Map(),
    orders: new Map(),
    agentTraces: [],
    conversations: new Map(),
    conversationMessages: new Map(),
  };

  const makeTx = (): CommerceTx => ({
    async findUserByEmail(email) {
      for (const user of state.users.values()) {
        if (user.email === email) {
          return { ...user, profile: state.profiles.get(user.id) ?? null };
        }
      }
      return null;
    },
    async findUserById(userId) {
      const user = state.users.get(userId);
      if (!user) return null;
      return { ...user, profile: state.profiles.get(userId) ?? null };
    },
    async createUserWithProfile(input) {
      const now = new Date();
      const userId = randomUUID();
      const user: User = {
        id: userId,
        email: input.email,
        passwordHash: input.passwordHash,
        name: input.name,
        role: input.role,
        createdAt: now,
        updatedAt: now,
      };
      const profile: UserProfile = {
        id: randomUUID(),
        userId,
        diet: input.diet,
        allergens: [...input.allergens],
        city: input.city,
        defaultAddress: input.defaultAddress,
        lat: input.lat,
        lng: input.lng,
        budget: input.budget,
        createdAt: now,
        updatedAt: now,
      };
      state.users.set(userId, user);
      state.profiles.set(userId, profile);
      return { ...user, profile } satisfies UserWithProfile;
    },
    async updateUserProfile(userId, input) {
      const existing = state.profiles.get(userId)!;
      const updated = { ...existing, ...input, updatedAt: new Date() };
      state.profiles.set(userId, updated);
      return updated;
    },
    async searchRestaurants(_filter: SearchRestaurantsFilter) {
      return { restaurants: [] as RestaurantWithDishes[], total: 0 };
    },
    async findRestaurantWithDishes(restaurantId) {
      const r = state.restaurants.get(restaurantId);
      if (!r) return null;
      return { ...r, dishes: [...state.dishes.values()].filter((d) => d.restaurantId === r.id) };
    },
    async findDishWithRestaurant(dishId) {
      const d = state.dishes.get(dishId);
      if (!d) return null;
      return { ...d, restaurant: state.restaurants.get(d.restaurantId)! };
    },
    async findActiveCartByUserId(userId) {
      const cart = [...state.carts.values()].find(
        (c) => c.userId === userId && c.status === 'ACTIVE',
      );
      if (!cart) return null;
      const items = [...state.cartItems.values()]
        .filter((i) => i.cartId === cart.id)
        .map((i) => ({ ...i, dish: state.dishes.get(i.dishId)! }));
      return {
        ...cart,
        restaurant: cart.restaurantId ? (state.restaurants.get(cart.restaurantId) ?? null) : null,
        items,
      } satisfies CartWithRelations;
    },
    async createActiveCart(userId, restaurantId = null) {
      const now = new Date();
      const cart: Cart = {
        id: randomUUID(),
        userId,
        restaurantId,
        status: 'ACTIVE',
        createdAt: now,
        updatedAt: now,
      };
      state.carts.set(cart.id, cart);
      return { ...cart, restaurant: null, items: [] };
    },
    async updateCart(cartId, data) {
      const updated = { ...state.carts.get(cartId)!, ...data, updatedAt: new Date() };
      state.carts.set(cartId, updated);
      return updated;
    },
    async upsertCartItem(cartId, dishId, quantity) {
      const existing = [...state.cartItems.values()].find(
        (i) => i.cartId === cartId && i.dishId === dishId,
      );
      if (existing) {
        const updated = { ...existing, quantity, updatedAt: new Date() };
        state.cartItems.set(existing.id, updated);
        return updated;
      }
      const created: CartItem = {
        id: randomUUID(),
        cartId,
        dishId,
        quantity,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      state.cartItems.set(created.id, created);
      return created;
    },
    async updateCartItemQuantity(cartItemId, quantity) {
      const updated = { ...state.cartItems.get(cartItemId)!, quantity, updatedAt: new Date() };
      state.cartItems.set(cartItemId, updated);
      return updated;
    },
    async deleteCartItem(cartItemId) {
      state.cartItems.delete(cartItemId);
    },
    async clearCartItems(cartId) {
      for (const [id, item] of state.cartItems.entries()) {
        if (item.cartId === cartId) state.cartItems.delete(id);
      }
    },
    async expireOpenCartConfirmations(cartId) {
      for (const [id, conf] of state.confirmations.entries()) {
        if (conf.cartId === cartId && conf.status !== 'CONSUMED') {
          state.confirmations.set(id, { ...conf, status: 'EXPIRED' });
        }
      }
    },
    async createOrderConfirmation(input) {
      const now = new Date();
      const conf: OrderConfirmation = {
        id: randomUUID(),
        userId: input.userId,
        cartId: input.cartId,
        orderId: null,
        tokenHash: input.tokenHash,
        quotedTotal: input.quotedTotal,
        deliveryAddress: input.deliveryAddress,
        requiresHighValueConfirm: input.requiresHighValueConfirm,
        status: 'PENDING',
        confirmedAt: null,
        highValueConfirmedAt: null,
        expiresAt: input.expiresAt,
        createdAt: now,
        updatedAt: now,
      };
      state.confirmations.set(conf.id, conf);
      return conf;
    },
    async findOrderConfirmationById(confirmationId) {
      return state.confirmations.get(confirmationId) ?? null;
    },
    async updateOrderConfirmation(confirmationId, input) {
      const updated = { ...state.confirmations.get(confirmationId)!, ...input };
      state.confirmations.set(confirmationId, updated);
      return updated;
    },
    async createOrder(input) {
      const orderId = randomUUID();
      const items: OrderItem[] = input.items.map((i) => ({
        id: randomUUID(),
        orderId,
        dishId: i.dishId,
        dishName: i.dishName,
        unitPrice: i.unitPrice,
        quantity: i.quantity,
      }));
      const order: OrderWithRelations = {
        id: orderId,
        userId: input.userId,
        restaurantId: input.restaurantId,
        cartId: input.cartId,
        status: 'PLACED',
        deliveryAddress: input.deliveryAddress,
        deliveryLat: input.deliveryLat,
        deliveryLng: input.deliveryLng,
        totalAmount: input.totalAmount,
        etaMinutes: input.etaMinutes,
        highValueConfirmed: input.highValueConfirmed,
        placedAt: new Date(),
        updatedAt: new Date(),
        restaurant: state.restaurants.get(input.restaurantId)!,
        items,
      };
      state.orders.set(orderId, order);
      return order;
    },
    async listOrdersByUserId(userId) {
      return [...state.orders.values()].filter((o) => o.userId === userId);
    },
    async findOrderById(orderId) {
      return state.orders.get(orderId) ?? null;
    },
    async updateOrderStatus(orderId, status) {
      const updated = { ...state.orders.get(orderId)!, status, updatedAt: new Date() };
      state.orders.set(orderId, updated);
      return updated;
    },
    async createAgentTrace(input) {
      const trace: AgentTrace = {
        id: randomUUID(),
        userId: input.userId,
        sessionId: input.sessionId,
        turnIndex: input.turnIndex ?? 0,
        toolName: input.toolName ?? null,
        toolInput: (input.toolInput ?? null) as Prisma.JsonValue,
        toolOutput: (input.toolOutput ?? null) as Prisma.JsonValue,
        policyDecision: input.policyDecision ?? null,
        latencyMs: input.latencyMs ?? null,
        errorMessage: input.errorMessage ?? null,
        createdAt: new Date(),
      };
      state.agentTraces.push(trace);
      return trace;
    },
    async listAgentTracesByUserId(userId) {
      return state.agentTraces.filter((t) => t.userId === userId);
    },
    async createConversation(userId, title = null) {
      const conv: Conversation = {
        id: randomUUID(),
        userId,
        title,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      state.conversations.set(conv.id, conv);
      return { ...conv, messages: [] };
    },
    async findConversationById(id) {
      const conv = state.conversations.get(id);
      return conv ? { ...conv, messages: state.conversationMessages.get(id) ?? [] } : null;
    },
    async listConversationsByUserId(userId) {
      return [...state.conversations.values()].filter((c) => c.userId === userId);
    },
    async deleteConversation(id) {
      state.conversations.delete(id);
    },
    async appendConversationMessages() {
      return [];
    },
    async expireStaleConfirmations(now) {
      let count = 0;
      for (const [id, conf] of state.confirmations.entries()) {
        if (
          (conf.status === 'PENDING' ||
            conf.status === 'CONFIRMED' ||
            conf.status === 'HIGH_VALUE_CONFIRMED') &&
          conf.expiresAt.getTime() <= now.getTime()
        ) {
          state.confirmations.set(id, { ...conf, status: 'EXPIRED' });
          count++;
        }
      }
      return count;
    },
    async abandonStaleCarts(olderThan) {
      let count = 0;
      for (const [id, cart] of state.carts.entries()) {
        if (cart.status === 'ACTIVE' && cart.updatedAt.getTime() < olderThan.getTime()) {
          state.carts.set(id, { ...cart, status: 'ABANDONED' });
          count++;
        }
      }
      return count;
    },
  });

  const base = makeTx();
  return {
    state,
    repo: {
      ...base,
      async withTransaction(fn) {
        return fn(base);
      },
    },
  };
}

describe('Phase 5 BullMQ Worker Processors', () => {
  let repo: CommerceRepository;
  let state: MemoryState;
  let userId: string;

  beforeEach(async () => {
    delete process.env.CONFIRMATION_TTL_MS;
    const setup = createWorkerTestRepo();
    repo = setup.repo;
    state = setup.state;

    const reg = await registerUser(repo, {
      email: 'worker.test@twiggy.local',
      password: 'Password123!',
      name: 'Worker Test',
      city: 'Bengaluru',
      diet: 'veg',
      allergens: [],
      defaultAddress: '12 MG Road, Bengaluru',
    });
    userId = reg.user.id;
  });

  it('advances placed order lifecycle stages sequentially and skips cancelled/already-progressed orders', async () => {
    await addCartItem(repo, userId, { dishId: 'D0001', quantity: 1, replaceCart: false });
    const preview = await previewOrder(repo, userId, {});
    await confirmOrderPreview(repo, userId, preview.confirmationId, { highValueConfirm: false });
    const order = await placeOrder(repo, userId, { confirmationId: preview.confirmationId });

    const r1 = await processOrderLifecycleJob(repo, { orderId: order.id, nextStatus: 'CONFIRMED' });
    expect(r1).toEqual({ action: 'advanced', orderId: order.id, status: 'CONFIRMED' });

    const rDup = await processOrderLifecycleJob(repo, {
      orderId: order.id,
      nextStatus: 'CONFIRMED',
    });
    expect(rDup).toEqual({
      action: 'skipped_already_progressed',
      orderId: order.id,
      status: 'CONFIRMED',
    });

    const r2 = await processOrderLifecycleJob(repo, { orderId: order.id, nextStatus: 'PREPARING' });
    expect(r2.status).toBe('PREPARING');

    const r3 = await processOrderLifecycleJob(repo, {
      orderId: order.id,
      nextStatus: 'OUT_FOR_DELIVERY',
    });
    expect(r3.status).toBe('OUT_FOR_DELIVERY');

    const r4 = await processOrderLifecycleJob(repo, { orderId: order.id, nextStatus: 'DELIVERED' });
    expect(r4.status).toBe('DELIVERED');

    // Cancelled order is skipped cleanly
    await addCartItem(repo, userId, { dishId: 'D0001', quantity: 1, replaceCart: false });
    const p2 = await previewOrder(repo, userId, {});
    await confirmOrderPreview(repo, userId, p2.confirmationId, { highValueConfirm: false });
    const o2 = await placeOrder(repo, userId, { confirmationId: p2.confirmationId });
    await cancelOrder(repo, userId, o2.id);

    const skippedCancel = await processOrderLifecycleJob(repo, {
      orderId: o2.id,
      nextStatus: 'CONFIRMED',
    });
    expect(skippedCancel).toEqual({
      action: 'skipped_terminal',
      orderId: o2.id,
      status: 'CANCELLED',
    });
  });

  it('expires overdue confirmations and abandons stale carts against PostgreSQL repository', async () => {
    await addCartItem(repo, userId, { dishId: 'D0001', quantity: 1, replaceCart: false });
    process.env.CONFIRMATION_TTL_MS = '-5000';
    const expiredPreview = await previewOrder(repo, userId, {});
    delete process.env.CONFIRMATION_TTL_MS;

    const singleExpire = await processMaintenanceJob(repo, 'expire-confirmation', {
      confirmationId: expiredPreview.confirmationId,
    });
    expect(singleExpire).toEqual({ expiredConfirmations: 1, abandonedCarts: 0 });
    expect(state.confirmations.get(expiredPreview.confirmationId)?.status).toBe('EXPIRED');

    // Make cart stale and run sweep
    const cart = [...state.carts.values()][0]!;
    cart.updatedAt = new Date(Date.now() - 48 * 60 * 60 * 1000);
    const sweep = await processMaintenanceJob(repo, 'maintenance-sweep', { staleCartHours: 24 });
    expect(sweep.abandonedCarts).toBe(1);
    expect(state.carts.get(cart.id)?.status).toBe('ABANDONED');
  });
});
