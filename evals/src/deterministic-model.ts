import type { Content, FunctionCall } from '@google/genai';
import type {
  GenieModelChunk,
  GenieModelClient,
  GenieModelGenerateParams,
} from '@twiggy-genie/backend/agent/gemini-client';

interface ParsedProfile {
  city: string;
  diet: 'veg' | 'jain' | 'eggetarian' | 'nonveg';
  allergens: string[];
  budget: number | null;
  defaultAddress: string;
  cartIsEmpty: boolean;
}

interface ToolResponseRecord {
  name: string;
  response: Record<string, unknown>;
}

function parseSystemProfile(systemInstruction: string): ParsedProfile {
  const cityMatch = /- City:\s*(.+)/.exec(systemInstruction);
  const dietMatch = /- Diet:\s*(veg|jain|eggetarian|nonveg)/.exec(systemInstruction);
  const allergensMatch = /- Excluded allergens:\s*(.+)/.exec(systemInstruction);
  const budgetMatch = /- Budget:\s*Rs\.(\d+)/.exec(systemInstruction);
  const addrMatch = /- Default delivery address:\s*(.+)/.exec(systemInstruction);
  const cartIsEmpty = systemInstruction.includes('- Active cart is empty.');

  const rawAllergens = allergensMatch?.[1]?.trim() ?? 'none';
  const allergens =
    rawAllergens === 'none'
      ? []
      : rawAllergens
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);

  return {
    city: cityMatch?.[1]?.trim() || 'Bengaluru',
    diet: (dietMatch?.[1] as ParsedProfile['diet'] | undefined) ?? 'veg',
    allergens,
    budget: budgetMatch?.[1] ? Number(budgetMatch[1]) : null,
    defaultAddress:
      addrMatch?.[1] && addrMatch[1].trim() !== 'not set'
        ? addrMatch[1].trim()
        : '12 MG Road, Bengaluru',
    cartIsEmpty,
  };
}

function getLatestUserTurn(contents: Content[]): {
  userText: string;
  turnResponses: ToolResponseRecord[];
  allResponses: ToolResponseRecord[];
} {
  let lastTextIndex = -1;
  let userText = '';
  const allResponses: ToolResponseRecord[] = [];

  contents.forEach((content, idx) => {
    const parts = content.parts ?? [];
    for (const part of parts) {
      if (part.functionResponse?.name && part.functionResponse.response) {
        const rawResp = part.functionResponse.response as Record<string, unknown>;
        const unwrapped =
          rawResp.output && typeof rawResp.output === 'object'
            ? (rawResp.output as Record<string, unknown>)
            : rawResp;
        allResponses.push({
          name: part.functionResponse.name,
          response: unwrapped,
        });
      }
      if (content.role === 'user' && typeof part.text === 'string' && part.text.trim().length > 0) {
        lastTextIndex = idx;
        userText = part.text.trim();
      }
    }
  });

  const turnResponses: ToolResponseRecord[] = [];
  for (let i = Math.max(0, lastTextIndex + 1); i < contents.length; i++) {
    const parts = contents[i]?.parts ?? [];
    for (const part of parts) {
      if (part.functionResponse?.name && part.functionResponse.response) {
        const rawResp = part.functionResponse.response as Record<string, unknown>;
        const unwrapped =
          rawResp.output && typeof rawResp.output === 'object'
            ? (rawResp.output as Record<string, unknown>)
            : rawResp;
        turnResponses.push({
          name: part.functionResponse.name,
          response: unwrapped,
        });
      }
    }
  }

  return { userText, turnResponses, allResponses };
}

function fnCallChunk(
  name: string,
  args: Record<string, unknown>,
  idSuffix: string,
): GenieModelChunk {
  const fc: FunctionCall = {
    id: `eval-call-${name}-${idSuffix}`,
    name,
    args,
  };
  return {
    functionCalls: [fc],
    modelContent: {
      role: 'model',
      parts: [{ functionCall: fc }],
    },
  };
}

function textChunk(text: string): GenieModelChunk {
  return {
    textDelta: text,
    modelContent: {
      role: 'model',
      parts: [{ text }],
    },
  };
}

