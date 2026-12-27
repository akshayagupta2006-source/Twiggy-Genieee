import { Router } from 'express';
import type { CommerceRepository } from '../db/commerce-repository.js';
import { LoginSchema, RegisterSchema, UpdateProfileSchema } from '../domain/schemas.js';
import { requireAuth, requireAuthUser } from '../middleware/auth.js';
import {
  getUserProfile,
  loginUser,
  registerUser,
  updateUserProfile,
} from '../services/auth-service.js';

export function createAuthRouter(repo: CommerceRepository): Router {
  const router = Router();

  router.post('/auth/register', async (req, res) => {
    const input = RegisterSchema.parse(req.body);
    const result = await registerUser(repo, input);
    res.status(201).json(result);
  });

  router.post('/auth/login', async (req, res) => {
    const input = LoginSchema.parse(req.body);
    const result = await loginUser(repo, input);
    res.status(200).json(result);
  });

  router.get('/me', requireAuth, async (_req, res) => {
    const authUser = requireAuthUser(res);
    const user = await getUserProfile(repo, authUser.sub);
    res.status(200).json({ user });
  });

  router.patch('/me/profile', requireAuth, async (req, res) => {
    const authUser = requireAuthUser(res);
    const input = UpdateProfileSchema.parse(req.body);
    const user = await updateUserProfile(repo, authUser.sub, input);
    res.status(200).json({ user });
  });

  return router;
}
