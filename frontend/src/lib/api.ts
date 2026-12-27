import type {
  AgentStreamEvent,
  AgentTraceView,
  Allergen,
  AuthResponse,
  CartView,
  ConversationMessageView,
  ConversationSummary,
  DietType,
  MenuResponse,
  OrderConfirmationResult,
  OrderPreview,
  OrderView,
  RestaurantSearchItem,
  SafeUser,
} from '../types/commerce';

const API_BASE_URL =
  (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/+$/, '') ?? '';

export class ApiError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function buildUrl(
  path: string,
  query?: Record<string, string | number | boolean | undefined>,
): string {
  const base = API_BASE_URL ? `${API_BASE_URL}${path}` : path;
  if (!query) {
    return base;
  }
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v !== undefined && v !== '') {
      params.set(k, String(v));
    }
  }
  const qs = params.toString();
  return qs ? `${base}?${qs}` : base;
}

async function requestJson<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
    token?: string | null;
    body?: unknown;
    query?: Record<string, string | number | boolean | undefined>;
    signal?: AbortSignal;
  } = {},
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }

  const response = await fetch(buildUrl(path, options.query), {
    method: options.method ?? 'GET',
    headers,
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
    ...(options.signal ? { signal: options.signal } : {}),
  });

  const payload = await response.json().catch(() => null);

  if (!response.ok) {
    const errBody = payload as {
      error?: { code?: string; message?: string; details?: unknown };
    } | null;
    throw new ApiError(
      response.status,
      errBody?.error?.code ?? 'REQUEST_FAILED',
      errBody?.error?.message ?? `Request failed with status ${response.status}`,
      errBody?.error?.details,
    );
  }

  return payload as T;
}

export interface SearchRestaurantsParams {
  city?: string;
  cuisine?: string;
  q?: string;
  diet?: DietType;
  excludeAllergens?: Allergen[];
  maxPrice?: number;
  maxPriceBand?: number;
  minRating?: number;
  maxSpice?: number;
  isOpen?: boolean;
  sortBy?: 'rating' | 'price_band' | 'name';
  limit?: number;
  offset?: number;
}

export interface MenuQueryParams {
  diet?: DietType;
  excludeAllergens?: Allergen[];
  maxPrice?: number;
  maxSpice?: number;
  q?: string;
  safeOnly?: boolean;
  useProfile?: boolean;
}

