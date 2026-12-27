import type {
  AgentTrace,
  Allergen,
  Cart,
  CartItem,
  CartStatus,
  ConfirmationStatus,
  Conversation,
  ConversationMessage,
  DietType,
  Dish,
  MessageRole,
  Order,
  OrderConfirmation,
  OrderItem,
  OrderStatus,
  Prisma,
  PrismaClient,
  Restaurant,
  User,
  UserProfile,
  UserRole,
  VegType,
} from '@prisma/client';
import { allowedVegTypesForDiet } from '../domain/diet-safety.js';

export type UserWithProfile = User & {
  profile: UserProfile | null;
};

export type RestaurantWithDishes = Restaurant & {
  dishes: Dish[];
};

export type DishWithRestaurant = Dish & {
  restaurant: Restaurant;
};

export type CartItemWithDish = CartItem & {
  dish: Dish;
};

export type CartWithRelations = Cart & {
  restaurant: Restaurant | null;
  items: CartItemWithDish[];
};

export type OrderWithRelations = Order & {
  restaurant: Restaurant;
  items: OrderItem[];
};

export type ConversationWithMessages = Conversation & {
  messages: ConversationMessage[];
};

export interface SearchRestaurantsFilter {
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

export interface CreateUserWithProfileInput {
  email: string;
  passwordHash: string;
  name: string;
  role: UserRole;
  diet: DietType;
  allergens: Allergen[];
  city: string;
  defaultAddress: string | null;
  lat: number | null;
  lng: number | null;
  budget: number | null;
}

export interface UpdateUserProfileInput {
  diet?: DietType;
  allergens?: Allergen[];
  city?: string;
  defaultAddress?: string | null;
  lat?: number | null;
  lng?: number | null;
  budget?: number | null;
}

export interface CreateConfirmationInput {
  userId: string;
  cartId: string;
  tokenHash: string;
  quotedTotal: number;
  deliveryAddress: string;
  requiresHighValueConfirm: boolean;
  expiresAt: Date;
}

export interface UpdateConfirmationInput {
  status?: ConfirmationStatus;
  confirmedAt?: Date | null;
  highValueConfirmedAt?: Date | null;
  orderId?: string | null;
}

export interface CreateOrderFromCartInput {
  userId: string;
  restaurantId: string;
  cartId: string;
  deliveryAddress: string;
  deliveryLat: number | null;
  deliveryLng: number | null;
  totalAmount: number;
  etaMinutes: number;
  highValueConfirmed: boolean;
  items: Array<{
    dishId: string;
    dishName: string;
    unitPrice: number;
    quantity: number;
  }>;
}

export interface CreateAgentTraceInput {
  userId: string;
  sessionId: string;
  turnIndex?: number;
  toolName?: string | null;
  toolInput?: Record<string, unknown> | null;
  toolOutput?: Record<string, unknown> | null;
  policyDecision?: string | null;
  latencyMs?: number | null;
  errorMessage?: string | null;
}

export interface AppendConversationMessageInput {
  turnIndex: number;
  role: MessageRole;
  content: string;
  toolCalls?: Record<string, unknown>[] | null;
  metadata?: Record<string, unknown> | null;
}

export interface CommerceTx {
  findUserByEmail(email: string): Promise<UserWithProfile | null>;
  findUserById(userId: string): Promise<UserWithProfile | null>;
  createUserWithProfile(input: CreateUserWithProfileInput): Promise<UserWithProfile>;
  updateUserProfile(userId: string, input: UpdateUserProfileInput): Promise<UserProfile>;

  searchRestaurants(
    filter: SearchRestaurantsFilter,
  ): Promise<{ restaurants: RestaurantWithDishes[]; total: number }>;
  findRestaurantWithDishes(restaurantId: string): Promise<RestaurantWithDishes | null>;
  findDishWithRestaurant(dishId: string): Promise<DishWithRestaurant | null>;

  findActiveCartByUserId(userId: string): Promise<CartWithRelations | null>;
  createActiveCart(userId: string, restaurantId?: string | null): Promise<CartWithRelations>;
  updateCart(
    cartId: string,
    data: { restaurantId?: string | null; status?: CartStatus },
  ): Promise<Cart>;
  upsertCartItem(cartId: string, dishId: string, quantity: number): Promise<CartItem>;
  updateCartItemQuantity(cartItemId: string, quantity: number): Promise<CartItem>;
  deleteCartItem(cartItemId: string): Promise<void>;
  clearCartItems(cartId: string): Promise<void>;

  expireOpenCartConfirmations(cartId: string): Promise<void>;
  createOrderConfirmation(input: CreateConfirmationInput): Promise<OrderConfirmation>;
  findOrderConfirmationById(confirmationId: string): Promise<OrderConfirmation | null>;
  updateOrderConfirmation(
    confirmationId: string,
    input: UpdateConfirmationInput,
  ): Promise<OrderConfirmation>;

