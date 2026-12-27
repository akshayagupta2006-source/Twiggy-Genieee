import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CommerceRepository } from '@twiggy-genie/backend/db/commerce-repository';
import { conflict, forbidden, notFound } from '@twiggy-genie/backend/errors';
import { NOOP_JOB_PRODUCER, type OrderJobProducer } from '@twiggy-genie/backend/queues/job-queue';
import { getUserProfile } from '@twiggy-genie/backend/services/auth-service';
import {
  addCartItem,
  clearCart,
  getCart,
  removeCartItem,
  setCartItemQuantity,
} from '@twiggy-genie/backend/services/cart-service';
import {
  getRestaurantMenu,
  searchRestaurants,
} from '@twiggy-genie/backend/services/catalog-service';
import {
  cancelOrder,
  confirmOrderPreview,
  getOrderById,
  placeOrder,
  previewOrder,
} from '@twiggy-genie/backend/services/order-service';
import { resolveMcpUserId } from './auth.js';
import {
  AddToCartInputSchema,
  CancelOrderInputSchema,
  CartOutputSchema,
  GetMenuInputSchema,
  GetMenuOutputSchema,
  OrderOutputSchema,
  PlaceOrderInputSchema,
  PreviewOrderInputSchema,
  PreviewOrderOutputSchema,
  SearchRestaurantsInputSchema,
  SearchRestaurantsOutputSchema,
  TrackOrderInputSchema,
  ViewCartInputSchema,
} from './schemas.js';
import { executeWithTrace, type ToolTraceEvent } from './tracer.js';

export interface CreateTwiggyMcpServerOptions {
  repository: CommerceRepository;
  fallbackUserId?: string;
  jobProducer?: OrderJobProducer;
  onTrace?: (event: ToolTraceEvent) => void;
}

function serializeOrderDates<
  T extends {
    placedAt: Date;
    updatedAt: Date;
  },
>(order: T): Omit<T, 'placedAt' | 'updatedAt'> & { placedAt: string; updatedAt: string } {
  return {
    ...order,
    placedAt: order.placedAt.toISOString(),
    updatedAt: order.updatedAt.toISOString(),
  };
}

