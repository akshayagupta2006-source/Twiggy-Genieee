import '@twiggy-genie/backend/env';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createPrismaCommerceRepository } from '@twiggy-genie/backend/db/commerce-repository';
import { prisma } from '@twiggy-genie/backend/db/prisma';
import { createBullMqJobProducer, NOOP_JOB_PRODUCER } from '@twiggy-genie/backend/queues/job-queue';
import { verifyAuthToken } from '@twiggy-genie/backend/services/auth-service';
import { createMcpHttpApp } from './http-app.js';
import { createTwiggyMcpServer } from './server.js';

function logStructured(
  level: 'info' | 'error',
  event: string,
  meta?: Record<string, unknown>,
): void {
  // Always write to stderr so stdio MCP transport on stdout is never corrupted
  console.error(
    JSON.stringify({
      ts: new Date().toISOString(),
      service: 'mcp-server',
      level,
      event,
      ...(meta ?? {}),
    }),
  );
}

async function main(): Promise<void> {
  const transportMode = process.env.MCP_TRANSPORT ?? 'stdio';
  const repository = createPrismaCommerceRepository(prisma);
  const jobProducer = process.env.REDIS_URL
    ? createBullMqJobProducer(process.env.REDIS_URL)
    : NOOP_JOB_PRODUCER;

  if (transportMode === 'http') {
    const port = Number(process.env.MCP_PORT ?? 4100);
    const host = process.env.MCP_HOST ?? '0.0.0.0';
    const allowedHosts = process.env.MCP_ALLOWED_HOSTS
      ? process.env.MCP_ALLOWED_HOSTS.split(',')
          .map((h) => h.trim())
          .filter(Boolean)
      : undefined;

    const { app, close } = createMcpHttpApp({
      repository,
      host,
      allowedHosts,
      jobProducer,
    });

    const httpServer = app.listen(port, host, () => {
      logStructured('info', 'mcp_http_listening', {
        host,
        port,
        endpoint: `http://${host}:${port}/mcp`,
      });
    });

    let shuttingDown = false;
    const shutdown = async (signal: string) => {
      if (shuttingDown) return;
      shuttingDown = true;
      logStructured('info', 'shutdown_initiated', { signal });

      const forceTimer = setTimeout(() => process.exit(1), 10_000);
      forceTimer.unref();

      await Promise.allSettled([close(), jobProducer.close(), prisma.$disconnect()]);
      httpServer.close(() => {
        logStructured('info', 'shutdown_complete', { signal });
        process.exit(0);
      });
    };

    process.on('SIGINT', () => void shutdown('SIGINT'));
    process.on('SIGTERM', () => void shutdown('SIGTERM'));
    return;
  }

  let fallbackUserId: string | undefined;
  const stdioToken = process.env.MCP_STDIO_USER_TOKEN?.trim();
  if (stdioToken) {
    fallbackUserId = verifyAuthToken(stdioToken).sub;
  }

  const server = createTwiggyMcpServer({
    repository,
    fallbackUserId,
    jobProducer,
  });

  const transport = new StdioServerTransport();
  await server.connect(transport);
  logStructured('info', 'mcp_stdio_connected');

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logStructured('info', 'shutdown_initiated', { signal });
    await Promise.allSettled([server.close(), jobProducer.close(), prisma.$disconnect()]);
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