export const commerceApi = {
  register(input: {
    email: string;
    password: string;
    name: string;
    city: string;
    diet: DietType;
    allergens: Allergen[];
    defaultAddress?: string;
    budget?: number | null;
  }) {
    return requestJson<AuthResponse>('/api/auth/register', {
      method: 'POST',
      body: input,
    });
  },

  login(input: { email: string; password: string }) {
    return requestJson<AuthResponse>('/api/auth/login', {
      method: 'POST',
      body: input,
    });
  },

  getMe(token: string) {
    return requestJson<{ user: SafeUser }>('/api/me', { token });
  },

  updateProfile(
    token: string,
    input: {
      diet?: DietType;
      allergens?: Allergen[];
      city?: string;
      defaultAddress?: string | null;
      budget?: number | null;
    },
  ) {
    return requestJson<{ user: SafeUser }>('/api/me/profile', {
      method: 'PATCH',
      token,
      body: input,
    });
  },

  searchRestaurants(params: SearchRestaurantsParams, token?: string | null) {
    return requestJson<{
      restaurants: RestaurantSearchItem[];
      pagination: { total: number; limit: number; offset: number };
    }>('/api/restaurants', {
      token,
      query: {
        city: params.city,
        cuisine: params.cuisine,
        q: params.q,
        diet: params.diet,
        excludeAllergens:
          params.excludeAllergens && params.excludeAllergens.length > 0
            ? params.excludeAllergens.join(',')
            : undefined,
        maxPrice: params.maxPrice,
        maxPriceBand: params.maxPriceBand,
        minRating: params.minRating,
        maxSpice: params.maxSpice,
        isOpen: params.isOpen,
        sortBy: params.sortBy,
        limit: params.limit,
        offset: params.offset,
      },
    });
  },

  getMenu(restaurantId: string, params: MenuQueryParams = {}, token?: string | null) {
    return requestJson<MenuResponse>(`/api/restaurants/${encodeURIComponent(restaurantId)}/menu`, {
      token,
      query: {
        diet: params.diet,
        excludeAllergens:
          params.excludeAllergens && params.excludeAllergens.length > 0
            ? params.excludeAllergens.join(',')
            : undefined,
        maxPrice: params.maxPrice,
        maxSpice: params.maxSpice,
        q: params.q,
        safeOnly: params.safeOnly,
        useProfile: params.useProfile,
      },
    });
  },

  getCart(token: string) {
    return requestJson<{ cart: CartView }>('/api/cart', { token });
  },

  addToCart(
    token: string,
    input: {
      dishId: string;
      quantity?: number;
      replaceCart?: boolean;
      allowBudgetOverride?: boolean;
    },
  ) {
    return requestJson<{ cart: CartView }>('/api/cart/items', {
      method: 'POST',
      token,
      body: input,
    });
  },

  updateCartItem(
    token: string,
    itemId: string,
    input: { quantity: number; allowBudgetOverride?: boolean },
  ) {
    return requestJson<{ cart: CartView }>(`/api/cart/items/${encodeURIComponent(itemId)}`, {
      method: 'PATCH',
      token,
      body: input,
    });
  },

  removeCartItem(token: string, itemId: string) {
    return requestJson<{ cart: CartView }>(`/api/cart/items/${encodeURIComponent(itemId)}`, {
      method: 'DELETE',
      token,
    });
  },

  clearCart(token: string) {
    return requestJson<{ cart: CartView }>('/api/cart', {
      method: 'DELETE',
      token,
    });
  },

  previewOrder(
    token: string,
    input: { deliveryAddress?: string; allowBudgetOverride?: boolean } = {},
  ) {
    return requestJson<{ preview: OrderPreview }>('/api/orders/preview', {
      method: 'POST',
      token,
      body: input,
    });
  },

  confirmPreview(token: string, confirmationId: string, highValueConfirm = false) {
    return requestJson<{ confirmation: OrderConfirmationResult }>(
      `/api/orders/confirmations/${encodeURIComponent(confirmationId)}/confirm`,
      {
        method: 'POST',
        token,
        body: { highValueConfirm },
      },
    );
  },

  placeOrder(token: string, input: { confirmationId: string; allowBudgetOverride?: boolean }) {
    return requestJson<{ order: OrderView }>('/api/orders', {
      method: 'POST',
      token,
      body: input,
    });
  },

  listOrders(token: string) {
    return requestJson<{ orders: OrderView[] }>('/api/orders', { token });
  },

  getOrder(token: string, orderId: string) {
    return requestJson<{ order: OrderView }>(`/api/orders/${encodeURIComponent(orderId)}`, {
      token,
    });
  },

  cancelOrder(token: string, orderId: string) {
    return requestJson<{ order: OrderView }>(`/api/orders/${encodeURIComponent(orderId)}/cancel`, {
      method: 'POST',
      token,
    });
  },

  listConversations(token: string) {
    return requestJson<{ conversations: ConversationSummary[] }>('/api/agent/conversations', {
      token,
    });
  },

  getConversation(token: string, conversationId: string) {
    return requestJson<{
      conversation: ConversationSummary & { messages: ConversationMessageView[] };
      traces: AgentTraceView[];
    }>(`/api/agent/conversations/${encodeURIComponent(conversationId)}`, { token });
  },

  deleteConversation(token: string, conversationId: string) {
    return requestJson<{ deleted: boolean; conversationId: string }>(
      `/api/agent/conversations/${encodeURIComponent(conversationId)}`,
      {
        method: 'DELETE',
        token,
      },
    );
  },

  listTraces(token: string, sessionId?: string) {
    return requestJson<{ traces: AgentTraceView[] }>('/api/agent/traces', {
      token,
      query: { sessionId },
    });
  },

  async streamAgentChat(params: {
    token: string;
    message: string;
    conversationId?: string;
    signal?: AbortSignal;
    onEvent: (event: AgentStreamEvent) => void;
  }): Promise<void> {
    const response = await fetch(buildUrl('/api/agent/chat'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
        Authorization: `Bearer ${params.token}`,
      },
      body: JSON.stringify({
        message: params.message,
        ...(params.conversationId ? { conversationId: params.conversationId } : {}),
        stream: true,
      }),
      signal: params.signal,
    });

    if (!response.ok) {
      const errJson = await response.json().catch(() => null);
      const errObj = (errJson as { error?: { code?: string; message?: string } } | null)?.error;
      throw new ApiError(
        response.status,
        errObj?.code ?? 'STREAM_FAILED',
        errObj?.message ?? `Chat stream failed with status ${response.status}`,
      );
    }

    const contentType = response.headers.get('content-type') ?? '';
    if (contentType.includes('application/json')) {
      const result = await response.json();
      params.onEvent({ type: 'done', result });
      return;
    }

    if (!response.body) {
      throw new ApiError(500, 'EMPTY_STREAM', 'Server returned an empty response stream');
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    const processChunkBlock = (block: string) => {
      const lines = block.split(/\r?\n/);
      const dataLines: string[] = [];
      for (const line of lines) {
        if (line.startsWith('data:')) {
          dataLines.push(line.slice(5).trimStart());
        }
      }
      if (dataLines.length === 0) {
        return;
      }
      const rawJson = dataLines.join('\n');
      const parsed = JSON.parse(rawJson) as AgentStreamEvent;
      params.onEvent(parsed);
    };

    while (true) {
      const { value, done } = await reader.read();
      if (done) {
        break;
      }
      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split(/\r?\n\r?\n/);
      buffer = blocks.pop() ?? '';
      for (const block of blocks) {
        if (block.trim()) {
          processChunkBlock(block);
        }
      }
    }

    if (buffer.trim()) {
      processChunkBlock(buffer);
    }
  },
};
