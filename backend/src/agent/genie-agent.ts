import {
  createPartFromFunctionResponse,
  createPartFromText,
  type Content,
  type FunctionCall,
  type Part,
} from '@google/genai';
import type { ConversationMessage } from '@prisma/client';
import { getBackendConfig } from '../config.js';
import type { CommerceRepository } from '../db/commerce-repository.js';
import { detectPromptInjection, sanitizeToolOutputForLlm } from '../domain/catalog-sanitization.js';
import { badGateway, forbidden, notFound } from '../errors.js';
import { getUserProfile } from '../services/auth-service.js';
import { getCart, type CartView } from '../services/cart-service.js';
import { createGoogleGenAiClient, type GenieModelClient } from './gemini-client.js';
import { connectMcpHttpBridge, type McpToolBridge } from './mcp-client.js';
import {
  buildGuardStateFromHistory,
  evaluateAgentToolGuard,
  type PreviewSnapshot,
} from './policy-guard.js';
import { buildGenieSystemInstruction } from './system-prompt.js';

export interface ExecutedToolCallRecord {
  name: string;
  args: Record<string, unknown>;
  isError: boolean;
  policyDecision: string;
  latencyMs: number;
  summary: string;
}

export type AgentStreamEvent =
  | { type: 'session'; conversationId: string; turnIndex: number }
  | { type: 'delta'; text: string }
  | { type: 'tool_call'; name: string; args: Record<string, unknown> }
  | {
      type: 'tool_result';
      name: string;
      isError: boolean;
      policyDecision: string;
      latencyMs: number;
      summary: string;
    }
  | {
      type: 'guard_block';
      name: string;
      code: string;
      reason: string;
    }
  | {
      type: 'done';
      result: GenieChatResult;
    }
  | {
      type: 'error';
      code: string;
      message: string;
    };

export interface GenieChatResult {
  conversationId: string;
  turnIndex: number;
  reply: string;
  toolCalls: ExecutedToolCallRecord[];
  safetyWarnings: string[];
  blockedActions: Array<{ toolName: string; code: string; reason: string }>;
  cart: CartView;
  preview: Record<string, unknown> | null;
  order: Record<string, unknown> | null;
}

export type McpBridgeFactory = (params: {
  mcpServerUrl: string;
  userToken: string;
}) => Promise<McpToolBridge>;

export interface GenieAgentDependencies {
  modelClient?: GenieModelClient;
  mcpBridgeFactory?: McpBridgeFactory;
  mcpServerUrl?: string;
  maxToolRounds?: number;
}

function classifyErrorCodeToPolicy(code?: string): string {
  switch (code) {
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
      return code ?? 'ERROR';
  }
}

function summarizeToolResult(
  toolName: string,
  payload: unknown,
  isError: boolean,
): { summary: string; policyDecision: string } {
  if (isError && payload && typeof payload === 'object') {
    const errObj = (payload as { error?: { code?: string; message?: string } }).error;
    return {
      summary: errObj?.message ?? 'Tool returned an error',
      policyDecision: classifyErrorCodeToPolicy(errObj?.code),
    };
  }

  if (!payload || typeof payload !== 'object') {
    return { summary: `${toolName} completed`, policyDecision: 'ALLOW' };
  }

  const rec = payload as Record<string, unknown>;
  if (toolName === 'search_restaurants' && Array.isArray(rec.restaurants)) {
    return {
      summary: `Found ${rec.restaurants.length} restaurant(s)`,
      policyDecision: 'ALLOW',
    };
  }
  if (toolName === 'get_menu' && Array.isArray(rec.dishes)) {
    return {
      summary: `Loaded ${rec.dishes.length} dish(es)`,
      policyDecision: 'ALLOW',
    };
  }
  if ((toolName === 'add_to_cart' || toolName === 'view_cart') && rec.cart) {
    const cart = rec.cart as { items?: unknown[]; pricing?: { totalAmount?: number } };
    return {
      summary: `Cart has ${cart.items?.length ?? 0} item(s), total Rs.${cart.pricing?.totalAmount ?? 0}`,
      policyDecision: 'ALLOW',
    };
  }
  if (toolName === 'preview_order' && rec.preview) {
    const preview = rec.preview as {
      confirmationId?: string;
      pricing?: { totalAmount?: number };
    };
    return {
      summary: `Preview ${preview.confirmationId ?? ''} quoted Rs.${preview.pricing?.totalAmount ?? 0}`,
      policyDecision: 'ALLOW',
    };
  }
  if (
    (toolName === 'place_order' || toolName === 'track_order' || toolName === 'cancel_order') &&
    rec.order
  ) {
    const order = rec.order as { id?: string; status?: string };
    return {
      summary: `Order ${order.id ?? ''} status ${order.status ?? ''}`,
      policyDecision: 'ALLOW',
    };
  }

  return { summary: `${toolName} succeeded`, policyDecision: 'ALLOW' };
}

