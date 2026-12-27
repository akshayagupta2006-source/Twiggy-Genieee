import type { CommerceRepository } from '@twiggy-genie/backend/db/commerce-repository';
import {
  AdvanceOrderStageJobSchema,
  ExpireConfirmationJobSchema,
  MaintenanceSweepJobSchema,
} from '@twiggy-genie/backend/queues/job-queue';
import { advanceOrderStatus } from '@twiggy-genie/backend/services/order-service';

const STAGE_RANK: Readonly<Record<string, number>> = {
  PLACED: 0,
  CONFIRMED: 1,
  PREPARING: 2,
  OUT_FOR_DELIVERY: 3,
  DELIVERED: 4,
};

export interface LifecycleProcessResult {
  action: 'advanced' | 'skipped_terminal' | 'skipped_already_progressed' | 'not_found';
  orderId: string;
  status?: string;
}

export async function processOrderLifecycleJob(
  repository: CommerceRepository,
  rawPayload: unknown,
): Promise<LifecycleProcessResult> {
  const { orderId, nextStatus } = AdvanceOrderStageJobSchema.parse(rawPayload);
  const order = await repository.findOrderById(orderId);
  if (!order) {
    return { action: 'not_found', orderId };
  }

  if (order.status === 'CANCELLED' || order.status === 'DELIVERED') {
    return { action: 'skipped_terminal', orderId, status: order.status };
  }

  const currentRank = STAGE_RANK[order.status] ?? -1;
  const targetRank = STAGE_RANK[nextStatus] ?? -1;
  if (currentRank >= targetRank) {
    return { action: 'skipped_already_progressed', orderId, status: order.status };
  }

  const updated = await advanceOrderStatus(repository, 'SERVICE', orderId, nextStatus);
  return {
    action: 'advanced',
    orderId,
    status: updated.status,
  };
}

export interface MaintenanceProcessResult {
  expiredConfirmations: number;
  abandonedCarts: number;
}

export async function processMaintenanceJob(
  repository: CommerceRepository,
  jobName: string,
  rawPayload: unknown,
): Promise<MaintenanceProcessResult> {
  const now = new Date();

  if (jobName === 'expire-confirmation') {
    const { confirmationId } = ExpireConfirmationJobSchema.parse(rawPayload);
    const conf = await repository.findOrderConfirmationById(confirmationId);
    if (
      conf &&
      (conf.status === 'PENDING' ||
        conf.status === 'CONFIRMED' ||
        conf.status === 'HIGH_VALUE_CONFIRMED') &&
      conf.expiresAt.getTime() <= now.getTime()
    ) {
      await repository.updateOrderConfirmation(confirmationId, { status: 'EXPIRED' });
      return { expiredConfirmations: 1, abandonedCarts: 0 };
    }
    return { expiredConfirmations: 0, abandonedCarts: 0 };
  }

  const { staleCartHours } = MaintenanceSweepJobSchema.parse(rawPayload ?? {});
  const cutoff = new Date(now.getTime() - staleCartHours * 60 * 60 * 1000);
  const [expiredConfirmations, abandonedCarts] = await Promise.all([
    repository.expireStaleConfirmations(now),
    repository.abandonStaleCarts(cutoff),
  ]);

  return { expiredConfirmations, abandonedCarts };
}