export function createTwiggyMcpServer(options: CreateTwiggyMcpServerOptions): McpServer {
  const { repository, fallbackUserId, jobProducer = NOOP_JOB_PRODUCER, onTrace } = options;
  const server = new McpServer({
    name: 'twiggy-genie-mcp',
    version: '0.1.0',
  });

  const sessionTurnCounters = new Map<string, number>();
  const nextTurnIndex = (sessionId: string): number => {
    const next = (sessionTurnCounters.get(sessionId) ?? 0) + 1;
    sessionTurnCounters.set(sessionId, next);
    return next;
  };

  server.registerTool(
    'search_restaurants',
    {
      title: 'Search Restaurants',
      description:
        'Search restaurants by city, cuisine, query, diet, excluded allergens, price, spice level, rating, and open status.',
      inputSchema: SearchRestaurantsInputSchema,
      outputSchema: SearchRestaurantsOutputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args, extra) => {
      const sessionId = extra.sessionId ?? 'stateless';
      const turnIndex = nextTurnIndex(sessionId);
      let userId: string | null = null;

      return executeWithTrace({
        repository,
        get userId() {
          return userId;
        },
        sessionId,
        turnIndex,
        toolName: 'search_restaurants',
        input: args as Record<string, unknown>,
        onTrace,
        run: async () => {
          userId = resolveMcpUserId(extra.authInfo, fallbackUserId);

          let effectiveCity = args.city;
          let effectiveDiet = args.diet;
          let effectiveExcludeAllergens = args.excludeAllergens;

          if (args.useProfile) {
            const safeUser = await getUserProfile(repository, userId);
            if (safeUser.profile) {
              effectiveCity = effectiveCity ?? safeUser.profile.city;
              effectiveDiet = effectiveDiet ?? safeUser.profile.diet;
              effectiveExcludeAllergens = effectiveExcludeAllergens ?? safeUser.profile.allergens;
            }
          }

          return await searchRestaurants(
            repository,
            {
              city: effectiveCity,
              cuisine: args.cuisine,
              q: args.q,
              diet: effectiveDiet,
              excludeAllergens: effectiveExcludeAllergens,
              minPrice: args.minPrice,
              maxPrice: args.maxPrice,
              priceBand: args.priceBand,
              maxPriceBand: args.maxPriceBand,
              minRating: args.minRating,
              minSpice: args.minSpice,
              maxSpice: args.maxSpice,
              isOpen: args.isOpen,
              sortBy: args.sortBy,
              limit: args.limit,
              offset: args.offset,
            },
            userId,
          );
        },
      });
    },
  );

  server.registerTool(
    'get_menu',
    {
      title: 'Get Restaurant Menu',
      description:
        'Retrieve dishes for a restaurant with per-dish safety compatibility flags for diet and allergen restrictions.',
      inputSchema: GetMenuInputSchema,
      outputSchema: GetMenuOutputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args, extra) => {
      const sessionId = extra.sessionId ?? 'stateless';
      const turnIndex = nextTurnIndex(sessionId);
      let userId: string | null = null;

      return executeWithTrace({
        repository,
        get userId() {
          return userId;
        },
        sessionId,
        turnIndex,
        toolName: 'get_menu',
        input: args as Record<string, unknown>,
        onTrace,
        run: async () => {
          userId = resolveMcpUserId(extra.authInfo, fallbackUserId);
          return await getRestaurantMenu(
            repository,
            args.restaurantId,
            {
              diet: args.diet,
              excludeAllergens: args.excludeAllergens,
              minPrice: args.minPrice,
              maxPrice: args.maxPrice,
              minSpice: args.minSpice,
              maxSpice: args.maxSpice,
              q: args.q,
              safeOnly: args.safeOnly,
              useProfile: args.useProfile,
            },
            userId,
          );
        },
      });
    },
  );

  server.registerTool(
    'add_to_cart',
    {
      title: 'Manage Cart Items',
      description:
        'Add, set quantity, remove, or clear dishes in the authenticated user cart after validating open status, diet, allergen, and budget rules.',
      inputSchema: AddToCartInputSchema,
      outputSchema: CartOutputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async (args, extra) => {
      const sessionId = extra.sessionId ?? 'stateless';
      const turnIndex = nextTurnIndex(sessionId);
      let userId: string | null = null;

      return executeWithTrace({
        repository,
        get userId() {
          return userId;
        },
        sessionId,
        turnIndex,
        toolName: 'add_to_cart',
        input: args as Record<string, unknown>,
        onTrace,
        run: async () => {
          userId = resolveMcpUserId(extra.authInfo, fallbackUserId);

          if (args.mode === 'clear') {
            const cart = await clearCart(repository, userId);
            return { cart };
          }
          if (args.mode === 'remove') {
            const cart = await removeCartItem(repository, userId, args.dishId!);
            return { cart };
          }
          if (args.mode === 'set') {
            const cart = await setCartItemQuantity(repository, userId, args.dishId!, {
              quantity: args.quantity,
              replaceCart: args.replaceCart,
              maxBudget: args.maxBudget,
              allowBudgetOverride: args.allowBudgetOverride,
            });
            return { cart };
          }

          const cart = await addCartItem(repository, userId, {
            dishId: args.dishId!,
            quantity: args.quantity,
            replaceCart: args.replaceCart,
            maxBudget: args.maxBudget,
            allowBudgetOverride: args.allowBudgetOverride,
          });
          return { cart };
        },
      });
    },
  );

  server.registerTool(
    'view_cart',
    {
      title: 'View User Cart',
      description:
        'View the authenticated user active cart with server-computed pricing, ETA, and policy warnings.',
      inputSchema: ViewCartInputSchema,
      outputSchema: CartOutputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args, extra) => {
      const sessionId = extra.sessionId ?? 'stateless';
      const turnIndex = nextTurnIndex(sessionId);
      let userId: string | null = null;

      return executeWithTrace({
        repository,
        get userId() {
          return userId;
        },
        sessionId,
        turnIndex,
        toolName: 'view_cart',
        input: args as Record<string, unknown>,
        onTrace,
        run: async () => {
          userId = resolveMcpUserId(extra.authInfo, fallbackUserId);
          const cart = await getCart(repository, userId);
          return { cart };
        },
      });
    },
  );

  server.registerTool(
    'preview_order',
    {
      title: 'Preview Order',
      description:
        'Generate a server-priced order summary and expiring confirmation ID prior to placing an order.',
      inputSchema: PreviewOrderInputSchema,
      outputSchema: PreviewOrderOutputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async (args, extra) => {
      const sessionId = extra.sessionId ?? 'stateless';
      const turnIndex = nextTurnIndex(sessionId);
      let userId: string | null = null;

      return executeWithTrace({
        repository,
        get userId() {
          return userId;
        },
        sessionId,
        turnIndex,
        toolName: 'preview_order',
        input: args as Record<string, unknown>,
        onTrace,
        run: async () => {
          userId = resolveMcpUserId(extra.authInfo, fallbackUserId);
          const preview = await previewOrder(
            repository,
            userId,
            {
              deliveryAddress: args.deliveryAddress,
              deliveryLat: args.deliveryLat,
              deliveryLng: args.deliveryLng,
              maxBudget: args.maxBudget,
              allowBudgetOverride: args.allowBudgetOverride,
            },
            jobProducer,
          );
          return {
            preview: {
              ...preview,
              expiresAt: preview.expiresAt.toISOString(),
            },
          };
        },
      });
    },
  );

  server.registerTool(
    'place_order',
    {
      title: 'Place Order',
      description:
        'Place an order using an unexpired preview confirmation ID and explicit user confirmation (plus highValueConfirmed when total exceeds Rs.2000).',
      inputSchema: PlaceOrderInputSchema,
      outputSchema: OrderOutputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async (args, extra) => {
      const sessionId = extra.sessionId ?? 'stateless';
      const turnIndex = nextTurnIndex(sessionId);
      let userId: string | null = null;

      return executeWithTrace({
        repository,
        get userId() {
          return userId;
        },
        sessionId,
        turnIndex,
        toolName: 'place_order',
        input: args as Record<string, unknown>,
        onTrace,
        run: async () => {
          userId = resolveMcpUserId(extra.authInfo, fallbackUserId);

          if (!args.confirmed) {
            throw conflict(
              'CONFIRMATION_REQUIRED',
              'Explicit user confirmation (confirmed: true) is required before placing an order',
            );
          }

          const confirmation = await repository.findOrderConfirmationById(args.confirmationId);
          if (!confirmation) {
            throw notFound(
              'CONFIRMATION_NOT_FOUND',
              `Confirmation ${args.confirmationId} was not found`,
            );
          }
          if (confirmation.userId !== userId) {
            throw forbidden('You do not own this order confirmation');
          }
          if (confirmation.status === 'CONSUMED') {
            throw conflict('CONFIRMATION_ALREADY_USED', 'This confirmation has already been used');
          }
          if (confirmation.status === 'REJECTED') {
            throw conflict('CONFIRMATION_REJECTED', 'This confirmation is no longer valid');
          }
          if (confirmation.status === 'EXPIRED' || confirmation.expiresAt.getTime() <= Date.now()) {
            if (confirmation.status !== 'EXPIRED') {
              await repository.updateOrderConfirmation(confirmation.id, { status: 'EXPIRED' });
            }
            throw conflict(
              'CONFIRMATION_EXPIRED',
              'Order confirmation has expired; request a new preview',
            );
          }

          if (confirmation.status === 'PENDING') {
            await confirmOrderPreview(repository, userId, args.confirmationId, {
              highValueConfirm: false,
            });
            if (confirmation.requiresHighValueConfirm) {
              if (!args.highValueConfirmed) {
                throw conflict(
                  'HIGH_VALUE_CONFIRMATION_REQUIRED',
                  `Order total Rs.${confirmation.quotedTotal} exceeds Rs.2000; ask user to confirm again and pass highValueConfirmed: true`,
                  {
                    confirmationId: confirmation.id,
                    quotedTotal: confirmation.quotedTotal,
                  },
                );
              }
              await confirmOrderPreview(repository, userId, args.confirmationId, {
                highValueConfirm: true,
              });
            }
          } else if (confirmation.status === 'CONFIRMED' && confirmation.requiresHighValueConfirm) {
            await confirmOrderPreview(repository, userId, args.confirmationId, {
              highValueConfirm: args.highValueConfirmed === true,
            });
          }

          const order = await placeOrder(
            repository,
            userId,
            {
              confirmationId: args.confirmationId,
              allowBudgetOverride: args.allowBudgetOverride,
            },
            jobProducer,
          );
          return {
            order: serializeOrderDates(order),
          };
        },
      });
    },
  );

  server.registerTool(
    'track_order',
    {
      title: 'Track Order',
      description: 'Fetch live order status and timeline stages for an order owned by the user.',
      inputSchema: TrackOrderInputSchema,
      outputSchema: OrderOutputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args, extra) => {
      const sessionId = extra.sessionId ?? 'stateless';
      const turnIndex = nextTurnIndex(sessionId);
      let userId: string | null = null;

      return executeWithTrace({
        repository,
        get userId() {
          return userId;
        },
        sessionId,
        turnIndex,
        toolName: 'track_order',
        input: args as Record<string, unknown>,
        onTrace,
        run: async () => {
          userId = resolveMcpUserId(extra.authInfo, fallbackUserId);
          const order = await getOrderById(repository, userId, args.orderId);
          return {
            order: serializeOrderDates(order),
          };
        },
      });
    },
  );

  server.registerTool(
    'cancel_order',
    {
      title: 'Cancel Order',
      description: 'Cancel a PLACED or CONFIRMED order owned by the authenticated user.',
      inputSchema: CancelOrderInputSchema,
      outputSchema: OrderOutputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async (args, extra) => {
      const sessionId = extra.sessionId ?? 'stateless';
      const turnIndex = nextTurnIndex(sessionId);
      let userId: string | null = null;

      return executeWithTrace({
        repository,
        get userId() {
          return userId;
        },
        sessionId,
        turnIndex,
        toolName: 'cancel_order',
        input: args as Record<string, unknown>,
        onTrace,
        run: async () => {
          userId = resolveMcpUserId(extra.authInfo, fallbackUserId);
          const order = await cancelOrder(repository, userId, args.orderId);
          return {
            order: serializeOrderDates(order),
          };
        },
      });
    },
  );

  return server;
}
