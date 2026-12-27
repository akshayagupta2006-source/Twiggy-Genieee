import './env.js';
import { createApp } from './app.js';
import { getBackendConfig } from './config.js';
import { prisma } from './db/prisma.js';
import { createBullMqJobProducer, NOOP_JOB_PRODUCER } from './queues/job-queue.js';

function logStructured(
  level: 'info' | 'error',
  event: string,
  meta?: Record<string, unknown>,
): void {
  const entry = {
    ts: new Date().toISOString(),
    service: 'backend',
    level,
    event,
    ...(meta ?? {}),
  };
  const line = JSON.stringify(entry);
  if (level === 'error') {
    console.error(line);
  } else {
    console.log(line);
  }
}

const config = getBackendConfig();
const jobProducer = process.env.REDIS_URL
  ? createBullMqJobProducer(config.redisUrl)
  : NOOP_JOB_PRODUCER;
const app = createApp({ jobProducer });

const server = app.listen(config.port, () => {
  logStructured('info', 'server_listening', {
    port: config.port,
    redisEnabled: Boolean(process.env.REDIS_URL),
    mcpServerUrl: config.mcpServerUrl,
  });
});

let shuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  logStructured('info', 'shutdown_initiated', { signal });

  const forceTimer = setTimeout(() => {
    logStructured('error', 'shutdown_timeout_forced_exit', { timeoutMs: 10_000 });
    process.exit(1);
  }, 10_000);
  forceTimer.unref();

  server.close(async () => {
    await Promise.allSettled([jobProducer.close(), prisma.$disconnect()]);
    logStructured('info', 'shutdown_complete', { signal });
    process.exit(0);
  });
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
