import { Router, type Request } from 'express';
import { runGenieChatTurn, type GenieAgentDependencies } from '../agent/genie-agent.js';
import type { CommerceRepository } from '../db/commerce-repository.js';
import { AgentChatRequestSchema, ConversationIdParamSchema } from '../domain/schemas.js';
import { AppError, forbidden, notFound, unauthorized } from '../errors.js';
import { requireAuth, requireAuthUser } from '../middleware/auth.js';

function extractRawBearerToken(req: Request): string {
  const header = req.headers.authorization;
  if (!header) {
    throw unauthorized('Missing Bearer authentication token');
  }
  const [scheme, token] = header.split(' ');
  if (!scheme || scheme.toLowerCase() !== 'bearer' || !token) {
    throw unauthorized('Missing Bearer authentication token');
  }
  return token.trim();
}

export function createAgentRouter(repo: CommerceRepository, deps?: GenieAgentDependencies): Router {
  const router = Router();

  router.use(requireAuth);

  router.post('/chat', async (req, res) => {
    const authUser = requireAuthUser(res);
    const userToken = extractRawBearerToken(req);
    const input = AgentChatRequestSchema.parse(req.body);
    const wantsStream = input.stream || Boolean(req.headers.accept?.includes('text/event-stream'));

    if (!wantsStream) {
      const result = await runGenieChatTurn({
        repository: repo,
        userId: authUser.sub,
        userToken,
        conversationId: input.conversationId,
        message: input.message,
        deps,
      });
      res.status(200).json(result);
      return;
    }

    const abortController = new AbortController();
    req.on('close', () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    });

    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const writeSse = (event: string, data: unknown): void => {
      if (!res.writableEnded) {
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      }
    };

    try {
      await runGenieChatTurn({
        repository: repo,
        userId: authUser.sub,
        userToken,
        conversationId: input.conversationId,
        message: input.message,
        abortSignal: abortController.signal,
        deps,
        onEvent: (event) => {
          writeSse(event.type, event);
        },
      });
      res.end();
    } catch (err) {
      const code = err instanceof AppError ? err.code : 'AGENT_ERROR';
      const message = err instanceof Error ? err.message : 'Unexpected agent processing failure';
      writeSse('error', { type: 'error', code, message });
      res.end();
    }
  });

  router.get('/conversations', async (_req, res) => {
    const authUser = requireAuthUser(res);
    const conversations = await repo.listConversationsByUserId(authUser.sub);
    res.status(200).json({ conversations });
  });

  router.get('/conversations/:conversationId', async (req, res) => {
    const authUser = requireAuthUser(res);
    const { conversationId } = ConversationIdParamSchema.parse(req.params);
    const conversation = await repo.findConversationById(conversationId);
    if (!conversation) {
      throw notFound('CONVERSATION_NOT_FOUND', `Conversation ${conversationId} was not found`);
    }
    if (conversation.userId !== authUser.sub) {
      throw forbidden('You do not own this conversation');
    }
    const sessionIds = new Set<string>([conversationId]);
    for (const msg of conversation.messages) {
      if (msg.metadata && typeof msg.metadata === 'object') {
        const mcpSessionId = (msg.metadata as Record<string, unknown>).mcpSessionId;
        if (typeof mcpSessionId === 'string' && mcpSessionId.length > 0) {
          sessionIds.add(mcpSessionId);
        }
      }
    }
    const traces = await repo.listAgentTracesByUserId(authUser.sub, [...sessionIds]);
    res.status(200).json({ conversation, traces });
  });

  router.delete('/conversations/:conversationId', async (req, res) => {
    const authUser = requireAuthUser(res);
    const { conversationId } = ConversationIdParamSchema.parse(req.params);
    const conversation = await repo.findConversationById(conversationId);
    if (!conversation) {
      throw notFound('CONVERSATION_NOT_FOUND', `Conversation ${conversationId} was not found`);
    }
    if (conversation.userId !== authUser.sub) {
      throw forbidden('You do not own this conversation');
    }
    await repo.deleteConversation(conversationId);
    res.status(200).json({ deleted: true, conversationId });
  });

  router.get('/traces', async (req, res) => {
    const authUser = requireAuthUser(res);
    const sessionId =
      typeof req.query.sessionId === 'string' && req.query.sessionId.trim().length > 0
        ? req.query.sessionId.trim()
        : undefined;
    const traces = await repo.listAgentTracesByUserId(authUser.sub, sessionId);
    res.status(200).json({ traces });
  });

  return router;
}
