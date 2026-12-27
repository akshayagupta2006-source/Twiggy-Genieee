import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import type { GenieAgentDependencies } from './agent/genie-agent.js';
import { getBackendConfig } from './config.js';
import {
  createPrismaCommerceRepository,
  type CommerceRepository,
} from './db/commerce-repository.js';
import { prisma } from './db/prisma.js';
import { errorMiddleware, notFound } from './errors.js';
import { NOOP_JOB_PRODUCER, type OrderJobProducer } from './queues/job-queue.js';
import { createAgentRouter } from './routes/agent.js';
import { createAuthRouter } from './routes/auth.js';
import { createCartRouter } from './routes/cart.js';
import { createOrdersRouter } from './routes/orders.js';
import { createRestaurantsRouter } from './routes/restaurants.js';

export interface CreateAppOptions {
  repository?: CommerceRepository;
  jobProducer?: OrderJobProducer;
  agentDeps?: GenieAgentDependencies;
}

export function createApp(options: CreateAppOptions = {}): Express {
  const app = express();
  const config = getBackendConfig();
  const repository = options.repository ?? createPrismaCommerceRepository(prisma);
  const jobProducer = options.jobProducer ?? NOOP_JOB_PRODUCER;

  app.use(helmet());
  app.use(cors({ origin: config.corsOrigin, credentials: true }));
  app.use(express.json({ limit: '256kb' }));

  app.get('/health', (_req, res) => {
    res.status(200).json({
      status: 'ok',
      service: 'backend',
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/health/ready', async (_req, res) => {
    try {
      await repository.findRestaurantWithDishes('R001');
      res.status(200).json({
        status: 'ready',
        service: 'backend',
        database: 'connected',
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      res.status(503).json({
        status: 'not_ready',
        service: 'backend',
        database: 'disconnected',
        error: err instanceof Error ? err.message : 'Database readiness check failed',
        timestamp: new Date().toISOString(),
      });
    }
  });

  app.use('/api', createAuthRouter(repository));
  app.use('/api/restaurants', createRestaurantsRouter(repository));
  app.use('/api/cart', createCartRouter(repository));
  app.use('/api/orders', createOrdersRouter(repository, jobProducer));
  app.use('/api/agent', createAgentRouter(repository, options.agentDeps));

  app.use((_req, _res, next) => {
    next(notFound('ROUTE_NOT_FOUND', 'Endpoint not found'));
  });

  app.use(errorMiddleware);

  return app;
}
