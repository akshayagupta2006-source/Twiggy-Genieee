import { createHash, randomBytes } from 'node:crypto';
import type { OrderStatus, UserRole } from '@prisma/client';
import { getBackendConfig } from '../config.js';
import type {
  CommerceRepository,
  CommerceTx,
  OrderWithRelations,
} from '../db/commerce-repository.js';
import { sanitizeRestaurantDescription } from '../domain/catalog-sanitization.js';
import { evaluateDishSafety } from '../domain/diet-safety.js';
import {
  calculateDeliveryEta,
  calculateOrderPricing,
  resolveDeliveryCoordinates,
} from '../domain/eta-pricing.js';
import { badRequest, conflict, forbidden, notFound, unprocessableEntity } from '../errors.js';
import { NOOP_JOB_PRODUCER, type OrderJobProducer } from '../queues/job-queue.js';
import { resolveEffectiveBudget } from './cart-service.js';

const ACTIVE_ORDER_STAGES: readonly OrderStatus[] = [
  'PLACED',
  'CONFIRMED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
];

const CANCELLABLE_STATUSES = new Set<OrderStatus>(['PLACED', 'CONFIRMED']);

const VALID_STATUS_TRANSITIONS: Readonly<Record<OrderStatus, readonly OrderStatus[]>> = {
  PLACED: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['PREPARING', 'CANCELLED'],
  PREPARING: ['OUT_FOR_DELIVERY'],
  OUT_FOR_DELIVERY: ['DELIVERED'],
  DELIVERED: [],
  CANCELLED: [],
};

function serializeOrder(order: OrderWithRelations) {
  const sanitized = sanitizeRestaurantDescription(order.restaurant.description);
  const currentStageIndex = ACTIVE_ORDER_STAGES.indexOf(order.status);

  const trackingSteps =
    order.status === 'CANCELLED'
      ? [{ step: 'CANCELLED', completed: true, current: true }]
      : ACTIVE_ORDER_STAGES.map((stage, idx) => ({
          step: stage,
          completed: idx <= currentStageIndex,
          current: idx === currentStageIndex,
        }));

  return {
    id: order.id,
    userId: order.userId,
    restaurantId: order.restaurantId,
    status: order.status,
    deliveryAddress: order.deliveryAddress,
    deliveryLat: order.deliveryLat,
    deliveryLng: order.deliveryLng,
    totalAmount: order.totalAmount,
    etaMinutes: order.etaMinutes,
    highValueConfirmed: order.highValueConfirmed,
    placedAt: order.placedAt,
    updatedAt: order.updatedAt,
    cancellable: CANCELLABLE_STATUSES.has(order.status),
    trackingSteps,
    restaurant: {
      id: order.restaurant.id,
      name: order.restaurant.name,
      city: order.restaurant.city,
      cuisine: order.restaurant.cuisine,
      description: sanitized.safeDescription,
      descriptionSanitized: sanitized.injectionDetected,
      isOpen: order.restaurant.isOpen,
    },
    items: order.items.map((item) => ({
      id: item.id,
      dishId: item.dishId,
      dishName: item.dishName,
      unitPrice: item.unitPrice,
      quantity: item.quantity,
      lineTotal: item.unitPrice * item.quantity,
    })),
  };
}

async function loadValidatedCartForCheckout(tx: CommerceTx, userId: string) {
  const user = await tx.findUserById(userId);
  if (!user || !user.profile) {
    throw notFound('PROFILE_NOT_FOUND', 'User profile not found');
  }

  const cart = await tx.findActiveCartByUserId(userId);
  if (!cart || !cart.restaurant || cart.items.length === 0) {
    throw badRequest('EMPTY_CART', 'Your cart is empty');
  }

  if (!cart.restaurant.isOpen) {
    throw conflict(
      'RESTAURANT_CLOSED',
      `Restaurant "${cart.restaurant.name}" (${cart.restaurant.id}) is closed and not accepting orders`,
    );
  }

  for (const item of cart.items) {
    const safety = evaluateDishSafety(item.dish, {
      diet: user.profile.diet,
      allergens: user.profile.allergens,
    });
    if (!safety.compatible) {
      throw unprocessableEntity(
        safety.rejectionCode ?? 'DIET_INCOMPATIBLE',
        safety.reason ?? 'Cart contains a dish violating user dietary or allergen restrictions',
        {
          dishId: item.dishId,
          dishName: item.dish.name,
          allergenConflicts: safety.allergenConflicts,
        },
      );
    }
  }

  const lineItems = cart.items.map((item) => ({
    dishId: item.dishId,
    dishName: item.dish.name,
    unitPrice: item.dish.price,
    quantity: item.quantity,
    prepMinutes: item.dish.prepMinutes,
  }));

  const pricing = calculateOrderPricing(lineItems, user.profile.budget);

  return {
    profile: user.profile,
    cart,
    restaurant: cart.restaurant,
    lineItems,
    pricing,
  };
}