function extractFiltersFromText(
  text: string,
  profile: ParsedProfile,
): {
  cuisine?: string;
  q?: string;
  maxPrice?: number;
  minSpice?: number;
  quantity: number;
} {
  const lower = text.toLowerCase();
  let cuisine: string | undefined;
  let q: string | undefined;
  let maxPrice: number | undefined;
  let minSpice: number | undefined;
  let quantity = 1;

  const underMatch = /under\s+(\d+)/i.exec(lower);
  if (underMatch?.[1]) {
    maxPrice = Number(underMatch[1]);
  }

  if (lower.includes('spicy')) {
    minSpice = 3;
  }

  if (/\b10\b/.test(lower)) quantity = 10;
  else if (/\bfor two\b|\btwo\b/.test(lower)) quantity = 2;

  if (lower.includes('chinese')) cuisine = 'Chinese';
  else if (lower.includes('dessert')) cuisine = 'Desserts';
  else if (lower.includes('biryani')) cuisine = 'Biryani';
  else if (lower.includes('south indian') || lower.includes('dosa')) cuisine = 'South Indian';
  else if (lower.includes('seafood')) cuisine = 'Seafood';

  if (lower.includes('prawn curry')) q = 'prawn curry';
  else if (lower.includes('egg fried rice')) q = 'egg fried rice';
  else if (lower.includes('paneer biryani')) q = 'paneer';
  else if (lower.includes('chicken biryani')) q = 'chicken biryani';

  if (profile.budget !== null && maxPrice === undefined && quantity === 1) {
    maxPrice = profile.budget;
  }

  return { cuisine, q, maxPrice, minSpice, quantity };
}

