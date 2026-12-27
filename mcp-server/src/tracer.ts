import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import type { CommerceRepository } from '@twiggy-genie/backend/db/commerce-repository';
import { AppError } from '@twiggy-genie/backend/errors';

export interface ToolTraceEvent {
  userId: string;
  sessionId: string;
  turnIndex: number;
  toolName: string;
  policyDecision: string;
  latencyMs: number;
  errorMessage: string | null;
}

export function classifyPolicyDecision(err: unknown): string {
  if (!(err instanceof AppError)) {
    return 'ERROR';
  }
  switch (err.code) {
    case 'RESTAURANT_CLOSED':
      return 'DENY_CLOSED_RESTAURANT';
    case 'DIET_INCOMPATIBLE':
      return 'DENY_DIET';
    case 'ALLERGEN_CONFLICT':
      return 'DENY_ALLERGEN';
    case 'BUDGET_EXCEEDED':
      return 'DENY_BUDGET';
    case 'CONFIRMATION_REQUIRED':
    case 'HIGH_VALUE_CONFIRMATION_REQUIRED':
    case 'CONFIRMATION_EXPIRED':
    case 'CONFIRMATION_ALREADY_USED':
    case 'CONFIRMATION_REJECTED':
    case 'CONFIRMATION_NOT_FOUND':
    case 'CART_CHANGED':
      return 'DENY_CONFIRMATION';
    case 'DIFFERENT_RESTAURANT':
      return 'DENY_CROSS_RESTAURANT';
    case 'FORBIDDEN':
    case 'UNAUTHORIZED':
      return 'DENY_OWNERSHIP';
    default:
      return 'DENY_POLICY';
  }
}

export function formatToolErrorResult(err: unknown): {
  result: CallToolResult;
  errorCode: string;
  errorMessage: string;
} {
  if (err instanceof AppError) {
    const payload = {
      error: {
        code: err.code,
        message: err.message,
        ...(err.details !== undefined ? { details: err.details } : {}),
      },
    };
    return {
      result: {
        isError: true,
        content: [{ type: 'text', text: JSON.stringify(payload) }],
      },
      errorCode: err.code,
      errorMessage: err.message,
    };
  }

  const message = 'Unexpected MCP tool execution failure';
  return {
    result: {
      isError: true,
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            error: {
              code: 'INTERNAL_ERROR',
              message,
            },
          }),
        },
      ],
    },
    errorCode: 'INTERNAL_ERROR',
    errorMessage: err instanceof Error ? err.message : String(err),
  };
}

export async function executeWithTrace<TOutput extends Record<string, unknown>>(params: {
  repository: CommerceRepository;
  userId: string | null;
  sessionId: string;
  turnIndex: number;
  toolName: string;
  input: Record<string, unknown>;
  onTrace?: (event: ToolTraceEvent) => void;
  run: () => Promise<TOutput>;
}): Promise<CallToolResult> {
  const startedAt = Date.now();

  try {
    const structuredContent = await params.run();
    const latencyMs = Date.now() - startedAt;

    if (params.userId) {
      await params.repository
        .createAgentTrace({
          userId: params.userId,
          sessionId: params.sessionId,
          turnIndex: params.turnIndex,
          toolName: params.toolName,
          toolInput: params.input,
          toolOutput: { ok: true },
          policyDecision: 'ALLOW',
          latencyMs,
          errorMessage: null,
        })
        .catch((traceErr) => {
          console.error('[mcp-server] trace write warning:', traceErr);
        });

      const event: ToolTraceEvent = {
        userId: params.userId,
        sessionId: params.sessionId,
        turnIndex: params.turnIndex,
        toolName: params.toolName,
        policyDecision: 'ALLOW',
        latencyMs,
        errorMessage: null,
      };
      params.onTrace?.(event);
      console.error('[mcp-trace]', JSON.stringify(event));
    }

    return {
      content: [{ type: 'text', text: JSON.stringify(structuredContent) }],
      structuredContent,
    };
  } catch (err) {
    const latencyMs = Date.now() - startedAt;
    const policyDecision = classifyPolicyDecision(err);
    const formatted = formatToolErrorResult(err);

    if (params.userId) {
      await params.repository
        .createAgentTrace({
          userId: params.userId,
          sessionId: params.sessionId,
          turnIndex: params.turnIndex,
          toolName: params.toolName,
          toolInput: params.input,
          toolOutput: { ok: false, code: formatted.errorCode },
          policyDecision,
          latencyMs,
          errorMessage: formatted.errorMessage,
        })
        .catch((traceErr) => {
          console.error('[mcp-server] trace write warning:', traceErr);
        });

      const event: ToolTraceEvent = {
        userId: params.userId,
        sessionId: params.sessionId,
        turnIndex: params.turnIndex,
        toolName: params.toolName,
        policyDecision,
        latencyMs,
        errorMessage: formatted.errorMessage,
      };
      params.onTrace?.(event);
      console.error('[mcp-trace]', JSON.stringify(event));
    }

    return formatted.result;
  }
}
