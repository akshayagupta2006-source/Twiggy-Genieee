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
import { loadAndValidateDatasets, type LoadedDataset } from '@twiggy-genie/backend/db/seed-lib';
import { allowedVegTypesForDiet } from '@twiggy-genie/backend/domain/diet-safety';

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
        { ...v, items: v.items.map((i) => ({ ...i })) },
      ]),
    ),
    agentTraces: [...src.agentTraces],
    conversations: new Map([...src.conversations.entries()].map(([k, v]) => [k, { ...v }])),
    conversationMessages: new Map(
      [...src.conversationMessages.entries()].map(([k, v]) => [k, v.map((m) => ({ ...m }))]),
    ),
  };
}

function makeTx(getState: () => MemoryState): CommerceTx {
  const buildUser = (user: User): UserWithProfile => ({
    ...user,
    profile: [...getState().profiles.values()].find((p) => p.userId === user.id) ?? null,
  });

  const buildCart = (cart: Cart): CartWithRelations => {
    const state = getState();
    const items = [...state.cartItems.values()]
      .filter((i) => i.cartId === cart.id)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .map((item) => {
        const dish = state.dishes.get(item.dishId);
        if (!dish) {
          throw new Error(`Missing dish ${item.dishId} in eval memory repo`);
        }
        return { ...item, dish };
      });
    return {
      ...cart,
      restaurant: cart.restaurantId ? (state.restaurants.get(cart.restaurantId) ?? null) : null,
      items,
    };
  };

  return {
    async findUserByEmail(email) {
      const state = getState();
      const normalized = email.toLowerCase();
      const user = [...state.users.values()].find((u) => u.email.toLowerCase() === normalized);
      return user ? buildUser(user) : null;
    },

    async findUserById(userId) {
      const user = getState().users.get(userId);
      return user ? buildUser(user) : null;
    },

    async createUserWithProfile(input) {
      const state = getState();
      const now = new Date();
      const user: User = {
        id: randomUUID(),
        email: input.email,
        passwordHash: input.passwordHash,
        name: input.name,
        role: input.role,
        createdAt: now,
        updatedAt: now,
      };
      const profile: UserProfile = {
        id: randomUUID(),
        userId: user.id,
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
      state.users.set(user.id, user);
      state.profiles.set(profile.id, profile);
      return { ...user, profile };
    },

    async updateUserProfile(userId, input) {
      const state = getState();
      const existing = [...state.profiles.values()].find((p) => p.userId === userId);
      if (!existing) {
        throw new Error(`Profile not found for user ${userId}`);
      }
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
      state.profiles.set(updated.id, updated);
      return updated;
    },

    async searchRestaurants(filter: SearchRestaurantsFilter) {
      const state = getState();
      const allDishes = [...state.dishes.values()];
      const allowedVegTypes = filter.diet ? new Set(allowedVegTypesForDiet(filter.diet)) : null;

      const dishMatches = (d: Dish) => {
        if (allowedVegTypes && !allowedVegTypes.has(d.vegType)) return false;
        if (filter.diet === 'jain' && !d.jainFriendly) return false;
        if (
          filter.excludeAllergens &&
          filter.excludeAllergens.some((a) => d.allergens.includes(a))
        ) {
          return false;
        }
        if (filter.minPrice !== undefined && d.price < filter.minPrice) return false;
        if (filter.maxPrice !== undefined && d.price > filter.maxPrice) return false;
        if (filter.minSpice !== undefined && d.spiceLevel < filter.minSpice) return false;
        if (filter.maxSpice !== undefined && d.spiceLevel > filter.maxSpice) return false;
        return true;
      };

      const matching: RestaurantWithDishes[] = [];
      for (const r of state.restaurants.values()) {
        if (filter.city && r.city.toLowerCase() !== filter.city.toLowerCase()) continue;
        if (filter.cuisine && r.cuisine.toLowerCase() !== filter.cuisine.toLowerCase()) continue;
        if (filter.priceBand !== undefined && r.priceBand !== filter.priceBand) continue;
        if (filter.maxPriceBand !== undefined && r.priceBand > filter.maxPriceBand) continue;
        if (filter.minRating !== undefined && r.rating < filter.minRating) continue;
        if (filter.isOpen !== undefined && r.isOpen !== filter.isOpen) continue;

        const rDishes = allDishes.filter((d) => d.restaurantId === r.id);
        if (filter.q) {
          const qLower = filter.q.toLowerCase();
          const restTextMatch =
            r.name.toLowerCase().includes(qLower) ||
            r.cuisine.toLowerCase().includes(qLower) ||
            r.description.toLowerCase().includes(qLower);
          const dishTextMatch = rDishes.some((d) => d.name.toLowerCase().includes(qLower));
          if (!restTextMatch && !dishTextMatch) continue;
        }

        const filteredDishes = rDishes.filter(dishMatches);
        if (filteredDishes.length === 0) continue;

        matching.push({ ...r, dishes: filteredDishes });
      }

      matching.sort((a, b) => {
        if (filter.sortBy === 'price_band') {
          return a.priceBand - b.priceBand || b.rating - a.rating || a.id.localeCompare(b.id);
        }
        if (filter.sortBy === 'name') {
          return a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
        }
        return b.rating - a.rating || a.id.localeCompare(b.id);
      });

      const total = matching.length;
      const paged = matching.slice(filter.offset, filter.offset + filter.limit);
      return { restaurants: paged, total };
    },

    async findRestaurantWithDishes(restaurantId) {
      const state = getState();
      const r = state.restaurants.get(restaurantId);
      if (!r) return null;
      const dishes = [...state.dishes.values()]
        .filter((d) => d.restaurantId === restaurantId)
        .sort((a, b) => a.id.localeCompare(b.id));
      return { ...r, dishes };
    },

    async findDishWithRestaurant(dishId) {
      const state = getState();
      const d = state.dishes.get(dishId);
      if (!d) return null;
      const r = state.restaurants.get(d.restaurantId);
      if (!r) return null;
      return { ...d, restaurant: r };
    },

    async findActiveCartByUserId(userId) {
      const cart = [...getState().carts.values()].find(
        (c) => c.userId === userId && c.status === 'ACTIVE',
      );
      return cart ? buildCart(cart) : null;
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
      getState().carts.set(cart.id, cart);
      return buildCart(cart);
    },

    async updateCart(cartId, data) {
      const state = getState();
      const cart = state.carts.get(cartId);
      if (!cart) throw new Error(`Cart ${cartId} not found`);
      const updated: Cart = {
        ...cart,
        ...(data.restaurantId !== undefined ? { restaurantId: data.restaurantId } : {}),
        ...(data.status !== undefined ? { status: data.status } : {}),
        updatedAt: new Date(),
      };
      state.carts.set(cartId, updated);
      return updated;
    },

    async upsertCartItem(cartId, dishId, quantity) {
      const state = getState();
      const existing = [...state.cartItems.values()].find(
        (i) => i.cartId === cartId && i.dishId === dishId,
      );
      const now = new Date();
      if (existing) {
        const updated: CartItem = { ...existing, quantity, updatedAt: now };
        state.cartItems.set(existing.id, updated);
        return updated;
      }
      const created: CartItem = {
        id: randomUUID(),
        cartId,
        dishId,
        quantity,
        createdAt: now,
        updatedAt: now,
      };
      state.cartItems.set(created.id, created);
      return created;
    },

    async updateCartItemQuantity(cartItemId, quantity) {
      const state = getState();
      const existing = state.cartItems.get(cartItemId);
      if (!existing) throw new Error(`CartItem ${cartItemId} not found`);
      const updated: CartItem = { ...existing, quantity, updatedAt: new Date() };
      state.cartItems.set(cartItemId, updated);
      return updated;
    },

    async deleteCartItem(cartItemId) {
      getState().cartItems.delete(cartItemId);
    },

    async clearCartItems(cartId) {
      const state = getState();
      for (const [id, item] of state.cartItems.entries()) {
        if (item.cartId === cartId) {
          state.cartItems.delete(id);
        }
      }
    },

    async expireOpenCartConfirmations(cartId) {
      const state = getState();
      for (const [id, conf] of state.confirmations.entries()) {
        if (
          conf.cartId === cartId &&
          (conf.status === 'PENDING' ||
            conf.status === 'CONFIRMED' ||
            conf.status === 'HIGH_VALUE_CONFIRMED')
        ) {
          state.confirmations.set(id, { ...conf, status: 'EXPIRED', updatedAt: new Date() });
        }
      }
    },

    async createOrderConfirmation(input) {
      const state = getState();
      const now = new Date();
      const conf: OrderConfirmation = {
        id: randomUUID(),
        userId: input.userId,
        cartId: input.cartId,
        tokenHash: input.tokenHash,
        quotedTotal: input.quotedTotal,
        deliveryAddress: input.deliveryAddress,
        requiresHighValueConfirm: input.requiresHighValueConfirm,
        status: 'PENDING',
        expiresAt: input.expiresAt,
        confirmedAt: null,
        highValueConfirmedAt: null,
        orderId: null,
        createdAt: now,
        updatedAt: now,
      };
      state.confirmations.set(conf.id, conf);
      return conf;
    },

    async findOrderConfirmationById(confirmationId) {
      return getState().confirmations.get(confirmationId) ?? null;
    },

    async updateOrderConfirmation(confirmationId, input) {
      const state = getState();
      const existing = state.confirmations.get(confirmationId);
      if (!existing) throw new Error(`OrderConfirmation ${confirmationId} not found`);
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
      state.confirmations.set(confirmationId, updated);
      return updated;
    },

    async createOrder(input) {
      const state = getState();
      const now = new Date();
      const orderId = randomUUID();
      const restaurant = state.restaurants.get(input.restaurantId);
      if (!restaurant) throw new Error(`Restaurant ${input.restaurantId} not found`);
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
      state.orders.set(orderId, order);
      return { ...order, items: order.items.map((i) => ({ ...i })) };
    },

    async listOrdersByUserId(userId) {
      return [...getState().orders.values()]
        .filter((o) => o.userId === userId)
        .sort((a, b) => b.placedAt.getTime() - a.placedAt.getTime())
        .map((o) => ({ ...o, items: o.items.map((i) => ({ ...i })) }));
    },

    async findOrderById(orderId) {
      const order = getState().orders.get(orderId);
      return order ? { ...order, items: order.items.map((i) => ({ ...i })) } : null;
    },

    async updateOrderStatus(orderId, status) {
      const state = getState();
      const existing = state.orders.get(orderId);
      if (!existing) throw new Error(`Order ${orderId} not found`);
      const updated: OrderWithRelations = { ...existing, status, updatedAt: new Date() };
      state.orders.set(orderId, updated);
      return { ...updated, items: updated.items.map((i) => ({ ...i })) };
    },

    async createAgentTrace(input) {
      const state = getState();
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

    async listAgentTracesByUserId(userId, sessionId) {
      const state = getState();
      const sessionIds =
        sessionId === undefined
          ? null
          : Array.isArray(sessionId)
            ? new Set(sessionId)
            : new Set([sessionId]);
      return state.agentTraces
        .filter((t) => t.userId === userId && (!sessionIds || sessionIds.has(t.sessionId)))
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    },

    async createConversation(userId, title = null) {
      const state = getState();
      const now = new Date();
      const conv: Conversation = {
        id: randomUUID(),
        userId,
        title,
        createdAt: now,
        updatedAt: now,
      };
      state.conversations.set(conv.id, conv);
      state.conversationMessages.set(conv.id, []);
      return { ...conv, messages: [] };
    },

    async findConversationById(conversationId) {
      const state = getState();
      const conv = state.conversations.get(conversationId);
      if (!conv) return null;
      return {
        ...conv,
        messages: [...(state.conversationMessages.get(conversationId) ?? [])].sort(
          (a, b) => a.turnIndex - b.turnIndex || a.createdAt.getTime() - b.createdAt.getTime(),
        ),
      };
    },

    async listConversationsByUserId(userId) {
      return [...getState().conversations.values()]
        .filter((c) => c.userId === userId)
        .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
    },

    async deleteConversation(conversationId) {
      const state = getState();
      state.conversations.delete(conversationId);
      state.conversationMessages.delete(conversationId);
    },

    async appendConversationMessages(conversationId, messages) {
      const state = getState();
      const conv = state.conversations.get(conversationId);
      if (!conv) throw new Error(`Conversation ${conversationId} not found`);
      const existing = state.conversationMessages.get(conversationId) ?? [];
      const created: ConversationMessage[] = messages.map((m) => ({
        id: randomUUID(),
        conversationId,
        turnIndex: m.turnIndex,
        role: m.role,
        content: m.content,
        toolCalls: (m.toolCalls ?? null) as Prisma.JsonValue,
        metadata: (m.metadata ?? null) as Prisma.JsonValue,
        createdAt: new Date(),
      }));
      state.conversationMessages.set(conversationId, [...existing, ...created]);
      state.conversations.set(conversationId, { ...conv, updatedAt: new Date() });
      return created;
    },

    async expireStaleConfirmations(now) {
      const state = getState();
      let count = 0;
      for (const [id, conf] of state.confirmations.entries()) {
        if (
          (conf.status === 'PENDING' ||
            conf.status === 'CONFIRMED' ||
            conf.status === 'HIGH_VALUE_CONFIRMED') &&
          conf.expiresAt <= now
        ) {
          state.confirmations.set(id, { ...conf, status: 'EXPIRED', updatedAt: new Date() });
          count++;
        }
      }
      return count;
    },

    async abandonStaleCarts(olderThan) {
      const state = getState();
      let count = 0;
      for (const [id, cart] of state.carts.entries()) {
        if (cart.status === 'ACTIVE' && cart.updatedAt < olderThan) {
          state.carts.set(id, { ...cart, status: 'ABANDONED', updatedAt: new Date() });
          count++;
        }
      }
      return count;
    },
  };
}

let cachedDataset: LoadedDataset | null = null;

export function getEvalDataset(): LoadedDataset {
  if (!cachedDataset) {
    cachedDataset = loadAndValidateDatasets();
  }
  return cachedDataset;
}

export function createEvalMemoryRepository(): CommerceRepository {
  const dataset = getEvalDataset();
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

  const rootTx = makeTx(() => state);

  return {
    ...rootTx,
    async withTransaction<T>(fn: (tx: CommerceTx) => Promise<T>): Promise<T> {
      const staged = cloneState(state);
      const result = await fn(makeTx(() => staged));
      state = staged;
      return result;
    },
  };
}