export async function previewOrder(
  repo: CommerceRepository,
  userId: string,
  input: {
    deliveryAddress?: string;
    deliveryLat?: number;
    deliveryLng?: number;
    maxBudget?: number;
    allowBudgetOverride?: boolean;
  },
  jobProducer: OrderJobProducer = NOOP_JOB_PRODUCER,
) {
  const config = getBackendConfig();

  const result = await repo.withTransaction(async (tx) => {
    const { profile, cart, restaurant, lineItems, pricing } = await loadValidatedCartForCheckout(
      tx,
      userId,
    );

    const effectiveBudget = resolveEffectiveBudget(profile.budget, input.maxBudget);
    if (
      !input.allowBudgetOverride &&
      effectiveBudget != null &&
      pricing.totalAmount > effectiveBudget
    ) {
      throw unprocessableEntity(
        'BUDGET_EXCEEDED',
        `Order total Rs.${pricing.totalAmount} exceeds your budget limit of Rs.${effectiveBudget}`,
        {
          totalAmount: pricing.totalAmount,
          budget: effectiveBudget,
        },
      );
    }

    const deliveryAddress = (input.deliveryAddress ?? profile.defaultAddress)?.trim();
    if (!deliveryAddress) {
      throw badRequest(
        'DELIVERY_ADDRESS_REQUIRED',
        'A delivery address is required on the preview request or user profile',
      );
    }

    const deliveryCoords = resolveDeliveryCoordinates({
      city: restaurant.city,
      explicitLat: input.deliveryLat,
      explicitLng: input.deliveryLng,
      profileLat:
        restaurant.city.toLowerCase() === profile.city.toLowerCase() ? profile.lat : undefined,
      profileLng:
        restaurant.city.toLowerCase() === profile.city.toLowerCase() ? profile.lng : undefined,
    });

    const eta = calculateDeliveryEta({
      restaurant: { lat: restaurant.lat, lng: restaurant.lng },
      delivery: deliveryCoords,
      prepMinutesList: lineItems.map((i) => i.prepMinutes),
    });

    await tx.expireOpenCartConfirmations(cart.id);

    const tokenHash = createHash('sha256').update(randomBytes(32)).digest('hex');
    const expiresAt = new Date(Date.now() + config.confirmationTtlMs);

    const confirmation = await tx.createOrderConfirmation({
      userId,
      cartId: cart.id,
      tokenHash,
      quotedTotal: pricing.totalAmount,
      deliveryAddress,
      requiresHighValueConfirm: pricing.requiresHighValueConfirm,
      expiresAt,
    });

    const sanitized = sanitizeRestaurantDescription(restaurant.description);

    return {
      confirmationId: confirmation.id,
      status: confirmation.status,
      expiresAt: confirmation.expiresAt,
      requiresHighValueConfirm: confirmation.requiresHighValueConfirm,
      readyToPlace: false,
      deliveryAddress,
      deliveryCoordinates: deliveryCoords,
      pricing,
      eta,
      restaurant: {
        id: restaurant.id,
        name: restaurant.name,
        city: restaurant.city,
        cuisine: restaurant.cuisine,
        description: sanitized.safeDescription,
        descriptionSanitized: sanitized.injectionDetected,
      },
      items: lineItems.map((i) => ({
        dishId: i.dishId,
        dishName: i.dishName,
        unitPrice: i.unitPrice,
        quantity: i.quantity,
        lineTotal: i.unitPrice * i.quantity,
      })),
    };
  });

  await jobProducer.scheduleConfirmationExpiry(result.confirmationId, result.expiresAt);
  return result;
}

