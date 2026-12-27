import type { NextFunction, Request, Response } from 'express';
import { unauthorized } from '../errors.js';
import { verifyAuthToken, type AuthTokenPayload } from '../services/auth-service.js';

const AUTH_LOCALS_KEY = 'authUser';

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header) {
    return null;
  }
  const [scheme, token] = header.split(' ');
  if (!scheme || scheme.toLowerCase() !== 'bearer' || !token) {
    return null;
  }
  return token.trim();
}

export function setAuthUser(res: Response, user: AuthTokenPayload): void {
  res.locals[AUTH_LOCALS_KEY] = user;
}

export function getOptionalAuthUser(res: Response): AuthTokenPayload | undefined {
  return res.locals[AUTH_LOCALS_KEY] as AuthTokenPayload | undefined;
}

export function requireAuthUser(res: Response): AuthTokenPayload {
  const user = getOptionalAuthUser(res);
  if (!user) {
    throw unauthorized();
  }
  return user;
}

export function optionalAuth(req: Request, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!token) {
    next();
    return;
  }
  const payload = verifyAuthToken(token);
  setAuthUser(res, payload);
  next();
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!token) {
    throw unauthorized('Missing Bearer authentication token');
  }
  const payload = verifyAuthToken(token);
  setAuthUser(res, payload);
  next();
}
