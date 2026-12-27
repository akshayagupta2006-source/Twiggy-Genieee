import { randomUUID } from 'node:crypto';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { requireBearerAuth } from '@modelcontextprotocol/sdk/server/auth/middleware/bearerAuth.js';
import { createMcpExpressApp } from '@modelcontextprotocol/sdk/server/express.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { isInitializeRequest } from '@modelcontextprotocol/sdk/types.js';
import type { CommerceRepository } from '@twiggy-genie/backend/db/commerce-repository';
import { NOOP_JOB_PRODUCER, type OrderJobProducer } from '@twiggy-genie/backend/queues/job-queue';
import type { Express, NextFunction, Request, Response } from 'express';
import { createUserTokenVerifier } from './auth.js';
import { createTwiggyMcpServer } from './server.js';
import type { ToolTraceEvent } from './tracer.js';

interface ActiveSession {
  server: McpServer;
  transport: StreamableHTTPServerTransport;
  userId: string;
}

export interface CreateMcpHttpAppOptions {
  repository: CommerceRepository;
  host?: string;
  allowedHosts?: string[];
  jobProducer?: OrderJobProducer;
  onTrace?: (event: ToolTraceEvent) => void;
}

export interface McpHttpAppInstance {
  app: Express;
  close: () => Promise<void>;
  getActiveSessionCount: () => number;
}

function sendJsonRpcError(res: Response, statusCode: number, code: number, message: string): void {
  res.status(statusCode).json({
    jsonrpc: '2.0',
    error: { code, message },
    id: null,
  });
}

function readSessionIdHeader(req: Request): string | undefined {
  const raw = req.headers['mcp-session-id'];
  if (typeof raw === 'string' && raw.trim().length > 0) {
    return raw.trim();
  }
  return undefined;
}

export function createMcpHttpApp(options: CreateMcpHttpAppOptions): McpHttpAppInstance {
  const {
    repository,
    host = '127.0.0.1',
    allowedHosts,
    jobProducer = NOOP_JOB_PRODUCER,
    onTrace,
  } = options;
  const app = createMcpExpressApp({ host, allowedHosts });
  const sessions = new Map<string, ActiveSession>();

  app.get('/health', (_req, res) => {
    res.status(200).json({
      status: 'ok',
      service: 'mcp-server',
      mode: 'http',
      activeSessions: sessions.size,
    });
  });

  const bearerAuth = requireBearerAuth({
    verifier: createUserTokenVerifier(repository),
  });

  app.post('/mcp', bearerAuth, async (req, res) => {
    const userId = req.auth?.clientId;
    if (!userId) {
      sendJsonRpcError(res, 401, -32001, 'Unauthorized');
      return;
    }

    const sessionId = readSessionIdHeader(req);

    if (sessionId) {
      const existing = sessions.get(sessionId);
      if (!existing) {
        sendJsonRpcError(res, 404, -32001, 'Session not found');
        return;
      }
      if (existing.userId !== userId) {
        sendJsonRpcError(res, 403, -32003, 'Forbidden: session belongs to another user');
        return;
      }
      await existing.transport.handleRequest(req, res, req.body);
      return;
    }

    if (!isInitializeRequest(req.body)) {
      sendJsonRpcError(res, 400, -32600, 'Bad Request: No valid session ID provided');
      return;
    }

    const server = createTwiggyMcpServer({
      repository,
      jobProducer,
      onTrace,
    });

    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => randomUUID(),
      onsessioninitialized: (initializedSessionId) => {
        sessions.set(initializedSessionId, {
          server,
          transport,
          userId,
        });
      },
    });

    transport.onclose = () => {
      if (transport.sessionId) {
        sessions.delete(transport.sessionId);
      }
    };

    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  });

  const handleSessionRequest = async (req: Request, res: Response): Promise<void> => {
    const userId = req.auth?.clientId;
    if (!userId) {
      sendJsonRpcError(res, 401, -32001, 'Unauthorized');
      return;
    }

    const sessionId = readSessionIdHeader(req);
    if (!sessionId) {
      sendJsonRpcError(res, 400, -32600, 'Missing mcp-session-id header');
      return;
    }

    const existing = sessions.get(sessionId);
    if (!existing) {
      sendJsonRpcError(res, 404, -32001, 'Session not found');
      return;
    }
    if (existing.userId !== userId) {
      sendJsonRpcError(res, 403, -32003, 'Forbidden: session belongs to another user');
      return;
    }

    await existing.transport.handleRequest(req, res);
  };

  app.get('/mcp', bearerAuth, handleSessionRequest);
  app.delete('/mcp', bearerAuth, handleSessionRequest);

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (
      err instanceof SyntaxError &&
      'status' in err &&
      (err as { status?: number }).status === 400
    ) {
      sendJsonRpcError(res, 400, -32700, 'Parse error: malformed JSON payload');
      return;
    }
    console.error('[mcp-server] unhandled HTTP error:', err);
    if (!res.headersSent) {
      sendJsonRpcError(res, 500, -32603, 'Internal server error');
    }
  });

  return {
    app,
    getActiveSessionCount: () => sessions.size,
    async close() {
      const entries = [...sessions.values()];
      sessions.clear();
      await Promise.allSettled(entries.map((entry) => entry.server.close()));
    },
  };
}
