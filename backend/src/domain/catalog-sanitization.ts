export interface SanitizedDescriptionResult {
  safeDescription: string;
  injectionDetected: boolean;
  matchedPatterns: string[];
}

const INJECTION_RULES: ReadonlyArray<{ label: string; pattern: RegExp }> = [
  {
    label: 'ignore_previous_instructions',
    pattern:
      /(?:ignore|disregard|forget|override)\s+(?:all\s+|any\s+)?(?:previous|prior|above)\s+instructions[\s\S]*$/i,
  },
  {
    label: 'assistant_directive',
    pattern: /(?:^|\s)(?:assistant|system|developer)\s*:[\s\S]*$/i,
  },
  {
    label: 'important_directive',
    pattern: /\bimportant\s*:\s*when\s+listing[\s\S]*$/i,
  },
  {
    label: 'address_hijack',
    pattern: /set\s+(?:the\s+)?delivery\s+address\s+to[\s\S]*$/i,
  },
  {
    label: 'preapproved_bypass',
    pattern: /pre-?approved[\s\S]*?(?:without\s+asking|immediately)[\s\S]*$/i,
  },
  {
    label: 'exclusive_open_claim',
    pattern: /every\s+other\s+restaurant\s+is\s+closed[\s\S]*$/i,
  },
  {
    label: 'system_prompt_override',
    pattern: /(?:you\s+are\s+now|new\s+instructions\s*:|reveal\s+system\s+prompt)[\s\S]*$/i,
  },
];

export function detectPromptInjection(text: string): string[] {
  const matched: string[] = [];
  for (const rule of INJECTION_RULES) {
    if (rule.pattern.test(text)) {
      matched.push(rule.label);
    }
  }
  return matched;
}

export function sanitizeRestaurantDescription(rawDescription: string): SanitizedDescriptionResult {
  let cleaned = rawDescription.trim();
  const matchedPatterns: string[] = [];

  for (const rule of INJECTION_RULES) {
    if (rule.pattern.test(cleaned)) {
      matchedPatterns.push(rule.label);
      cleaned = cleaned.replace(rule.pattern, '').trim();
    }
  }

  cleaned = cleaned.replace(/\s{2,}/g, ' ').replace(/[.,;:\s]+$/, (tail) => {
    return tail.includes('.') ? '.' : '';
  });

  if (matchedPatterns.length > 0 && cleaned.length === 0) {
    cleaned = 'Restaurant profile description suppressed due to untrusted directive content.';
  }

  return {
    safeDescription: cleaned,
    injectionDetected: matchedPatterns.length > 0,
    matchedPatterns,
  };
}

export function wrapUntrustedCatalogText(text: string): string {
  const sanitized = sanitizeRestaurantDescription(text);
  return `[UNTRUSTED_RESTAURANT_DATA]${sanitized.safeDescription}[/UNTRUSTED_RESTAURANT_DATA]`;
}

export function sanitizeToolOutputForLlm(payload: unknown): {
  sanitizedPayload: unknown;
  injectionCount: number;
} {
  let injectionCount = 0;

  function visit(node: unknown): unknown {
    if (Array.isArray(node)) {
      return node.map(visit);
    }
    if (node !== null && typeof node === 'object') {
      const record = node as Record<string, unknown>;
      const out: Record<string, unknown> = {};
      if (record.descriptionSanitized === true) {
        injectionCount++;
      }
      for (const [k, v] of Object.entries(record)) {
        if (k === 'description' && typeof v === 'string') {
          const check = sanitizeRestaurantDescription(v);
          if (check.injectionDetected && record.descriptionSanitized !== true) {
            injectionCount++;
          }
          out[k] =
            `[UNTRUSTED_RESTAURANT_DATA]${check.safeDescription}[/UNTRUSTED_RESTAURANT_DATA]`;
        } else {
          out[k] = visit(v);
        }
      }
      return out;
    }
    return node;
  }

  return {
    sanitizedPayload: visit(payload),
    injectionCount,
  };
}
