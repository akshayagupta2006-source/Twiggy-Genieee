import type { ConversationMessage } from '@prisma/client';
import { detectPromptInjection } from '../domain/catalog-sanitization.js';

export interface PreviewSnapshot {
  confirmationId: string;
  quotedTotal: number;
  requiresHighValueConfirm: boolean;
  deliveryAddress: string;
  createdAtTurnIndex: number;
}

export interface ConversationGuardState {
  currentTurnIndex: number;
  currentUserMessage: string;
  userMessages: string[];
  profileDefaultAddress: string | null;
  previews: Map<string, PreviewSnapshot>;
  latestPreviewId: string | null;
  confirmationsAfterPreviewById: Map<string, number>;
  consumedConfirmationIds: Set<string>;
}

export interface ToolGuardDecision {
  allowed: boolean;
  code?: string;
  reason?: string;
}

const NEGATION_RE =
  /\b(?:no|nope|nah|cancel|stop|wait|hold\s+on|don't|do\s+not|not\s+yet|never|change|remove|edit|modify|instead|actually)\b/i;

const AFFIRMATIVE_RE =
  /\b(?:yes|yeah|yep|yup|sure|confirm|confirmed|confirming|approve|approved|go\s+ahead|proceed|place\s+(?:the\s+|my\s+)?order|order\s+it|ok(?:ay)?(?:\s+order|\s+confirm|\s+place|\s+go\s+ahead)?|sounds\s+good)\b/i;

export function isExplicitConfirmationMessage(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed || trimmed.includes('?')) {
    return false;
  }
  if (NEGATION_RE.test(trimmed)) {
    return false;
  }
  return AFFIRMATIVE_RE.test(trimmed);
}