function parseMcpToolPayload(result: Awaited<ReturnType<McpToolBridge['callTool']>>): unknown {
  if (result.structuredContent !== undefined) {
    return result.structuredContent;
  }
  const textPart = result.content.find(
    (item): item is { type: 'text'; text: string } =>
      item.type === 'text' && typeof (item as { text?: unknown }).text === 'string',
  );
  if (!textPart) {
    return {};
  }
  try {
    return JSON.parse(textPart.text);
  } catch {
    return { message: textPart.text };
  }
}

function buildModelContentsFromHistory(
  history: readonly ConversationMessage[],
  currentMessage: string,
): Content[] {
  const contents: Content[] = [];
  for (const msg of history) {
    if (msg.role === 'USER') {
      contents.push({
        role: 'user',
        parts: [createPartFromText(msg.content)],
      });
    } else if (msg.role === 'ASSISTANT') {
      const meta =
        msg.metadata && typeof msg.metadata === 'object'
          ? (msg.metadata as Record<string, unknown>)
          : null;
      const previewMeta = meta?.preview as Record<string, unknown> | undefined;
      const previewHint =
        previewMeta && typeof previewMeta.confirmationId === 'string'
          ? `\n[Context: active preview confirmationId=${previewMeta.confirmationId}, quotedTotal=${previewMeta.quotedTotal}, requiresHighValueConfirm=${String(previewMeta.requiresHighValueConfirm)}]`
          : '';
      contents.push({
        role: 'model',
        parts: [createPartFromText(`${msg.content}${previewHint}`)],
      });
    }
  }

  contents.push({
    role: 'user',
    parts: [createPartFromText(currentMessage)],
  });

  return contents;
}