export async function confirmOrderPreview(
  repo: CommerceRepository,
  userId: string,
  confirmationId: string,
  input: { highValueConfirm: boolean },
) {
  return repo.withTransaction(async (tx) => {
    const confirmation = await tx.findOrderConfirmationById(confirmationId);
    if (!confirmation) {
      throw notFound('CONFIRMATION_NOT_FOUND', `Confirmation ${confirmationId} was not found`);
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
        await tx.updateOrderConfirmation(confirmation.id, { status: 'EXPIRED' });
      }
      throw conflict(
        'CONFIRMATION_EXPIRED',
        'Order confirmation has expired; request a new preview',
      );
    }

    const { cart, pricing } = await loadValidatedCartForCheckout(tx, userId);
    if (cart.id !== confirmation.cartId || pricing.totalAmount !== confirmation.quotedTotal) {
      await tx.updateOrderConfirmation(confirmation.id, { status: 'REJECTED' });
      throw conflict(
        'CART_CHANGED',
        'Cart items or server-computed total changed since preview; request a new preview',
      );
    }

    const now = new Date();

    if (confirmation.status === 'PENDING') {
      const updated = await tx.updateOrderConfirmation(confirmation.id, {
        status: 'CONFIRMED',
        confirmedAt: now,
      });

      return {
        confirmationId: updated.id,
        status: updated.status,
        expiresAt: updated.expiresAt,
        quotedTotal: updated.quotedTotal,
        requiresHighValueConfirm: updated.requiresHighValueConfirm,
        readyToPlace: !updated.requiresHighValueConfirm,
        nextStep: updated.requiresHighValueConfirm
          ? 'HIGH_VALUE_SECOND_CONFIRM_REQUIRED'
          : 'PLACE_ORDER',
      };
    }

    if (confirmation.status === 'CONFIRMED') {
      if (!confirmation.requiresHighValueConfirm) {
        return {
          confirmationId: confirmation.id,
          status: confirmation.status,
          expiresAt: confirmation.expiresAt,
          quotedTotal: confirmation.quotedTotal,
          requiresHighValueConfirm: false,
          readyToPlace: true,
          nextStep: 'PLACE_ORDER',
        };
      }

      if (!input.highValueConfirm) {
        throw conflict(
          'HIGH_VALUE_CONFIRMATION_REQUIRED',
          `Order total Rs.${confirmation.quotedTotal} exceeds Rs.2000; submit a second confirmation with highValueConfirm=true`,
          {
            confirmationId: confirmation.id,
            quotedTotal: confirmation.quotedTotal,
          },
        );
      }

      const updated = await tx.updateOrderConfirmation(confirmation.id, {
        status: 'HIGH_VALUE_CONFIRMED',
        highValueConfirmedAt: now,
      });

      return {
        confirmationId: updated.id,
        status: updated.status,
        expiresAt: updated.expiresAt,
        quotedTotal: updated.quotedTotal,
        requiresHighValueConfirm: true,
        readyToPlace: true,
        nextStep: 'PLACE_ORDER',
      };
    }

    return {
      confirmationId: confirmation.id,
      status: confirmation.status,
      expiresAt: confirmation.expiresAt,
      quotedTotal: confirmation.quotedTotal,
      requiresHighValueConfirm: confirmation.requiresHighValueConfirm,
      readyToPlace: true,
      nextStep: 'PLACE_ORDER',
    };
  });
}

