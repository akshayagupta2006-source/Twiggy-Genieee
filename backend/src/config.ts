export interface BackendConfig {
  port: number;
  corsOrigin: string;
  jwtSecret: string;
  jwtExpiresIn: string;
  confirmationTtlMs: number;
  geminiApiKey: string;
  geminiModel: string;
  mcpServerUrl: string;
  redisUrl: string;
  agentMaxToolRounds: number;
}

const DEFAULT_DEV_JWT_SECRET = 'twiggy-genie-dev-only-jwt-secret-change-in-production';

export function getBackendConfig(): BackendConfig {
  const nodeEnv = process.env.NODE_ENV ?? 'development';
  const configuredSecret = process.env.JWT_SECRET?.trim();

  if (
    nodeEnv === 'production' &&
    (!configuredSecret ||
      configuredSecret.length < 32 ||
      configuredSecret.startsWith('replace_with_'))
  ) {
    throw new Error('JWT_SECRET must be configured with at least 32 characters in production');
  }

  return {
    port: Number(process.env.BACKEND_PORT ?? 4000),
    corsOrigin: process.env.CORS_ORIGIN ?? 'http://localhost:5173',
    jwtSecret:
      configuredSecret && configuredSecret.length > 0 ? configuredSecret : DEFAULT_DEV_JWT_SECRET,
    jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? '24h',
    confirmationTtlMs: Number(process.env.CONFIRMATION_TTL_MS ?? 10 * 60 * 1000),
    geminiApiKey: process.env.GEMINI_API_KEY?.trim() ?? '',
    geminiModel: process.env.GEMINI_MODEL?.trim() || 'gemini-2.5-flash',
    mcpServerUrl: (process.env.MCP_SERVER_URL?.trim() || 'http://127.0.0.1:4100').replace(
      /\/+$/,
      '',
    ),
    redisUrl: process.env.REDIS_URL?.trim() || 'redis://127.0.0.1:6379',
    agentMaxToolRounds: Number(process.env.AGENT_MAX_TOOL_ROUNDS ?? 8),
  };
}