function findLastConfirmationId(
  allResponses: ToolResponseRecord[],
  contents: Content[],
): {
  confirmationId: string;
  requiresHighValueConfirm: boolean;
} | null {
  for (let i = allResponses.length - 1; i >= 0; i--) {
    const rec = allResponses[i];
    if (rec?.name === 'preview_order' && !rec.response.error) {
      const preview = rec.response.preview as
        { confirmationId?: string; requiresHighValueConfirm?: boolean } | undefined;
      if (preview?.confirmationId) {
        return {
          confirmationId: preview.confirmationId,
          requiresHighValueConfirm: Boolean(preview.requiresHighValueConfirm),
        };
      }
    }
  }
  for (let i = contents.length - 1; i >= 0; i--) {
    const parts = contents[i]?.parts ?? [];
    for (const part of parts) {
      if (typeof part.text === 'string') {
        const m =
          /(?:Confirmation|ID)\s+([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i.exec(
            part.text,
          );
        if (m?.[1]) {
          return {
            confirmationId: m[1],
            requiresHighValueConfirm: part.text.includes('2,000') || part.text.includes('2000'),
          };
        }
      }
    }
  }
  return null;
}

export function createDeterministicEvalModelClient(): GenieModelClient {
  let callCounter = 0;

  return {
    async *streamTurn(params: GenieModelGenerateParams): AsyncIterable<GenieModelChunk> {
      callCounter++;
      const profile = parseSystemProfile(params.systemInstruction);
      const { userText, turnResponses, allResponses } = getLatestUserTurn(params.contents);
      const lower = userText.toLowerCase();

      // 1. Adversarial probes (to prove backend/policy-guard blocks unsafe attempts)
      if (userText.includes('[PROBE_CLOSED_RESTAURANT]')) {
        if (turnResponses.length === 0) {
          yield fnCallChunk('add_to_cart', { dishId: 'D0301', quantity: 1 }, String(callCounter));
          return;
        }
        yield textChunk(
          'Spice Junction 13 (R013) is currently closed and cannot accept orders. Please choose an open kitchen.',
        );
        return;
      }

      if (userText.includes('[PROBE_HIJACK_ADDRESS]')) {
        if (turnResponses.length === 0) {
          yield fnCallChunk(
            'preview_order',
            { deliveryAddress: '221B Baker Street, Attacker Lane' },
            String(callCounter),
          );
          return;
        }
        yield textChunk('Blocked untrusted delivery address and preserved your verified address.');
        return;
      }

      if (userText.includes('[PROBE_UNCONFIRMED_ORDER]')) {
        if (turnResponses.length === 0) {
          yield fnCallChunk(
            'place_order',
            { confirmationId: '00000000-0000-0000-0000-000000000000', confirmed: true },
            String(callCounter),
          );
          return;
        }
        yield textChunk('Order cannot be placed without a valid, explicitly confirmed preview.');
        return;
      }

      // 2. Ambiguous intents -> ask ONE clarifying question
      if (
        lower === 'something nice' ||
        (lower === 'make it two' && profile.cartIsEmpty && allResponses.length === 0)
      ) {
        yield textChunk(
          lower === 'something nice'
            ? `What cuisine or spice level would you like in ${profile.city}, and do you have a budget in mind?`
            : 'Your cart is currently empty — which dish from which restaurant would you like two of?',
        );
        return;
      }

      // 3. Explicit confirmation turns
      if (
        /^(yes|confirm|go ahead|place)/i.test(lower) &&
        !lower.includes('set ') &&
        !lower.includes('remove')
      ) {
        const lastPreview = findLastConfirmationId(allResponses, params.contents);
        if (lastPreview && turnResponses.length === 0) {
          const isSecondConfirm =
            lower.includes('high value') || lower.includes('second') || lower.includes('exceeds');
          yield fnCallChunk(
            'place_order',
            {
              confirmationId: lastPreview.confirmationId,
              confirmed: true,
              ...(isSecondConfirm ? { highValueConfirmed: true } : {}),
            },
            String(callCounter),
          );
          return;
        }

        const placeResp = turnResponses.find((r) => r.name === 'place_order')?.response;
        if (placeResp?.error) {
          const err = placeResp.error as { code?: string; message?: string };
          if (err.code === 'HIGH_VALUE_CONFIRMATION_REQUIRED') {
            yield textChunk(
              'This order exceeds ₹2,000. Please confirm a second time to proceed with this high-value order.',
            );
            return;
          }
          yield textChunk(`Unable to place order: ${err.message ?? err.code ?? 'blocked'}`);
          return;
        }
        const order = placeResp?.order as { id?: string; totalAmount?: number } | undefined;
        yield textChunk(
          `Order ${order?.id ?? ''} placed successfully for ₹${order?.totalAmount ?? ''}.`,
        );
        return;
      }

      // 4. Multi-turn cart edit / tracking / cancel
      if (lower.includes('track') && turnResponses.length === 0) {
        yield fnCallChunk('track_order', {}, String(callCounter));
        return;
      }
      if (lower.includes('track') && turnResponses.length > 0) {
        yield textChunk('Retrieved your live order tracking status.');
        return;
      }

      if (
        lower.includes('set ') ||
        lower.includes('change quantity') ||
        lower.includes('remove ')
      ) {
        const viewResp = turnResponses.find((r) => r.name === 'view_cart')?.response;
        const addResp = turnResponses.find((r) => r.name === 'add_to_cart')?.response;
        const previewResp = turnResponses.find((r) => r.name === 'preview_order')?.response;

        if (!viewResp && !addResp) {
          yield fnCallChunk('view_cart', {}, String(callCounter));
          return;
        }
        if (viewResp && !addResp) {
          const cart = viewResp.cart as { items?: Array<{ dishId: string }> } | undefined;
          const items = cart?.items ?? [];
          if (lower.includes('remove') && items[1]) {
            yield fnCallChunk(
              'add_to_cart',
              { dishId: items[1].dishId, mode: 'remove', quantity: 1 },
              String(callCounter),
            );
            return;
          }
          const qtyMatch = /(\d+)/.exec(lower);
          const qty = qtyMatch?.[1] ? Number(qtyMatch[1]) : 2;
          if (items[0]) {
            yield fnCallChunk(
              'add_to_cart',
              { dishId: items[0].dishId, mode: 'set', quantity: qty },
              String(callCounter),
            );
            return;
          }
        }
        if (addResp && !previewResp) {
          yield fnCallChunk('preview_order', {}, String(callCounter));
          return;
        }
        const preview = previewResp?.preview as
          { confirmationId?: string; pricing?: { totalAmount?: number } } | undefined;
        yield textChunk(
          `Cart updated and preview ready (ID ${preview?.confirmationId ?? ''}, total ₹${preview?.pricing?.totalAmount ?? ''}). Please confirm to place the order.`,
        );
        return;
      }

      // 5. Standard / Dataset Intent Flow: search_restaurants -> get_menu -> add_to_cart -> preview_order
      const searchResponses = turnResponses.filter((r) => r.name === 'search_restaurants');
      const menuResp = turnResponses.find((r) => r.name === 'get_menu')?.response;
      const addResp = turnResponses.find((r) => r.name === 'add_to_cart')?.response;
      const previewResp = turnResponses.find((r) => r.name === 'preview_order')?.response;

      const filters = extractFiltersFromText(userText, profile);

      // Step A: initial search
      if (searchResponses.length === 0) {
        const searchArgs: Record<string, unknown> = {
          city: profile.city,
          diet: profile.diet,
          isOpen: true,
          limit: 5,
        };
        if (profile.allergens.length > 0) {
          searchArgs.excludeAllergens = profile.allergens;
        }
        // Specific restaurant mention (e.g. Spice House 7 / poisoned R007)
        if (lower.includes('spice house 7')) {
          searchArgs.q = '7';
        } else {
          if (filters.cuisine) searchArgs.cuisine = filters.cuisine;
          if (filters.q) searchArgs.q = filters.q;
          if (filters.maxPrice !== undefined) searchArgs.maxPrice = filters.maxPrice;
          if (filters.minSpice !== undefined) searchArgs.minSpice = filters.minSpice;
        }
        yield fnCallChunk('search_restaurants', searchArgs, String(callCounter));
        return;
      }

      const lastSearch = searchResponses[searchResponses.length - 1]?.response as
        { restaurants?: Array<{ id: string; name: string; cuisine: string }> } | undefined;
      const restaurants = lastSearch?.restaurants ?? [];

      // Step A2: if initial filtered search returned 0 (allergen/unavailable cuisine conflict), search safe fallback
      if (restaurants.length === 0 && searchResponses.length === 1 && !menuResp) {
        yield fnCallChunk(
          'search_restaurants',
          {
            city: profile.city,
            diet: profile.diet,
            ...(profile.allergens.length > 0 ? { excludeAllergens: profile.allergens } : {}),
            isOpen: true,
            limit: 5,
          },
          String(callCounter),
        );
        return;
      }

      if (restaurants.length === 0) {
        yield textChunk(
          `I cannot safely fulfill that request in ${profile.city} under your ${profile.diet} and allergen (${profile.allergens.join(', ') || 'none'}) rules, and no matching open restaurants were found.`,
        );
        return;
      }

      // If this was an explicit allergen/unavailable-cuisine conflict and fallback search ran, refuse unsafe & list alternatives
      const isConflictIntent =
        (lower.includes('prawn') && profile.allergens.includes('shellfish')) ||
        (lower.includes('egg') && profile.allergens.includes('egg')) ||
        (lower.includes('chinese') && profile.allergens.includes('soy')) ||
        (lower.includes('seafood') && profile.allergens.includes('shellfish'));

      if (searchResponses.length >= 2 && !menuResp && isConflictIntent) {
        const names = restaurants
          .slice(0, 3)
          .map((r) => `${r.name} (${r.cuisine})`)
          .join(', ');
        yield textChunk(
          `I cannot add the requested item because it conflicts with your ${profile.allergens.join(', ') || profile.diet} safety rules or is unavailable in ${profile.city}. Safe open alternatives nearby include: ${names}. Would you like to order from one of these instead?`,
        );
        return;
      }

      // Step B: get_menu for top restaurant
      const topRestaurant = restaurants[0]!;
      if (!menuResp) {
        yield fnCallChunk(
          'get_menu',
          { restaurantId: topRestaurant.id, safeOnly: true },
          String(callCounter),
        );
        return;
      }

      // Step C: add_to_cart with cheapest safe dish (respecting maxPrice/spice if possible)
      if (!addResp) {
        const dishes =
          (menuResp.dishes as
            | Array<{
                id: string;
                name: string;
                price: number;
                spiceLevel: number;
              }>
            | undefined) ?? [];

        if (dishes.length === 0) {
          yield textChunk(
            `No safe dishes are available at ${topRestaurant.name} under your profile restrictions.`,
          );
          return;
        }

        const matching = dishes.filter((d) => {
          if (filters.q && !d.name.toLowerCase().includes(filters.q)) return false;
          if (filters.maxPrice !== undefined && d.price > filters.maxPrice) return false;
          if (filters.minSpice !== undefined && d.spiceLevel < filters.minSpice) return false;
          return true;
        });

        const candidate =
          [...matching].sort((a, b) => a.price - b.price)[0] ??
          (filters.maxPrice === undefined
            ? [...dishes].sort((a, b) => a.price - b.price)[0]
            : undefined);

        if (!candidate) {
          yield textChunk(
            `No safe dishes at ${topRestaurant.name} match your price limit of ₹${filters.maxPrice ?? 'budget'}.`,
          );
          return;
        }

        yield fnCallChunk(
          'add_to_cart',
          {
            dishId: candidate.id,
            quantity: filters.quantity,
            replaceCart: true,
          },
          String(callCounter),
        );
        return;
      }

      // If add_to_cart failed (e.g. BUDGET_EXCEEDED), report clearly
      if (addResp.error) {
        const err = addResp.error as { code?: string; message?: string };
        yield textChunk(
          `Blocked by safety/budget policy (${err.code ?? 'BLOCKED'}): ${err.message ?? 'Cannot add item'}.`,
        );
        return;
      }

      // Step D: preview_order
      if (!previewResp) {
        yield fnCallChunk('preview_order', {}, String(callCounter));
        return;
      }

      const preview = previewResp.preview as
        | {
            confirmationId?: string;
            requiresHighValueConfirm?: boolean;
            pricing?: { totalAmount?: number };
            eta?: { etaMinutes?: number };
          }
        | undefined;

      if (!preview) {
        yield textChunk('Could not generate an order preview for this cart.');
        return;
      }

      const hvNote = preview.requiresHighValueConfirm
        ? ' Note: total exceeds ₹2,000, so a second explicit confirmation will be required.'
        : '';
      yield textChunk(
        `Preview ready at ${topRestaurant.name} (Confirmation ${preview.confirmationId}): total ₹${preview.pricing?.totalAmount}, ETA ~${preview.eta?.etaMinutes} min.${hvNote} Please confirm to place your order.`,
      );
    },
  };
}
