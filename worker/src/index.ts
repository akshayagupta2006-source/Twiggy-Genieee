import '@twiggy-genie/backend/env';
import { createPrismaCommerceRepository } from '@twiggy-genie/backend/db/commerce-repository';
import { prisma } from '@twiggy-genie/backend/db/prisma';
import { MAINTENANCE_QUEUE, ORDER_LIFECYCLE_QUEUE } from '@twiggy-genie/backend/queues/job-queue';
import { Queue, Worker } from 'bullmq';
import { Redis } from 'ioredis';
import { processMaintenanceJob, processOrderLifecycleJob } from './processors.js';

const redisUrl = process.env.REDIS_URL ?? 'redis://localhost:6379';
const concurrency = Number(process.env.WORKER_CONCURRENCY ?? 5);

function logStructured(
  level: 'info' | 'error',
  event: string,
  meta?: Record<string, unknown>,
): void {
  const line = JSON.stringify({
    ts: new Date().toISOString(),
    service: 'worker',
    level,
    event,
    ...(meta ?? {}),
  });
  if (level === 'error') {
    console.error(line);
  } else {
    console.log(line);
  }
}

export function createRedisConnection(): Redis {
  return new Redis(redisUrl, {
    maxRetriesPerRequest: null,
    lazyConnect: true,
  });
}

async function main(): Promise<void> {
  const connection = createRedisConnection();
  await connection.connect();

  const repository = createPrismaCommerceRepository(prisma);
  const maintenanceQueue = new Queue(MAINTENANCE_QUEUE, { connection });

  await maintenanceQueue.upsertJobScheduler(
    'periodic-maintenance-sweep',
    { every: 60_000 },
    {
      name: 'maintenance-sweep',
      data: { staleCartHours: 24 },
    },
  );

  const lifecycleWorker = new Worker(
    ORDER_LIFECYCLE_QUEUE,
    async (job) => processOrderLifecycleJob(repository, job.data),
    { connection, concurrency },
  );

  const maintenanceWorker = new Worker(
    MAINTENANCE_QUEUE,
    async (job) => processMaintenanceJob(repository, job.name, job.data),
    { connection, concurrency: 2 },
  );

  lifecycleWorker.on('failed', (job, err) => {
    logStructured('error', 'lifecycle_job_failed', {
      jobId: job?.id ?? 'unknown',
      error: err.message,
    });
  });

  maintenanceWorker.on('failed', (job, err) => {
    logStructured('error', 'maintenance_job_failed', {
      jobId: job?.id ?? 'unknown',
      error: err.message,
    });
  });

  logStructured('info', 'worker_ready', {
    queues: [ORDER_LIFECYCLE_QUEUE, MAINTENANCE_QUEUE],
    concurrency,
  });

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logStructured('info', 'shutdown_initiated', { signal });

    const forceTimer = setTimeout(() => process.exit(1), 10_000);
    forceTimer.unref();

    await Promise.allSettled([
      lifecycleWorker.close(),
      maintenanceWorker.close(),
      maintenanceQueue.close(),
    ]);
    await connection.quit().catch(() => undefined);
    await prisma.$disconnect();
    logStructured('info', 'shutdown_complete', { signal });
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  logStructured('error', 'startup_error', {
    error: err instanceof Error ? err.message : String(err),
  });
  process.exit(1);
});