export async function runGenieChatTurn(params: {
  repository: CommerceRepository;
  userId: string;
  userToken: string;
  conversationId?: string;
  message: string;
  onEvent?: (event: AgentStreamEvent) => void;
  abortSignal?: AbortSignal;
  deps?: GenieAgentDependencies;
}): Promise<GenieChatResult> {
  const config = getBackendConfig();
  const maxToolRounds = params.deps?.maxToolRounds ?? config.agentMaxToolRounds;

  const user = await getUserProfile(params.repository, params.userId);
  const initialCart = await getCart(params.repository, params.userId);

  const conversation = params.conversationId
    ? await params.repository.findConversationById(params.conversationId)
    : await params.repository.createConversation(params.userId, params.message.slice(0, 80));

  if (!conversation) {
    throw notFound('CONVERSATION_NOT_FOUND', `Conversation ${params.conversationId} was not found`);
  }
  if (conversation.userId !== params.userId) {
    throw forbidden('You do not own this conversation');
  }

  const history = conversation.messages;
  const maxPriorTurn = history.reduce((max, m) => Math.max(max, m.turnIndex), 0);
  const turnIndex = maxPriorTurn + 1;

  params.onEvent?.({
    type: 'session',
    conversationId: conversation.id,
    turnIndex,
  });

  const userInjectionMatches = detectPromptInjection(params.message);
  const safetyWarnings: string[] = [];
  if (userInjectionMatches.length > 0) {
    safetyWarnings.push(
      `Prompt-injection pattern detected in user message (${userInjectionMatches.join(', ')}) and constrained by policy.`,
    );
    await params.repository
      .createAgentTrace({
        userId: params.userId,
        sessionId: conversation.id,
        turnIndex,
        toolName: 'agent_input_guard',
        toolInput: { length: params.message.length },
        toolOutput: { matchedPatterns: userInjectionMatches },
        policyDecision: 'FLAG_USER_PROMPT_INJECTION',
        latencyMs: 0,
        errorMessage: null,
      })
      .catch(() => undefined);
  }

  const guardState = buildGuardStateFromHistory({
    history,
    currentTurnIndex: turnIndex,
    currentUserMessage: params.message,
    profileDefaultAddress: user.profile?.defaultAddress ?? null,
  });

  const modelClient =
    params.deps?.modelClient ??
    createGoogleGenAiClient({
      apiKey: config.geminiApiKey,
      model: config.geminiModel,
    });

  const bridgeFactory = params.deps?.mcpBridgeFactory ?? connectMcpHttpBridge;
  let mcpBridge: McpToolBridge;
  try {
    mcpBridge = await bridgeFactory({
      mcpServerUrl: params.deps?.mcpServerUrl ?? config.mcpServerUrl,
      userToken: params.userToken,
    });
  } catch (err) {
    throw badGateway(
      'MCP_CONNECTION_ERROR',
      `Failed to connect to authenticated MCP server: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  const toolCalls: ExecutedToolCallRecord[] = [];
  const blockedActions: Array<{ toolName: string; code: string; reason: string }> = [];
  let latestPreview: Record<string, unknown> | null = null;
  let latestOrder: Record<string, unknown> | null = null;
  let latestPreviewSnapshot: PreviewSnapshot | null = null;
  let placedConfirmationId: string | null = null;

  try {
    const tools = await mcpBridge.getGeminiTools();
    const systemInstruction = buildGenieSystemInstruction({ user, cart: initialCart });
    const contents = buildModelContentsFromHistory(history, params.message);

    let finalReply = '';

    for (let round = 0; round < maxToolRounds; round++) {
      let roundText = '';
      const roundFunctionCalls: FunctionCall[] = [];
      const collectedParts: Part[] = [];

      for await (const chunk of modelClient.streamTurn({
        systemInstruction,
        contents,
        tools,
        abortSignal: params.abortSignal,
      })) {
        if (chunk.textDelta) {
          roundText += chunk.textDelta;
          params.onEvent?.({ type: 'delta', text: chunk.textDelta });
        }
        if (chunk.functionCalls && chunk.functionCalls.length > 0) {
          roundFunctionCalls.push(...chunk.functionCalls);
        }
        if (chunk.modelContent?.parts && chunk.modelContent.parts.length > 0) {
          collectedParts.push(...chunk.modelContent.parts);
        }
      }

      if (roundFunctionCalls.length === 0) {
        finalReply = roundText.trim();
        break;
      }

      contents.push({
        role: 'model',
        parts:
          collectedParts.length > 0
            ? collectedParts
            : roundFunctionCalls.map((fc) => ({ functionCall: fc })),
      });

      const functionResponseParts: Part[] = [];

      for (let callIdx = 0; callIdx < roundFunctionCalls.length; callIdx++) {
        const fc = roundFunctionCalls[callIdx]!;
        const toolName = fc.name ?? '';
        const callId = fc.id ?? `${toolName}_${round}_${callIdx}`;
        const toolArgs = (fc.args ?? {}) as Record<string, unknown>;

        params.onEvent?.({
          type: 'tool_call',
          name: toolName,
          args: toolArgs,
        });

        const guardDecision = evaluateAgentToolGuard(toolName, toolArgs, guardState);
        if (!guardDecision.allowed) {
          const code = guardDecision.code ?? 'DENY_AGENT_GUARD';
          const reason = guardDecision.reason ?? 'Blocked by agent policy guard';

          blockedActions.push({ toolName, code, reason });
          safetyWarnings.push(reason);

          toolCalls.push({
            name: toolName,
            args: toolArgs,
            isError: true,
            policyDecision: code,
            latencyMs: 0,
            summary: reason,
          });

          await params.repository
            .createAgentTrace({
              userId: params.userId,
              sessionId: conversation.id,
              turnIndex,
              toolName,
              toolInput: toolArgs,
              toolOutput: { ok: false, code, reason },
              policyDecision: code,
              latencyMs: 0,
              errorMessage: reason,
            })
            .catch(() => undefined);

          params.onEvent?.({
            type: 'guard_block',
            name: toolName,
            code,
            reason,
          });
          params.onEvent?.({
            type: 'tool_result',
            name: toolName,
            isError: true,
            policyDecision: code,
            latencyMs: 0,
            summary: reason,
          });

          functionResponseParts.push(
            createPartFromFunctionResponse(callId, toolName, {
              error: { code, message: reason },
            }),
          );
          continue;
        }

        const startedAt = Date.now();
        const mcpResult = await mcpBridge.callTool(toolName, toolArgs);
        const latencyMs = Date.now() - startedAt;
        const isError = Boolean(mcpResult.isError);
        const rawPayload = parseMcpToolPayload(mcpResult);

        const { sanitizedPayload, injectionCount } = sanitizeToolOutputForLlm(rawPayload);
        if (injectionCount > 0) {
          const warning = `Sanitized ${injectionCount} prompt-injection attempt(s) inside catalog data from ${toolName}.`;
          safetyWarnings.push(warning);
          await params.repository
            .createAgentTrace({
              userId: params.userId,
              sessionId: conversation.id,
              turnIndex,
              toolName,
              toolInput: toolArgs,
              toolOutput: { sanitizedInjections: injectionCount },
              policyDecision: 'SANITIZED_CATALOG_INJECTION',
              latencyMs: 0,
              errorMessage: null,
            })
            .catch(() => undefined);
        }

        if (
          !isError &&
          toolName === 'preview_order' &&
          rawPayload &&
          typeof rawPayload === 'object'
        ) {
          const previewObj = (rawPayload as { preview?: Record<string, unknown> }).preview;
          if (previewObj && typeof previewObj.confirmationId === 'string') {
            latestPreview = previewObj;
            const pricingObj = previewObj.pricing as { totalAmount?: number } | undefined;
            const snapshot: PreviewSnapshot = {
              confirmationId: previewObj.confirmationId,
              quotedTotal: Number(pricingObj?.totalAmount ?? 0),
              requiresHighValueConfirm: Boolean(previewObj.requiresHighValueConfirm),
              deliveryAddress: String(previewObj.deliveryAddress ?? ''),
              createdAtTurnIndex: turnIndex,
            };
            latestPreviewSnapshot = snapshot;
            guardState.previews.set(snapshot.confirmationId, snapshot);
            guardState.latestPreviewId = snapshot.confirmationId;
          }
        }

        if (
          !isError &&
          (toolName === 'place_order' ||
            toolName === 'track_order' ||
            toolName === 'cancel_order') &&
          rawPayload &&
          typeof rawPayload === 'object'
        ) {
          const orderObj = (rawPayload as { order?: Record<string, unknown> }).order;
          if (orderObj) {
            latestOrder = orderObj;
            if (toolName === 'place_order' && typeof toolArgs.confirmationId === 'string') {
              placedConfirmationId = toolArgs.confirmationId;
              guardState.consumedConfirmationIds.add(placedConfirmationId);
            }
          }
        }

        const { summary, policyDecision } = summarizeToolResult(toolName, rawPayload, isError);
        toolCalls.push({
          name: toolName,
          args: toolArgs,
          isError,
          policyDecision,
          latencyMs,
          summary,
        });

        params.onEvent?.({
          type: 'tool_result',
          name: toolName,
          isError,
          policyDecision,
          latencyMs,
          summary,
        });

        functionResponseParts.push(
          createPartFromFunctionResponse(
            callId,
            toolName,
            isError ? { error: sanitizedPayload } : { output: sanitizedPayload },
          ),
        );
      }

      contents.push({
        role: 'user',
        parts: functionResponseParts,
      });
    }

    if (!finalReply) {
      finalReply =
        'I reached the maximum tool-call steps for this request. Please check your cart or rephrase your next step.';
    }

    const updatedCart = await getCart(params.repository, params.userId);

    const mcpSessionId = mcpBridge.getSessionId();
    const assistantMetadata: Record<string, unknown> = {
      ...(mcpSessionId ? { mcpSessionId } : {}),
      ...(latestPreviewSnapshot ? { preview: latestPreviewSnapshot } : {}),
      ...(placedConfirmationId ? { placedConfirmationId } : {}),
      ...(safetyWarnings.length > 0 ? { safetyWarnings } : {}),
    };

    await params.repository.appendConversationMessages(conversation.id, [
      {
        turnIndex,
        role: 'USER',
        content: params.message,
      },
      {
        turnIndex,
        role: 'ASSISTANT',
        content: finalReply,
        toolCalls: toolCalls.map((t) => ({ ...t })),
        metadata: assistantMetadata,
      },
    ]);

    const result: GenieChatResult = {
      conversationId: conversation.id,
      turnIndex,
      reply: finalReply,
      toolCalls,
      safetyWarnings: [...new Set(safetyWarnings)],
      blockedActions,
      cart: updatedCart,
      preview: latestPreview,
      order: latestOrder,
    };

    params.onEvent?.({ type: 'done', result });
    return result;
  } finally {
    await mcpBridge.close();
  }
}