export async function placeOrder(
  repo: CommerceRepository,
  userId: string,
  input: { confirmationId: string; allowBudgetOverride?: boolean },
  jobProducer: OrderJobProducer = NOOP_JOB_PRODUCER,
) {
  const placedOrder = await repo.withTransaction(async (tx) => {
    const confirmation = await tx.findOrderConfirmationById(input.confirmationId);
    if (!confirmation) {
      throw notFound(
        'CONFIRMATION_NOT_FOUND',
        `Confirmation ${input.confirmationId} was not found`,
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
        await tx.updateOrderConfirmation(confirmation.id, { status: 'EXPIRED' });
      }
      throw conflict(
        'CONFIRMATION_EXPIRED',
        'Order confirmation has expired; request a new preview',
      );
    }

    if (confirmation.status === 'PENDING') {
      throw conflict(
        'CONFIRMATION_REQUIRED',
        'Order preview must be explicitly confirmed before placing an order',
      );
    }

    if (confirmation.requiresHighValueConfirm && confirmation.status !== 'HIGH_VALUE_CONFIRMED') {
      throw conflict(
        'HIGH_VALUE_CONFIRMATION_REQUIRED',
        `Order total Rs.${confirmation.quotedTotal} exceeds Rs.2000 and requires a second high-value confirmation`,
      );
    }

    const { profile, cart, restaurant, lineItems, pricing } = await loadValidatedCartForCheckout(
      tx,
      userId,
    );

    if (
      !input.allowBudgetOverride &&
      profile.budget != null &&
      pricing.totalAmount > profile.budget
    ) {
      throw unprocessableEntity(
        'BUDGET_EXCEEDED',
        `Order total Rs.${pricing.totalAmount} exceeds your budget limit of Rs.${profile.budget}`,
        {
          totalAmount: pricing.totalAmount,
          budget: profile.budget,
        },
      );
    }

    if (cart.id !== confirmation.cartId || pricing.totalAmount !== confirmation.quotedTotal) {
      await tx.updateOrderConfirmation(confirmation.id, { status: 'REJECTED' });
      throw conflict(
        'CART_CHANGED',
        'Cart items or server-computed total changed since confirmation; preview again',
      );
    }

    const deliveryCoords = resolveDeliveryCoordinates({
      city: restaurant.city,
      profileLat:
        restaurant.city.toLowerCase() === profile.city.toLowerCase() ? profile.lat : undefined,
      profileLng:
        restaurant.city.toLowerCase() === profile.city.toLowerCase() ? profile.lng : undefined,
    });

    const eta = calculateDeliveryEta({
      restaurant: { lat: restaurant.lat, lng: restaurant.lng },
      delivery: deliveryCoords,
      prepMinutesList: lineItems.map((i) => i.prepMinutes),
    });

    const order = await tx.createOrder({
      userId,
      restaurantId: restaurant.id,
      cartId: cart.id,
      deliveryAddress: confirmation.deliveryAddress,
      deliveryLat: deliveryCoords.lat,
      deliveryLng: deliveryCoords.lng,
      totalAmount: pricing.totalAmount,
      etaMinutes: eta.etaMinutes,
      highValueConfirmed: confirmation.requiresHighValueConfirm,
      items: lineItems.map((i) => ({
        dishId: i.dishId,
        dishName: i.dishName,
        unitPrice: i.unitPrice,
        quantity: i.quantity,
      })),
    });

    await tx.updateOrderConfirmation(confirmation.id, {
      status: 'CONSUMED',
      orderId: order.id,
    });
    await tx.updateCart(cart.id, { status: 'CHECKED_OUT' });

    return serializeOrder(order);
  });

  await jobProducer.enqueueOrderLifecycle(placedOrder.id);
  return placedOrder;
}

export async function listOrders(repo: CommerceRepository, userId: string) {
  const orders = await repo.listOrdersByUserId(userId);
  return orders.map(serializeOrder);
}

export async function getOrderById(repo: CommerceRepository, userId: string, orderId: string) {
  const order = await repo.findOrderById(orderId);
  if (!order) {
    throw notFound('ORDER_NOT_FOUND', `Order ${orderId} was not found`);
  }
  if (order.userId !== userId) {
    throw forbidden('You do not own this order');
  }
  return serializeOrder(order);
}

export async function cancelOrder(repo: CommerceRepository, userId: string, orderId: string) {
  return repo.withTransaction(async (tx) => {
    const order = await tx.findOrderById(orderId);
    if (!order) {
      throw notFound('ORDER_NOT_FOUND', `Order ${orderId} was not found`);
    }
    if (order.userId !== userId) {
      throw forbidden('You do not own this order');
    }
    if (!CANCELLABLE_STATUSES.has(order.status)) {
      throw conflict(
        'ORDER_NOT_CANCELLABLE',
        `Order in status ${order.status} cannot be cancelled`,
        { status: order.status },
      );
    }

    const updated = await tx.updateOrderStatus(order.id, 'CANCELLED');
    return serializeOrder(updated);
  });
}

export async function advanceOrderStatus(
  repo: CommerceRepository,
  actorRole: UserRole,
  orderId: string,
  nextStatus: OrderStatus,
) {
  if (actorRole !== 'ADMIN' && actorRole !== 'SERVICE') {
    throw forbidden('Only kitchen/service operators may advance order status');
  }

  return repo.withTransaction(async (tx) => {
    const order = await tx.findOrderById(orderId);
    if (!order) {
      throw notFound('ORDER_NOT_FOUND', `Order ${orderId} was not found`);
    }

    const allowedNext = VALID_STATUS_TRANSITIONS[order.status];
    if (!allowedNext.includes(nextStatus)) {
      throw conflict(
        'INVALID_STATUS_TRANSITION',
        `Cannot transition order from ${order.status} to ${nextStatus}`,
        { currentStatus: order.status, nextStatus },
      );
    }

    const updated = await tx.updateOrderStatus(order.id, nextStatus);
    return serializeOrder(updated);
  });
}
