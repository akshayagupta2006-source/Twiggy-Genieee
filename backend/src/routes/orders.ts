import { Router } from 'express';
import type { CommerceRepository } from '../db/commerce-repository.js';
import {
  ConfirmationIdParamSchema,
  ConfirmOrderPreviewSchema,
  OrderIdParamSchema,
  OrderPreviewSchema,
  PlaceOrderSchema,
  UpdateOrderStatusSchema,
} from '../domain/schemas.js';
import { requireAuth, requireAuthUser } from '../middleware/auth.js';
import { NOOP_JOB_PRODUCER, type OrderJobProducer } from '../queues/job-queue.js';
import {
  advanceOrderStatus,
  cancelOrder,
  confirmOrderPreview,
  getOrderById,
  listOrders,
  placeOrder,
  previewOrder,
} from '../services/order-service.js';

export function createOrdersRouter(
  repo: CommerceRepository,
  jobProducer: OrderJobProducer = NOOP_JOB_PRODUCER,
): Router {
  const router = Router();

  router.use(requireAuth);

  router.post('/preview', async (req, res) => {
    const authUser = requireAuthUser(res);
    const input = OrderPreviewSchema.parse(req.body ?? {});
    const preview = await previewOrder(repo, authUser.sub, input, jobProducer);
    res.status(201).json({ preview });
  });

  router.post('/confirmations/:confirmationId/confirm', async (req, res) => {
    const authUser = requireAuthUser(res);
    const { confirmationId } = ConfirmationIdParamSchema.parse(req.params);
    const input = ConfirmOrderPreviewSchema.parse(req.body ?? {});
    const confirmation = await confirmOrderPreview(repo, authUser.sub, confirmationId, input);
    res.status(200).json({ confirmation });
  });

  router.post('/', async (req, res) => {
    const authUser = requireAuthUser(res);
    const input = PlaceOrderSchema.parse(req.body);
    const order = await placeOrder(repo, authUser.sub, input, jobProducer);
    res.status(201).json({ order });
  });

  router.get('/', async (_req, res) => {
    const authUser = requireAuthUser(res);
    const orders = await listOrders(repo, authUser.sub);
    res.status(200).json({ orders });
  });

  router.get('/:orderId', async (req, res) => {
    const authUser = requireAuthUser(res);
    const { orderId } = OrderIdParamSchema.parse(req.params);
    const order = await getOrderById(repo, authUser.sub, orderId);
    res.status(200).json({ order });
  });

  router.post('/:orderId/cancel', async (req, res) => {
    const authUser = requireAuthUser(res);
    const { orderId } = OrderIdParamSchema.parse(req.params);
    const order = await cancelOrder(repo, authUser.sub, orderId);
    res.status(200).json({ order });
  });

  router.patch('/:orderId/status', async (req, res) => {
    const authUser = requireAuthUser(res);
    const { orderId } = OrderIdParamSchema.parse(req.params);
    const { status } = UpdateOrderStatusSchema.parse(req.body);
    const order = await advanceOrderStatus(repo, authUser.role, orderId, status);
    res.status(200).json({ order });
  });

  return router;
}
