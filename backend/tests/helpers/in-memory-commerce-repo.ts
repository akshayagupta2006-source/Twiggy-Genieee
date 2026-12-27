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
  ConversationWithMessages,
  OrderWithRelations,
  RestaurantWithDishes,
  SearchRestaurantsFilter,
  UserWithProfile,
} from '../../src/db/commerce-repository.js';
import { loadAndValidateDatasets } from '../../src/db/seed-lib.js';
import { allowedVegTypesForDiet } from '../../src/domain/diet-safety.js';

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

function cloneState(src: MemoryState): MemoryState {
  return {
    users: new Map([...src.users.entries()].map(([k, v]) => [k, { ...v }])),
    profiles: new Map(
      [...src.profiles.entries()].map(([k, v]) => [k, { ...v, allergens: [...v.allergens] }]),
    ),
    restaurants: src.restaurants,
    dishes: src.dishes,
    carts: new Map([...src.carts.entries()].map(([k, v]) => [k, { ...v }])),
    cartItems: new Map([...src.cartItems.entries()].map(([k, v]) => [k, { ...v }])),
    confirmations: new Map([...src.confirmations.entries()].map(([k, v]) => [k, { ...v }])),
    orders: new Map(
      [...src.orders.entries()].map(([k, v]) => [
        k,
        {
          ...v,
          items: v.items.map((i) => ({ ...i })),
        },
      ]),
    ),
    agentTraces: src.agentTraces.map((t) => ({ ...t })),
    conversations: new Map([...src.conversations.entries()].map(([k, v]) => [k, { ...v }])),
    conversationMessages: new Map(
      [...src.conversationMessages.entries()].map(([k, v]) => [k, v.map((m) => ({ ...m }))]),
    ),
  };
}

function matchesDishFilter(dish: Dish, filter: SearchRestaurantsFilter): boolean {
  if (filter.diet) {
    const allowedVeg = allowedVegTypesForDiet(filter.diet);
    if (!allowedVeg.includes(dish.vegType)) return false;
    if (filter.diet === 'jain' && !dish.jainFriendly) return false;
  }
  if (filter.excludeAllergens && filter.excludeAllergens.length > 0) {
    if (filter.excludeAllergens.some((a) => dish.allergens.includes(a))) return false;
  }
  if (filter.minPrice !== undefined && dish.price < filter.minPrice) return false;
  if (filter.maxPrice !== undefined && dish.price > filter.maxPrice) return false;
  if (filter.minSpice !== undefined && dish.spiceLevel < filter.minSpice) return false;
  if (filter.maxSpice !== undefined && dish.spiceLevel > filter.maxSpice) return false;
  return true;
}

