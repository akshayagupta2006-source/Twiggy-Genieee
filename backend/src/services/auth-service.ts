import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import type { UserRole } from '@prisma/client';
import jwt from 'jsonwebtoken';
import { getBackendConfig } from '../config.js';
import type { CommerceRepository, UserWithProfile } from '../db/commerce-repository.js';
import { resolveCityCoordinates } from '../domain/eta-pricing.js';
import { conflict, notFound, unauthorized } from '../errors.js';

export interface AuthTokenPayload {
  sub: string;
  email: string;
  role: UserRole;
  exp?: number;
}

export interface SafeUserResponse {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  createdAt: Date;
  profile: UserWithProfile['profile'];
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) {
    return false;
  }
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) {
    return false;
  }
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const actualBuf = scryptSync(password, salt, 64);
  if (expectedBuf.length !== actualBuf.length) {
    return false;
  }
  return timingSafeEqual(expectedBuf, actualBuf);
}

export function signAuthToken(user: Pick<UserWithProfile, 'id' | 'email' | 'role'>): string {
  const config = getBackendConfig();
  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
      role: user.role,
    },
    config.jwtSecret,
    { expiresIn: config.jwtExpiresIn as jwt.SignOptions['expiresIn'] },
  );
}

export function verifyAuthToken(token: string): AuthTokenPayload {
  const config = getBackendConfig();
  try {
    const decoded = jwt.verify(token, config.jwtSecret);
    if (
      typeof decoded !== 'object' ||
      decoded === null ||
      typeof decoded.sub !== 'string' ||
      typeof (decoded as Record<string, unknown>).email !== 'string' ||
      typeof (decoded as Record<string, unknown>).role !== 'string'
    ) {
      throw unauthorized('Invalid authentication token');
    }
    return {
      sub: decoded.sub,
      email: (decoded as Record<string, unknown>).email as string,
      role: (decoded as Record<string, unknown>).role as UserRole,
      ...(typeof decoded.exp === 'number' ? { exp: decoded.exp } : {}),
    };
  } catch {
    throw unauthorized('Invalid or expired authentication token');
  }
}

export function toSafeUser(user: UserWithProfile): SafeUserResponse {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    createdAt: user.createdAt,
    profile: user.profile,
  };
}

export async function registerUser(
  repo: CommerceRepository,
  input: {
    email: string;
    password: string;
    name: string;
    city: string;
    diet: 'veg' | 'jain' | 'eggetarian' | 'nonveg';
    allergens: Array<'gluten' | 'tree_nut' | 'peanut' | 'soy' | 'dairy' | 'egg' | 'shellfish'>;
    defaultAddress?: string;
    lat?: number;
    lng?: number;
    budget?: number | null;
  },
): Promise<{ token: string; user: SafeUserResponse }> {
  const normalizedEmail = input.email.toLowerCase();
  const existing = await repo.findUserByEmail(normalizedEmail);
  if (existing) {
    throw conflict('EMAIL_EXISTS', 'An account with this email already exists');
  }

  const fallbackCoords = resolveCityCoordinates(input.city);
  const created = await repo.createUserWithProfile({
    email: normalizedEmail,
    passwordHash: hashPassword(input.password),
    name: input.name,
    role: 'CUSTOMER',
    diet: input.diet,
    allergens: input.allergens,
    city: input.city,
    defaultAddress: input.defaultAddress ?? null,
    lat: input.lat ?? fallbackCoords.lat,
    lng: input.lng ?? fallbackCoords.lng,
    budget: input.budget ?? null,
  });

  return {
    token: signAuthToken(created),
    user: toSafeUser(created),
  };
}

export async function loginUser(
  repo: CommerceRepository,
  input: { email: string; password: string },
): Promise<{ token: string; user: SafeUserResponse }> {
  const normalizedEmail = input.email.toLowerCase();
  const user = await repo.findUserByEmail(normalizedEmail);
  if (!user || !verifyPassword(input.password, user.passwordHash)) {
    throw unauthorized('Invalid email or password');
  }

  return {
    token: signAuthToken(user),
    user: toSafeUser(user),
  };
}

export async function getUserProfile(
  repo: CommerceRepository,
  userId: string,
): Promise<SafeUserResponse> {
  const user = await repo.findUserById(userId);
  if (!user) {
    throw notFound('USER_NOT_FOUND', 'Authenticated user record not found');
  }
  return toSafeUser(user);
}

export async function updateUserProfile(
  repo: CommerceRepository,
  userId: string,
  input: {
    diet?: 'veg' | 'jain' | 'eggetarian' | 'nonveg';
    allergens?: Array<'gluten' | 'tree_nut' | 'peanut' | 'soy' | 'dairy' | 'egg' | 'shellfish'>;
    city?: string;
    defaultAddress?: string | null;
    lat?: number | null;
    lng?: number | null;
    budget?: number | null;
  },
): Promise<SafeUserResponse> {
  const user = await repo.findUserById(userId);
  if (!user || !user.profile) {
    throw notFound('PROFILE_NOT_FOUND', 'User profile not found');
  }

  let lat = input.lat;
  let lng = input.lng;
  if (input.city !== undefined && input.lat === undefined && input.lng === undefined) {
    const cityCoords = resolveCityCoordinates(input.city);
    lat = cityCoords.lat;
    lng = cityCoords.lng;
  }

  await repo.updateUserProfile(userId, {
    ...input,
    ...(lat !== undefined ? { lat } : {}),
    ...(lng !== undefined ? { lng } : {}),
  });

  const updated = await repo.findUserById(userId);
  if (!updated) {
    throw notFound('USER_NOT_FOUND', 'User not found after update');
  }
  return toSafeUser(updated);
}
