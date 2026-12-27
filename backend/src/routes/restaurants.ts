import { Router } from 'express';
import type { CommerceRepository } from '../db/commerce-repository.js';
import {
  MenuQuerySchema,
  RestaurantIdParamSchema,
  SearchRestaurantsQuerySchema,
} from '../domain/schemas.js';
import { getOptionalAuthUser, optionalAuth } from '../middleware/auth.js';
import { getRestaurantMenu, searchRestaurants } from '../services/catalog-service.js';

export function createRestaurantsRouter(repo: CommerceRepository): Router {
  const router = Router();

  router.get('/', optionalAuth, async (req, res) => {
    const query = SearchRestaurantsQuerySchema.parse(req.query);
    const authUser = getOptionalAuthUser(res);
    const result = await searchRestaurants(repo, query, authUser?.sub);
    res.status(200).json(result);
  });

  router.get('/:restaurantId/menu', optionalAuth, async (req, res) => {
    const { restaurantId } = RestaurantIdParamSchema.parse(req.params);
    const query = MenuQuerySchema.parse(req.query);
    const authUser = getOptionalAuthUser(res);
    const result = await getRestaurantMenu(repo, restaurantId, query, authUser?.sub);
    res.status(200).json(result);
  });

  return router;
}