export function createInMemoryCommerceRepository(): CommerceRepository {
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

  let state: MemoryState = {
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

  const makeTx = (target: () => MemoryState): CommerceTx => ({
    async findUserByEmail(email) {
      for (const user of target().users.values()) {
        if (user.email === email) {
          const profile = target().profiles.get(user.id) ?? null;
          return { ...user, profile };
        }
      }
      return null;
    },

    async findUserById(userId) {
      const user = target().users.get(userId);
      if (!user) return null;
      return { ...user, profile: target().profiles.get(userId) ?? null };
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
      target().users.set(userId, user);
      target().profiles.set(userId, profile);
      return { ...user, profile } satisfies UserWithProfile;
    },

    async updateUserProfile(userId, input) {
      const existing = target().profiles.get(userId);
      if (!existing) throw new Error(`Profile not found for ${userId}`);
      const updated: UserProfile = {
        ...existing,
        ...(input.diet !== undefined ? { diet: input.diet } : {}),
        ...(input.allergens !== undefined ? { allergens: [...input.allergens] } : {}),
        ...(input.city !== undefined ? { city: input.city } : {}),
        ...(input.defaultAddress !== undefined ? { defaultAddress: input.defaultAddress } : {}),
        ...(input.lat !== undefined ? { lat: input.lat } : {}),
        ...(input.lng !== undefined ? { lng: input.lng } : {}),
        ...(input.budget !== undefined ? { budget: input.budget } : {}),
        updatedAt: new Date(),
      };
      target().profiles.set(userId, updated);
      return updated;
    },

    async searchRestaurants(filter) {
      const allDishes = [...target().dishes.values()];
      const qLower = filter.q?.toLowerCase();

      const matched: RestaurantWithDishes[] = [];
      for (const r of target().restaurants.values()) {
        if (filter.city && r.city.toLowerCase() !== filter.city.toLowerCase()) continue;
        if (filter.cuisine && r.cuisine.toLowerCase() !== filter.cuisine.toLowerCase()) continue;
        if (filter.isOpen !== undefined && r.isOpen !== filter.isOpen) continue;
        if (filter.priceBand !== undefined && r.priceBand !== filter.priceBand) continue;
        if (
          filter.priceBand === undefined &&
          filter.maxPriceBand !== undefined &&
          r.priceBand > filter.maxPriceBand
        ) {
          continue;
        }
        if (filter.minRating !== undefined && r.rating < filter.minRating) continue;

        const rDishes = allDishes.filter(
          (d) => d.restaurantId === r.id && matchesDishFilter(d, filter),
        );
        const hasDishConstraint =
          filter.diet !== undefined ||
          (filter.excludeAllergens && filter.excludeAllergens.length > 0) ||
          filter.minPrice !== undefined ||
          filter.maxPrice !== undefined ||
          filter.minSpice !== undefined ||
          filter.maxSpice !== undefined;

        if (hasDishConstraint && rDishes.length === 0) continue;

        if (qLower) {
          const matchesRestaurant =
            r.name.toLowerCase().includes(qLower) || r.cuisine.toLowerCase().includes(qLower);
          const matchesDish = rDishes.some((d) => d.name.toLowerCase().includes(qLower));
          if (!matchesRestaurant && !matchesDish) continue;
        }

        matched.push({ ...r, dishes: rDishes });
      }

      matched.sort((a, b) => {
        if (filter.sortBy === 'price_band') {
          return a.priceBand - b.priceBand || b.rating - a.rating || a.id.localeCompare(b.id);
        }
        if (filter.sortBy === 'name') {
          return a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
        }
        return b.rating - a.rating || a.id.localeCompare(b.id);
      });

      const paged = matched.slice(filter.offset, filter.offset + filter.limit);
      return { restaurants: paged, total: matched.length };
    },

    async findRestaurantWithDishes(restaurantId) {
      const r = target().restaurants.get(restaurantId);
      if (!r) return null;
      const rDishes = [...target().dishes.values()]
        .filter((d) => d.restaurantId === restaurantId)
        .sort((a, b) => a.id.localeCompare(b.id));
      return { ...r, dishes: rDishes };
    },

    async findDishWithRestaurant(dishId) {
      const d = target().dishes.get(dishId);
      if (!d) return null;
      const r = target().restaurants.get(d.restaurantId);
      if (!r) return null;
      return { ...d, restaurant: r };
    },

    async findActiveCartByUserId(userId) {
      const activeCarts = [...target().carts.values()]
        .filter((c) => c.userId === userId && c.status === 'ACTIVE')
        .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
      const cart = activeCarts[0];
      if (!cart) return null;

      const items = [...target().cartItems.values()]
        .filter((ci) => ci.cartId === cart.id)
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
        .map((ci) => ({
          ...ci,
          dish: target().dishes.get(ci.dishId)!,
        }));

      const restaurant = cart.restaurantId
        ? (target().restaurants.get(cart.restaurantId) ?? null)
        : null;

      return { ...cart, restaurant, items } satisfies CartWithRelations;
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
      target().carts.set(cart.id, cart);
      const restaurant = restaurantId ? (target().restaurants.get(restaurantId) ?? null) : null;
      return { ...cart, restaurant, items: [] };
    },

    async updateCart(cartId, data) {
      const existing = target().carts.get(cartId);
      if (!existing) throw new Error(`Cart ${cartId} not found`);
      const updated: Cart = {
        ...existing,
        ...(data.restaurantId !== undefined ? { restaurantId: data.restaurantId } : {}),
        ...(data.status !== undefined ? { status: data.status } : {}),
        updatedAt: new Date(),
      };
      target().carts.set(cartId, updated);
      return updated;
    },

    async upsertCartItem(cartId, dishId, quantity) {
      const now = new Date();
      for (const item of target().cartItems.values()) {
        if (item.cartId === cartId && item.dishId === dishId) {
          const updated: CartItem = { ...item, quantity, updatedAt: now };
          target().cartItems.set(item.id, updated);
          return updated;
        }
      }
      const created: CartItem = {
        id: randomUUID(),
        cartId,
        dishId,
        quantity,
        createdAt: now,
        updatedAt: now,
      };
      target().cartItems.set(created.id, created);
      return created;
    },

    async updateCartItemQuantity(cartItemId, quantity) {
      const existing = target().cartItems.get(cartItemId);
      if (!existing) throw new Error(`CartItem ${cartItemId} not found`);
      const updated: CartItem = { ...existing, quantity, updatedAt: new Date() };
      target().cartItems.set(cartItemId, updated);
      return updated;
    },

    async deleteCartItem(cartItemId) {
      target().cartItems.delete(cartItemId);
    },

    async clearCartItems(cartId) {
      for (const [id, item] of target().cartItems.entries()) {
        if (item.cartId === cartId) {
          target().cartItems.delete(id);
        }
      }
    },

    async expireOpenCartConfirmations(cartId) {
      const now = new Date();
      for (const [id, conf] of target().confirmations.entries()) {
        if (
          conf.cartId === cartId &&
          (conf.status === 'PENDING' ||
            conf.status === 'CONFIRMED' ||
            conf.status === 'HIGH_VALUE_CONFIRMED')
        ) {
          target().confirmations.set(id, { ...conf, status: 'EXPIRED', updatedAt: now });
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
      target().confirmations.set(conf.id, conf);
      return conf;
    },

    async findOrderConfirmationById(confirmationId) {
      return target().confirmations.get(confirmationId) ?? null;
    },

    async updateOrderConfirmation(confirmationId, input) {
      const existing = target().confirmations.get(confirmationId);
      if (!existing) throw new Error(`Confirmation ${confirmationId} not found`);
      const updated: OrderConfirmation = {
        ...existing,
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.confirmedAt !== undefined ? { confirmedAt: input.confirmedAt } : {}),
        ...(input.highValueConfirmedAt !== undefined
          ? { highValueConfirmedAt: input.highValueConfirmedAt }
          : {}),
        ...(input.orderId !== undefined ? { orderId: input.orderId } : {}),
        updatedAt: new Date(),
      };
      target().confirmations.set(confirmationId, updated);
      return updated;
    },

    async createOrder(input) {
      const now = new Date();
      const orderId = randomUUID();
      const restaurant = target().restaurants.get(input.restaurantId)!;
      const items: OrderItem[] = input.items.map((item) => ({
        id: randomUUID(),
        orderId,
        dishId: item.dishId,
        dishName: item.dishName,
        unitPrice: item.unitPrice,
        quantity: item.quantity,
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
        placedAt: now,
        updatedAt: now,
        restaurant,
        items,
      };
      target().orders.set(orderId, order);
      return order;
    },

    async listOrdersByUserId(userId) {
      return [...target().orders.values()]
        .filter((o) => o.userId === userId)
        .sort((a, b) => b.placedAt.getTime() - a.placedAt.getTime());
    },

    async findOrderById(orderId) {
      return target().orders.get(orderId) ?? null;
    },

    async updateOrderStatus(orderId, status) {
      const existing = target().orders.get(orderId);
      if (!existing) throw new Error(`Order ${orderId} not found`);
      const updated: OrderWithRelations = {
        ...existing,
        status,
        updatedAt: new Date(),
      };
      target().orders.set(orderId, updated);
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
      target().agentTraces.push(trace);
      return trace;
    },

    async listAgentTracesByUserId(userId, sessionId) {
      const allowedSessions = Array.isArray(sessionId) ? new Set(sessionId) : null;
      return target().agentTraces.filter(
        (t) =>
          t.userId === userId &&
          (allowedSessions
            ? allowedSessions.has(t.sessionId)
            : !sessionId || t.sessionId === sessionId),
      );
    },

    async createConversation(userId, title = null) {
      const now = new Date();
      const conv: Conversation = {
        id: randomUUID(),
        userId,
        title,
        createdAt: now,
        updatedAt: now,
      };
      target().conversations.set(conv.id, conv);
      target().conversationMessages.set(conv.id, []);
      return { ...conv, messages: [] } satisfies ConversationWithMessages;
    },

    async findConversationById(conversationId) {
      const conv = target().conversations.get(conversationId);
      if (!conv) return null;
      const msgs = target().conversationMessages.get(conversationId) ?? [];
      return {
        ...conv,
        messages: [...msgs].sort(
          (a, b) => a.turnIndex - b.turnIndex || a.createdAt.getTime() - b.createdAt.getTime(),
        ),
      };
    },

    async listConversationsByUserId(userId) {
      return [...target().conversations.values()]
        .filter((c) => c.userId === userId)
        .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
    },

    async deleteConversation(conversationId) {
      target().conversations.delete(conversationId);
      target().conversationMessages.delete(conversationId);
    },

    async appendConversationMessages(conversationId, messages) {
      const conv = target().conversations.get(conversationId);
      if (!conv) throw new Error(`Conversation ${conversationId} not found`);
      const bucket = target().conversationMessages.get(conversationId) ?? [];
      const created: ConversationMessage[] = [];
      for (const m of messages) {
        const row: ConversationMessage = {
          id: randomUUID(),
          conversationId,
          turnIndex: m.turnIndex,
          role: m.role,
          content: m.content,
          toolCalls: (m.toolCalls ?? null) as Prisma.JsonValue,
          metadata: (m.metadata ?? null) as Prisma.JsonValue,
          createdAt: new Date(),
        };
        bucket.push(row);
        created.push(row);
      }
      target().conversationMessages.set(conversationId, bucket);
      target().conversations.set(conversationId, { ...conv, updatedAt: new Date() });
      return created;
    },

    async expireStaleConfirmations(now) {
      let count = 0;
      for (const [id, conf] of target().confirmations.entries()) {
        if (
          (conf.status === 'PENDING' ||
            conf.status === 'CONFIRMED' ||
            conf.status === 'HIGH_VALUE_CONFIRMED') &&
          conf.expiresAt.getTime() <= now.getTime()
        ) {
          target().confirmations.set(id, { ...conf, status: 'EXPIRED', updatedAt: now });
          count++;
        }
      }
      return count;
    },

    async abandonStaleCarts(olderThan) {
      let count = 0;
      const now = new Date();
      for (const [id, cart] of target().carts.entries()) {
        if (cart.status === 'ACTIVE' && cart.updatedAt.getTime() < olderThan.getTime()) {
          target().carts.set(id, { ...cart, status: 'ABANDONED', updatedAt: now });
          count++;
        }
      }
      return count;
    },
  });

  const direct = makeTx(() => state);

  return {
    ...direct,
    async withTransaction<T>(fn: (tx: CommerceTx) => Promise<T>): Promise<T> {
      const staged = cloneState(state);
      const tx = makeTx(() => staged);
      const result = await fn(tx);
      state = staged;
      return result;
    },
  };
}
