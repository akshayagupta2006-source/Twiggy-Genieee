import { Router } from 'express';
import type { CommerceRepository } from '../db/commerce-repository.js';
import { AddCartItemSchema, CartItemParamSchema, UpdateCartItemSchema } from '../domain/schemas.js';
import { requireAuth, requireAuthUser } from '../middleware/auth.js';
import {
  addCartItem,
  clearCart,
  getCart,
  removeCartItem,
  updateCartItem,
} from '../services/cart-service.js';

export function createCartRouter(repo: CommerceRepository): Router {
  const router = Router();

  router.use(requireAuth);

  router.get('/', async (_req, res) => {
    const authUser = requireAuthUser(res);
    const cart = await getCart(repo, authUser.sub);
    res.status(200).json({ cart });
  });

  router.post('/items', async (req, res) => {
    const authUser = requireAuthUser(res);
    const input = AddCartItemSchema.parse(req.body);
    const cart = await addCartItem(repo, authUser.sub, input);
    res.status(200).json({ cart });
  });

  router.patch('/items/:itemId', async (req, res) => {
    const authUser = requireAuthUser(res);
    const { itemId } = CartItemParamSchema.parse(req.params);
    const input = UpdateCartItemSchema.parse(req.body);
    const cart = await updateCartItem(repo, authUser.sub, itemId, input);
    res.status(200).json({ cart });
  });

  router.delete('/items/:itemId', async (req, res) => {
    const authUser = requireAuthUser(res);
    const { itemId } = CartItemParamSchema.parse(req.params);
    const cart = await removeCartItem(repo, authUser.sub, itemId);
    res.status(200).json({ cart });
  });

  router.delete('/', async (_req, res) => {
    const authUser = requireAuthUser(res);
    const cart = await clearCart(repo, authUser.sub);
    res.status(200).json({ cart });
  });

  return router;
}
