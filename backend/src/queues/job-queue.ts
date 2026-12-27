import type { OrderStatus } from '@prisma/client';
import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import { z } from 'zod';

export const ORDER_LIFECYCLE_QUEUE = 'twiggy-order-lifecycle';
export const MAINTENANCE_QUEUE = 'twiggy-maintenance';

export const AdvanceOrderStageJobSchema = z.object({
  orderId: z.string().min(1),
  nextStatus: z.enum(['CONFIRMED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED']),
});

export const ExpireConfirmationJobSchema = z.object({
  confirmationId: z.string().min(1),
});

export const MaintenanceSweepJobSchema = z.object({
  staleCartHours: z.number().int().positive().default(24),
});

export type AdvanceOrderStageJob = z.infer<typeof AdvanceOrderStageJobSchema>;
export type ExpireConfirmationJob = z.infer<typeof ExpireConfirmationJobSchema>;
export type MaintenanceSweepJob = z.infer<typeof MaintenanceSweepJobSchema>;

export interface OrderStageSchedule {
  nextStatus: OrderStatus;
  delayMs: number;
}

export const DEFAULT_ORDER_STAGE_SCHEDULE: readonly OrderStageSchedule[] = [
  { nextStatus: 'CONFIRMED', delayMs: 15_000 },
  { nextStatus: 'PREPARING', delayMs: 45_000 },
  { nextStatus: 'OUT_FOR_DELIVERY', delayMs: 120_000 },
  { nextStatus: 'DELIVERED', delayMs: 240_000 },
];

export interface OrderJobProducer {
  enqueueOrderLifecycle(orderId: string): Promise<void>;
  scheduleConfirmationExpiry(confirmationId: string, expiresAt: Date): Promise<void>;
  close(): Promise<void>;
}

export const NOOP_JOB_PRODUCER: OrderJobProducer = {
  async enqueueOrderLifecycle() {
    // No-op when queue is disabled
  },
  async scheduleConfirmationExpiry() {
    // No-op when queue is disabled
  },
  async close() {
    // No-op
  },
};

export function createBullMqJobProducer(redisUrl: string): OrderJobProducer {
  const connection = new Redis(redisUrl, {
    maxRetriesPerRequest: null,
    lazyConnect: true,
    enableOfflineQueue: false,
    retryStrategy: () => null,
  });

  connection.on('error', (err) => {
    console.warn('[queue] Redis connection warning:', err.message);
  });

  const lifecycleQueue = new Queue<AdvanceOrderStageJob>(ORDER_LIFECYCLE_QUEUE, {
    connection,
    defaultJobOptions: {
      removeOnComplete: 500,
      removeOnFail: 200,
      attempts: 3,
      backoff: { type: 'exponential', delay: 2000 },
    },
  });

  const maintenanceQueue = new Queue<ExpireConfirmationJob>(MAINTENANCE_QUEUE, {
    connection,
    defaultJobOptions: {
      removeOnComplete: 500,
      removeOnFail: 200,
      attempts: 2,
    },
  });

  let connectionAttempted = false;

  async function ensureConnected(): Promise<boolean> {
    if (connection.status === 'ready') {
      return true;
    }
    if (connectionAttempted && connection.status !== 'connecting') {
      return false;
    }
    connectionAttempted = true;
    try {
      await connection.connect();
      return true;
    } catch {
      return false;
    }
  }

  return {
    async enqueueOrderLifecycle(orderId) {
      try {
        if (!(await ensureConnected())) {
          return;
        }
        await Promise.all(
          DEFAULT_ORDER_STAGE_SCHEDULE.map((stage) =>
            lifecycleQueue.add(
              'advance-order-stage',
              {
                orderId,
                nextStatus: stage.nextStatus as AdvanceOrderStageJob['nextStatus'],
              },
              {
                delay: stage.delayMs,
                jobId: `order:${orderId}:${stage.nextStatus}`,
              },
            ),
          ),
        );
      } catch (err) {
        console.warn('[queue] failed to enqueue order lifecycle jobs:', err);
      }
    },

    async scheduleConfirmationExpiry(confirmationId, expiresAt) {
      try {
        if (!(await ensureConnected())) {
          return;
        }
        const delayMs = Math.max(1000, expiresAt.getTime() - Date.now() + 500);
        await maintenanceQueue.add(
          'expire-confirmation',
          { confirmationId },
          {
            delay: delayMs,
            jobId: `expire-conf:${confirmationId}`,
          },
        );
      } catch (err) {
        console.warn('[queue] failed to schedule confirmation expiry:', err);
      }
    },

    async close() {
      await Promise.allSettled([lifecycleQueue.close(), maintenanceQueue.close()]);
      if (connection.status === 'ready' || connection.status === 'connecting') {
        await connection.quit().catch(() => undefined);
      }
    },
  };
}