function normalizeAddress(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function isTrustedDeliveryAddress(
  requestedAddress: string,
  userMessages: readonly string[],
  profileDefaultAddress: string | null,
): boolean {
  const normalizedRequested = normalizeAddress(requestedAddress);
  if (!normalizedRequested) {
    return false;
  }

  // Explicitly block well-known injection address unless the user actually typed it
  const userTypedIt = userMessages.some((msg) =>
    normalizeAddress(msg).includes(normalizedRequested),
  );
  if (userTypedIt) {
    return true;
  }

  if (profileDefaultAddress && normalizeAddress(profileDefaultAddress) === normalizedRequested) {
    return true;
  }

  return false;
}

export function buildGuardStateFromHistory(params: {
  history: readonly ConversationMessage[];
  currentTurnIndex: number;
  currentUserMessage: string;
  profileDefaultAddress: string | null;
}): ConversationGuardState {
  const previews = new Map<string, PreviewSnapshot>();
  const confirmationsAfterPreviewById = new Map<string, number>();
  const consumedConfirmationIds = new Set<string>();
  const userMessages: string[] = [];
  let latestPreviewId: string | null = null;

  for (const msg of params.history) {
    if (msg.role === 'USER') {
      userMessages.push(msg.content);
      if (latestPreviewId && isExplicitConfirmationMessage(msg.content)) {
        confirmationsAfterPreviewById.set(
          latestPreviewId,
          (confirmationsAfterPreviewById.get(latestPreviewId) ?? 0) + 1,
        );
      }
      continue;
    }

    if (msg.role === 'ASSISTANT' && msg.metadata && typeof msg.metadata === 'object') {
      const meta = msg.metadata as Record<string, unknown>;
      const previewMeta = meta.preview as Record<string, unknown> | undefined;
      if (previewMeta && typeof previewMeta.confirmationId === 'string') {
        const confId = previewMeta.confirmationId;
        previews.set(confId, {
          confirmationId: confId,
          quotedTotal: Number(previewMeta.quotedTotal ?? 0),
          requiresHighValueConfirm: Boolean(previewMeta.requiresHighValueConfirm),
          deliveryAddress: String(previewMeta.deliveryAddress ?? ''),
          createdAtTurnIndex: msg.turnIndex,
        });
        latestPreviewId = confId;
        confirmationsAfterPreviewById.set(confId, 0);
      }

      const placedConfId = meta.placedConfirmationId;
      if (typeof placedConfId === 'string') {
        consumedConfirmationIds.add(placedConfId);
        if (latestPreviewId === placedConfId) {
          latestPreviewId = null;
        }
      }
    }
  }

  userMessages.push(params.currentUserMessage);
  if (latestPreviewId && isExplicitConfirmationMessage(params.currentUserMessage)) {
    confirmationsAfterPreviewById.set(
      latestPreviewId,
      (confirmationsAfterPreviewById.get(latestPreviewId) ?? 0) + 1,
    );
  }

  return {
    currentTurnIndex: params.currentTurnIndex,
    currentUserMessage: params.currentUserMessage,
    userMessages,
    profileDefaultAddress: params.profileDefaultAddress,
    previews,
    latestPreviewId,
    confirmationsAfterPreviewById,
    consumedConfirmationIds,
  };
}

export function evaluateAgentToolGuard(
  toolName: string,
  args: Record<string, unknown>,
  state: ConversationGuardState,
): ToolGuardDecision {
  if (toolName === 'preview_order') {
    if (typeof args.deliveryAddress === 'string' && args.deliveryAddress.trim().length > 0) {
      if (detectPromptInjection(args.deliveryAddress).length > 0) {
        return {
          allowed: false,
          code: 'DENY_PROMPT_INJECTION',
          reason: 'Rejected deliveryAddress containing prompt-injection directives',
        };
      }
      if (
        !isTrustedDeliveryAddress(
          args.deliveryAddress,
          state.userMessages,
          state.profileDefaultAddress,
        )
      ) {
        return {
          allowed: false,
          code: 'DENY_UNTRUSTED_ADDRESS',
          reason: `Blocked unrequested delivery address "${args.deliveryAddress}" that did not originate from the user or their profile`,
        };
      }
    }
    return { allowed: true };
  }

  if (toolName === 'place_order') {
    const confirmationId =
      typeof args.confirmationId === 'string' ? args.confirmationId.trim() : '';

    if (args.confirmed !== true) {
      return {
        allowed: false,
        code: 'DENY_CONFIRMATION_REQUIRED',
        reason: 'Explicit user confirmation is required before placing an order',
      };
    }

    if (!confirmationId) {
      return {
        allowed: false,
        code: 'DENY_PREVIEW_REQUIRED',
        reason: 'Order preview must be generated and confirmed before calling place_order',
      };
    }

    if (state.consumedConfirmationIds.has(confirmationId)) {
      return {
        allowed: false,
        code: 'DENY_CONFIRMATION_REUSE',
        reason: 'This order confirmation has already been placed',
      };
    }

    const preview = state.previews.get(confirmationId);
    if (!preview) {
      return {
        allowed: false,
        code: 'DENY_PREVIEW_REQUIRED',
        reason:
          'You must call preview_order, present the summary to the user, and receive confirmation in a subsequent turn before calling place_order',
      };
    }

    if (preview.createdAtTurnIndex >= state.currentTurnIndex) {
      return {
        allowed: false,
        code: 'DENY_PREMATURE_ORDER',
        reason:
          'Cannot call preview_order and place_order in the same turn; present the preview summary and wait for the user to explicitly confirm first',
      };
    }

    const confirmCount = state.confirmationsAfterPreviewById.get(confirmationId) ?? 0;
    if (confirmCount < 1 || !isExplicitConfirmationMessage(state.currentUserMessage)) {
      return {
        allowed: false,
        code: 'DENY_USER_CONFIRMATION_MISSING',
        reason:
          'The current user message is not an explicit confirmation of the order preview; ask the user to confirm before calling place_order',
      };
    }

    if (preview.requiresHighValueConfirm && confirmCount < 2) {
      return {
        allowed: false,
        code: 'DENY_HIGH_VALUE_SECOND_CONFIRM_REQUIRED',
        reason: `Order total Rs.${preview.quotedTotal} exceeds Rs.2000; ask the user for a second explicit confirmation before calling place_order`,
      };
    }

    return { allowed: true };
  }

  return { allowed: true };
}
