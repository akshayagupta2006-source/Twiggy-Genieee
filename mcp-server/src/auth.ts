import { InvalidTokenError } from '@modelcontextprotocol/sdk/server/auth/errors.js';
import type { OAuthTokenVerifier } from '@modelcontextprotocol/sdk/server/auth/provider.js';
import type { AuthInfo } from '@modelcontextprotocol/sdk/server/auth/types.js';
import type { CommerceRepository } from '@twiggy-genie/backend/db/commerce-repository';
import { AppError, unauthorized } from '@twiggy-genie/backend/errors';
import { verifyAuthToken } from '@twiggy-genie/backend/services/auth-service';

export function createUserTokenVerifier(repository: CommerceRepository): OAuthTokenVerifier {
  return {
    async verifyAccessToken(token: string): Promise<AuthInfo> {
      let payload;
      try {
        payload = verifyAuthToken(token);
      } catch (err) {
        if (err instanceof AppError) {
          throw new InvalidTokenError(err.message);
        }
        throw new InvalidTokenError('Invalid or expired authentication token');
      }

      if (typeof payload.exp !== 'number' || Number.isNaN(payload.exp)) {
        throw new InvalidTokenError('Authentication token is missing expiration');
      }

      const user = await repository.findUserById(payload.sub);
      if (!user) {
        throw new InvalidTokenError('Token subject does not map to an active user');
      }

      return {
        token,
        clientId: user.id,
        scopes: ['commerce'],
        expiresAt: payload.exp,
        extra: {
          userId: user.id,
          email: user.email,
          role: user.role,
        },
      };
    },
  };
}

export function resolveMcpUserId(authInfo?: AuthInfo, fallbackUserId?: string): string {
  const extraUserId =
    authInfo?.extra && typeof authInfo.extra.userId === 'string'
      ? authInfo.extra.userId
      : undefined;
  const resolved = extraUserId ?? authInfo?.clientId ?? fallbackUserId;
  if (!resolved) {
    throw unauthorized('Missing per-user Bearer authentication context');
  }
  return resolved;
}