  createOrder(input: CreateOrderFromCartInput): Promise<OrderWithRelations>;
  listOrdersByUserId(userId: string): Promise<OrderWithRelations[]>;
  findOrderById(orderId: string): Promise<OrderWithRelations | null>;
  updateOrderStatus(orderId: string, status: OrderStatus): Promise<OrderWithRelations>;

  createAgentTrace(input: CreateAgentTraceInput): Promise<AgentTrace>;
  listAgentTracesByUserId(userId: string, sessionId?: string | string[]): Promise<AgentTrace[]>;

  createConversation(userId: string, title?: string | null): Promise<ConversationWithMessages>;
  findConversationById(conversationId: string): Promise<ConversationWithMessages | null>;
  listConversationsByUserId(userId: string): Promise<Conversation[]>;
  deleteConversation(conversationId: string): Promise<void>;
  appendConversationMessages(
    conversationId: string,
    messages: AppendConversationMessageInput[],
  ): Promise<ConversationMessage[]>;
  expireStaleConfirmations(now: Date): Promise<number>;
  abandonStaleCarts(olderThan: Date): Promise<number>;
}

export interface CommerceRepository extends CommerceTx {
  withTransaction<T>(fn: (tx: CommerceTx) => Promise<T>): Promise<T>;
}

function buildDishWhereInput(filter: SearchRestaurantsFilter): Prisma.DishWhereInput | undefined {
  const clauses: Prisma.DishWhereInput[] = [];

  if (filter.diet) {
    const allowedVeg: VegType[] = allowedVegTypesForDiet(filter.diet);
    clauses.push({ vegType: { in: allowedVeg } });
    if (filter.diet === 'jain') {
      clauses.push({ jainFriendly: true });
    }
  }

  if (filter.excludeAllergens && filter.excludeAllergens.length > 0) {
    clauses.push({
      NOT: {
        allergens: {
          hasSome: filter.excludeAllergens,
        },
      },
    });
  }

  if (filter.minPrice !== undefined || filter.maxPrice !== undefined) {
    clauses.push({
      price: {
        ...(filter.minPrice !== undefined ? { gte: filter.minPrice } : {}),
        ...(filter.maxPrice !== undefined ? { lte: filter.maxPrice } : {}),
      },
    });
  }

  if (filter.minSpice !== undefined || filter.maxSpice !== undefined) {
    clauses.push({
      spiceLevel: {
        ...(filter.minSpice !== undefined ? { gte: filter.minSpice } : {}),
        ...(filter.maxSpice !== undefined ? { lte: filter.maxSpice } : {}),
      },
    });
  }

  if (clauses.length === 0) {
    return undefined;
  }

  return clauses.length === 1 ? clauses[0] : { AND: clauses };
}

function buildRestaurantWhereInput(filter: SearchRestaurantsFilter): Prisma.RestaurantWhereInput {
  const clauses: Prisma.RestaurantWhereInput[] = [];

  if (filter.city) {
    clauses.push({ city: { equals: filter.city, mode: 'insensitive' } });
  }
  if (filter.cuisine) {
    clauses.push({ cuisine: { equals: filter.cuisine, mode: 'insensitive' } });
  }
  if (filter.isOpen !== undefined) {
    clauses.push({ isOpen: filter.isOpen });
  }
  if (filter.priceBand !== undefined) {
    clauses.push({ priceBand: filter.priceBand });
  } else if (filter.maxPriceBand !== undefined) {
    clauses.push({ priceBand: { lte: filter.maxPriceBand } });
  }
  if (filter.minRating !== undefined) {
    clauses.push({ rating: { gte: filter.minRating } });
  }

  const dishWhere = buildDishWhereInput(filter);
  if (dishWhere) {
    clauses.push({ dishes: { some: dishWhere } });
  }

  if (filter.q) {
    clauses.push({
      OR: [
        { name: { contains: filter.q, mode: 'insensitive' } },
        { cuisine: { contains: filter.q, mode: 'insensitive' } },
        {
          dishes: {
            some: dishWhere
              ? { AND: [dishWhere, { name: { contains: filter.q, mode: 'insensitive' } }] }
              : { name: { contains: filter.q, mode: 'insensitive' } },
          },
        },
      ],
    });
  }

  return clauses.length === 0 ? {} : { AND: clauses };
}

function buildRestaurantOrderBy(
  sortBy: SearchRestaurantsFilter['sortBy'],
): Prisma.RestaurantOrderByWithRelationInput[] {
  switch (sortBy) {
    case 'price_band':
      return [{ priceBand: 'asc' }, { rating: 'desc' }, { id: 'asc' }];
    case 'name':
      return [{ name: 'asc' }, { id: 'asc' }];
    case 'rating':
    default:
      return [{ rating: 'desc' }, { id: 'asc' }];
  }
}

function createTxAdapter(db: PrismaClient | Prisma.TransactionClient): CommerceTx {
  return {
    async findUserByEmail(email) {
      return db.user.findUnique({
        where: { email },
        include: { profile: true },
      });
    },

    async findUserById(userId) {
      return db.user.findUnique({
        where: { id: userId },
        include: { profile: true },
      });
    },

    async createUserWithProfile(input) {
      return db.user.create({
        data: {
          email: input.email,
          passwordHash: input.passwordHash,
          name: input.name,
          role: input.role,
          profile: {
            create: {
              diet: input.diet,
              allergens: input.allergens,
              city: input.city,
              defaultAddress: input.defaultAddress,
              lat: input.lat,
              lng: input.lng,
              budget: input.budget,
            },
          },
        },
        include: { profile: true },
      });
    },

    async updateUserProfile(userId, input) {
      return db.userProfile.update({
        where: { userId },
        data: {
          ...(input.diet !== undefined ? { diet: input.diet } : {}),
          ...(input.allergens !== undefined ? { allergens: input.allergens } : {}),
          ...(input.city !== undefined ? { city: input.city } : {}),
          ...(input.defaultAddress !== undefined ? { defaultAddress: input.defaultAddress } : {}),
          ...(input.lat !== undefined ? { lat: input.lat } : {}),
          ...(input.lng !== undefined ? { lng: input.lng } : {}),
          ...(input.budget !== undefined ? { budget: input.budget } : {}),
        },
      });
    },

    async searchRestaurants(filter) {
      const where = buildRestaurantWhereInput(filter);
      const dishWhere = buildDishWhereInput(filter);
      const [restaurants, total] = await Promise.all([
        db.restaurant.findMany({
          where,
          orderBy: buildRestaurantOrderBy(filter.sortBy),
          take: filter.limit,
          skip: filter.offset,
          include: {
            dishes: {
              ...(dishWhere ? { where: dishWhere } : {}),
              orderBy: { id: 'asc' },
            },
          },
        }),
        db.restaurant.count({ where }),
      ]);

      return { restaurants, total };
    },

    async findRestaurantWithDishes(restaurantId) {
      return db.restaurant.findUnique({
        where: { id: restaurantId },
        include: {
          dishes: {
            orderBy: { id: 'asc' },
          },
        },
      });
    },

    async findDishWithRestaurant(dishId) {
      return db.dish.findUnique({
        where: { id: dishId },
        include: { restaurant: true },
      });
    },

    async findActiveCartByUserId(userId) {
      return db.cart.findFirst({
        where: { userId, status: 'ACTIVE' },
        orderBy: { updatedAt: 'desc' },
        include: {
          restaurant: true,
          items: {
            orderBy: { createdAt: 'asc' },
            include: { dish: true },
          },
        },
      });
    },

    async createActiveCart(userId, restaurantId = null) {
      return db.cart.create({
        data: {
          userId,
          restaurantId,
          status: 'ACTIVE',
        },
        include: {
          restaurant: true,
          items: {
            include: { dish: true },
          },
        },
      });
    },

    async updateCart(cartId, data) {
      return db.cart.update({
        where: { id: cartId },
        data,
      });
    },

    async upsertCartItem(cartId, dishId, quantity) {
      return db.cartItem.upsert({
        where: {
          cartId_dishId: { cartId, dishId },
        },
        create: {
          cartId,
          dishId,
          quantity,
        },
        update: {
          quantity,
        },
      });
    },

    async updateCartItemQuantity(cartItemId, quantity) {
      return db.cartItem.update({
        where: { id: cartItemId },
        data: { quantity },
      });
    },

    async deleteCartItem(cartItemId) {
      await db.cartItem.delete({
        where: { id: cartItemId },
      });
    },

    async clearCartItems(cartId) {
      await db.cartItem.deleteMany({
        where: { cartId },
      });
    },

    async expireOpenCartConfirmations(cartId) {
      await db.orderConfirmation.updateMany({
        where: {
          cartId,
          status: { in: ['PENDING', 'CONFIRMED', 'HIGH_VALUE_CONFIRMED'] },
        },
        data: {
          status: 'EXPIRED',
        },
      });
    },

    async createOrderConfirmation(input) {
      return db.orderConfirmation.create({
        data: {
          userId: input.userId,
          cartId: input.cartId,
          tokenHash: input.tokenHash,
          quotedTotal: input.quotedTotal,
          deliveryAddress: input.deliveryAddress,
          requiresHighValueConfirm: input.requiresHighValueConfirm,
          status: 'PENDING',
          expiresAt: input.expiresAt,
        },
      });
    },

    async findOrderConfirmationById(confirmationId) {
      return db.orderConfirmation.findUnique({
        where: { id: confirmationId },
      });
    },

    async updateOrderConfirmation(confirmationId, input) {
      return db.orderConfirmation.update({
        where: { id: confirmationId },
        data: input,
      });
    },

    async createOrder(input) {
      return db.order.create({
        data: {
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
          items: {
            create: input.items,
          },
        },
        include: {
          restaurant: true,
          items: true,
        },
      });
    },

    async listOrdersByUserId(userId) {
      return db.order.findMany({
        where: { userId },
        orderBy: { placedAt: 'desc' },
        include: {
          restaurant: true,
          items: true,
        },
      });
    },

    async findOrderById(orderId) {
      return db.order.findUnique({
        where: { id: orderId },
        include: {
          restaurant: true,
          items: true,
        },
      });
    },

    async updateOrderStatus(orderId, status) {
      return db.order.update({
        where: { id: orderId },
        data: { status },
        include: {
          restaurant: true,
          items: true,
        },
      });
    },

    async createAgentTrace(input) {
      return db.agentTrace.create({
        data: {
          userId: input.userId,
          sessionId: input.sessionId,
          turnIndex: input.turnIndex ?? 0,
          toolName: input.toolName ?? null,
          ...(input.toolInput != null
            ? { toolInput: input.toolInput as Prisma.InputJsonValue }
            : {}),
          ...(input.toolOutput != null
            ? { toolOutput: input.toolOutput as Prisma.InputJsonValue }
            : {}),
          policyDecision: input.policyDecision ?? null,
          latencyMs: input.latencyMs ?? null,
          errorMessage: input.errorMessage ?? null,
        },
      });
    },

    async listAgentTracesByUserId(userId, sessionId) {
      const sessionFilter = Array.isArray(sessionId)
        ? { sessionId: { in: sessionId } }
        : sessionId
          ? { sessionId }
          : {};

      return db.agentTrace.findMany({
        where: {
          userId,
          ...sessionFilter,
        },
        orderBy: { createdAt: 'asc' },
      });
    },

    async createConversation(userId, title = null) {
      return db.conversation.create({
        data: {
          userId,
          title,
        },
        include: {
          messages: {
            orderBy: { turnIndex: 'asc' },
          },
        },
      });
    },

    async findConversationById(conversationId) {
      return db.conversation.findUnique({
        where: { id: conversationId },
        include: {
          messages: {
            orderBy: [{ turnIndex: 'asc' }, { createdAt: 'asc' }],
          },
        },
      });
    },

    async listConversationsByUserId(userId) {
      return db.conversation.findMany({
        where: { userId },
        orderBy: { updatedAt: 'desc' },
      });
    },

    async deleteConversation(conversationId) {
      await db.conversation.delete({
        where: { id: conversationId },
      });
    },

    async appendConversationMessages(conversationId, messages) {
      const created: ConversationMessage[] = [];
      for (const msg of messages) {
        const row = await db.conversationMessage.create({
          data: {
            conversationId,
            turnIndex: msg.turnIndex,
            role: msg.role,
            content: msg.content,
            ...(msg.toolCalls != null ? { toolCalls: msg.toolCalls as Prisma.InputJsonValue } : {}),
            ...(msg.metadata != null ? { metadata: msg.metadata as Prisma.InputJsonValue } : {}),
          },
        });
        created.push(row);
      }
      await db.conversation.update({
        where: { id: conversationId },
        data: { updatedAt: new Date() },
      });
      return created;
    },

    async expireStaleConfirmations(now) {
      const result = await db.orderConfirmation.updateMany({
        where: {
          status: { in: ['PENDING', 'CONFIRMED', 'HIGH_VALUE_CONFIRMED'] },
          expiresAt: { lte: now },
        },
        data: { status: 'EXPIRED' },
      });
      return result.count;
    },

    async abandonStaleCarts(olderThan) {
      const result = await db.cart.updateMany({
        where: {
          status: 'ACTIVE',
          updatedAt: { lt: olderThan },
        },
        data: { status: 'ABANDONED' },
      });
      return result.count;
    },
  };
}

export function createPrismaCommerceRepository(prisma: PrismaClient): CommerceRepository {
  const base = createTxAdapter(prisma);
  return {
    ...base,
    async withTransaction<T>(fn: (tx: CommerceTx) => Promise<T>): Promise<T> {
      return prisma.$transaction(async (tx) => fn(createTxAdapter(tx)));
    },
  };
}
