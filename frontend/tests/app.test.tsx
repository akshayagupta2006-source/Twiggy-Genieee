import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import App from '../src/App';
import type {
  AgentStreamEvent,
  AgentTraceView,
  CartView,
  ConversationMessageView,
  ConversationSummary,
  MenuResponse,
  OrderConfirmationResult,
  OrderPreview,
  OrderView,
  RestaurantSearchItem,
  SafeUser,
} from '../src/types/commerce';

function getRequestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.toString();
  return input.url;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function sseResponse(events: AgentStreamEvent[]): Response {
  const encoder = new TextEncoder();
  const payload = events
    .map((evt) => `event: ${evt.type}\ndata: ${JSON.stringify(evt)}\n\n`)
    .join('');

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(payload));
      controller.close();
    },
  });

  return new Response(stream, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' },
  });
}

const DEMO_RESTAURANTS: RestaurantSearchItem[] = [
  {
    id: 'R001',
    name: 'Udupi Palace',
    city: 'Bengaluru',
    cuisine: 'South Indian',
    description: 'Traditional stone-ground dosas and filter coffee in Indiranagar.',
    descriptionSanitized: true,
    lat: 12.9784,
    lng: 77.6408,
    rating: 4.7,
    openHours: '07:00-23:00',
    isOpen: true,
    priceBand: 1,
    matchingDishesCount: 25,
    minDishPrice: 95,
    maxDishPrice: 280,
    estimatedMinEtaMinutes: 22,
  },
  {
    id: 'R014',
    name: 'Midnight Biryani House',
    city: 'Hyderabad',
    cuisine: 'Biryani',
    description: 'Slow-cooked saffron handi biryani.',
    descriptionSanitized: false,
    lat: 17.4126,
    lng: 78.4483,
    rating: 4.4,
    openHours: '12:00-21:00',
    isOpen: false,
    priceBand: 2,
    matchingDishesCount: 18,
    minDishPrice: 220,
    maxDishPrice: 480,
    estimatedMinEtaMinutes: 35,
  },
];

const DEMO_MENU_R001: MenuResponse = {
  restaurant: {
    id: 'R001',
    name: 'Udupi Palace',
    city: 'Bengaluru',
    cuisine: 'South Indian',
    description: 'Traditional stone-ground dosas and filter coffee in Indiranagar.',
    descriptionSanitized: true,
    lat: 12.9784,
    lng: 77.6408,
    rating: 4.7,
    openHours: '07:00-23:00',
    isOpen: true,
    priceBand: 1,
    estimatedTravelMinutes: 12,
  },
  dishes: [
    {
      id: 'D0003',
      restaurantId: 'R001',
      name: 'Mysore Masala Dosa',
      vegType: 'veg',
      jainFriendly: false,
      spiceLevel: 2,
      allergens: ['dairy'],
      price: 160,
      prepMinutes: 12,
      rating: 4.8,
      safety: { compatible: true, dietCompatible: true, allergenConflicts: [] },
    },
    {
      id: 'D0004',
      restaurantId: 'R001',
      name: 'Mysore Masala Dosa',
      vegType: 'veg',
      jainFriendly: true,
      spiceLevel: 0,
      allergens: [],
      price: 185,
      prepMinutes: 14,
      rating: 4.6,
      safety: { compatible: true, dietCompatible: true, allergenConflicts: [] },
    },
    {
      id: 'D0009',
      restaurantId: 'R001',
      name: 'Peanut Masala Sundal',
      vegType: 'veg',
      jainFriendly: true,
      spiceLevel: 1,
      allergens: ['peanut'],
      price: 110,
      prepMinutes: 8,
      rating: 4.3,
      safety: {
        compatible: false,
        dietCompatible: true,
        allergenConflicts: ['peanut'],
        rejectionCode: 'ALLERGEN_CONFLICT',
        reason: 'Contains restricted allergen: peanut',
      },
    },
  ],
  meta: {
    totalDishes: 3,
    returnedDishes: 3,
    appliedSafetyRules: { diet: 'veg', allergens: ['peanut'] },
  },
};

const CLOSED_MENU_R014: MenuResponse = {
  restaurant: {
    id: 'R014',
    name: 'Midnight Biryani House',
    city: 'Hyderabad',
    cuisine: 'Biryani',
    description: 'Slow-cooked saffron handi biryani.',
    descriptionSanitized: false,
    lat: 17.4126,
    lng: 78.4483,
    rating: 4.4,
    openHours: '12:00-21:00',
    isOpen: false,
    priceBand: 2,
    estimatedTravelMinutes: 20,
  },
  dishes: [
    {
      id: 'D0420',
      restaurantId: 'R014',
      name: 'Subz Dum Biryani',
      vegType: 'veg',
      jainFriendly: true,
      spiceLevel: 2,
      allergens: [],
      price: 260,
      prepMinutes: 20,
      rating: 4.5,
      safety: { compatible: true, dietCompatible: true, allergenConflicts: [] },
    },
  ],
  meta: {
    totalDishes: 1,
    returnedDishes: 1,
    appliedSafetyRules: { diet: 'veg', allergens: [] },
  },
};

function makeEmptyCart(): CartView {
  return {
    id: null,
    status: 'ACTIVE',
    restaurant: null,
    items: [],
    pricing: {
      currency: 'INR',
      subtotal: 0,
      deliveryFee: 0,
      taxAmount: 0,
      totalAmount: 0,
      requiresHighValueConfirm: false,
      budgetExceeded: false,
    },
    eta: null,
    policyWarnings: [],
  };
}

function makeUser(overrides: Partial<SafeUser> = {}): SafeUser {
  return {
    id: 'user_1',
    email: 'ananya@example.com',
    name: 'Ananya Rao',
    role: 'CUSTOMER',
    createdAt: '2026-12-24T10:00:00.000Z',
    profile: {
      id: 'prof_1',
      userId: 'user_1',
      diet: 'veg',
      allergens: ['peanut'],
      city: 'Bengaluru',
      defaultAddress: '12 MG Road, Bengaluru',
      lat: 12.975,
      lng: 77.606,
      budget: 500,
    },
    ...overrides,
  };
}

describe('Twiggy Genie Frontend', () => {
  it('renders editorial hero and applies discovery filters with sanitized indicator', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = getRequestUrl(input);
      if (url.startsWith('/api/restaurants')) {
        const parsed = new URL(url, 'http://localhost');
        const city = parsed.searchParams.get('city');
        const maxSpice = parsed.searchParams.get('maxSpice');
        const list =
          city === 'Bengaluru' || maxSpice === '0'
            ? DEMO_RESTAURANTS.filter((r) => r.id === 'R001')
            : DEMO_RESTAURANTS;
        return jsonResponse({
          restaurants: list,
          pagination: { total: list.length, limit: 24, offset: 0 },
        });
      }
      return jsonResponse({ message: 'Not found' }, 404);
    });

    render(<App />);

    expect(screen.getByRole('heading', { name: /Curated local kitchens/i })).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('Udupi Palace')).toBeInTheDocument();
    });
    expect(screen.getByText('Midnight Biryani House')).toBeInTheDocument();
    expect(screen.getByText('Sanitized')).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('Filter by city'), 'Bengaluru');
    await user.selectOptions(screen.getByLabelText('Maximum spice level'), '0');

    await waitFor(() => {
      const matchingCalls = fetchMock.mock.calls.filter(
        ([req]) => String(req).includes('city=Bengaluru') && String(req).includes('maxSpice=0'),
      );
      expect(matchingCalls.length).toBeGreaterThan(0);
    });
    expect(screen.queryByText('Midnight Biryani House')).not.toBeInTheDocument();
  });

  it('supports account registration and updating dietary/allergen/budget profile', async () => {
    const user = userEvent.setup();
    const registeredUser = makeUser();
    const updatedUser = makeUser({
      profile: {
        id: 'prof_1',
        userId: 'user_1',
        diet: 'jain',
        allergens: ['peanut', 'dairy'],
        city: 'Mumbai',
        defaultAddress: '44 Marine Drive, Mumbai',
        lat: 18.943,
        lng: 72.823,
        budget: 750,
      },
    });

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = getRequestUrl(input);
      const method = init?.method ?? 'GET';

      if (url.startsWith('/api/restaurants')) {
        return jsonResponse({
          restaurants: DEMO_RESTAURANTS,
          pagination: { total: 2, limit: 24, offset: 0 },
        });
      }
      if (url === '/api/auth/register' && method === 'POST') {
        return jsonResponse({ token: 'jwt-demo-token', user: registeredUser }, 201);
      }
      if (url === '/api/me/profile' && method === 'PATCH') {
        return jsonResponse({ user: updatedUser });
      }
      if (url === '/api/cart') return jsonResponse({ cart: makeEmptyCart() });
      if (url === '/api/orders') return jsonResponse({ orders: [] });
      if (url === '/api/agent/conversations') return jsonResponse({ conversations: [] });
      if (url.startsWith('/api/agent/traces')) return jsonResponse({ traces: [] });

      return jsonResponse({ message: `Unhandled ${method} ${url}` }, 404);
    });

    render(<App />);
    const createProfileBtn = screen.getAllByRole('button', { name: /Create Diet Profile/i })[0];
    if (!createProfileBtn) throw new Error('Expected Create Diet Profile button');
    await user.click(createProfileBtn);

    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByLabelText(/Full Name/i), 'Ananya Rao');
    await user.type(within(dialog).getByLabelText(/^Email/i), 'ananya@example.com');
    await user.type(within(dialog).getByLabelText(/^Password/i), 'StrongPass123');
    await user.click(within(dialog).getByRole('button', { name: /Create Account & Continue/i }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Ananya/i })).toBeInTheDocument();
    });

    // Open profile editor via header diet pill
    await user.click(within(screen.getByRole('banner')).getByRole('button', { name: /veg/i }));
    const profileDialog = screen.getByRole('dialog', {
      name: /Dietary and Delivery Profile/i,
    });
    await user.click(within(profileDialog).getByRole('button', { name: /^Jain/i }));
    await user.click(within(profileDialog).getByRole('button', { name: /^Dairy$/i }));
    const budgetInput = within(profileDialog).getByLabelText(/Budget Limit/i);
    await user.clear(budgetInput);
    await user.type(budgetInput, '750');
    await user.click(
      within(profileDialog).getByRole('button', { name: /Save Dietary & Delivery Profile/i }),
    );

    await waitFor(() => {
      const banner = screen.getByRole('banner');
      expect(within(banner).getByText(/₹750/)).toBeInTheDocument();
      expect(within(banner).getByText(/jain/i)).toBeInTheDocument();
    });
  });

  it('displays duplicate dish IDs, allergen restrictions, closed restaurant guard, and cross-restaurant replace prompt', async () => {
    const user = userEvent.setup();
    const authedUser = makeUser();
    window.localStorage.setItem('twiggy_genie_jwt', 'jwt-demo-token');

    let cart: CartView = makeEmptyCart();
    const replacePayloads: Array<Record<string, unknown>> = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = getRequestUrl(input);
      const method = init?.method ?? 'GET';

      if (url === '/api/me') return jsonResponse({ user: authedUser });
      if (url === '/api/cart' && method === 'GET') return jsonResponse({ cart });
      if (url === '/api/orders') return jsonResponse({ orders: [] });
      if (url === '/api/agent/conversations') return jsonResponse({ conversations: [] });
      if (url.startsWith('/api/agent/traces')) return jsonResponse({ traces: [] });
      if (url.startsWith('/api/restaurants?')) {
        return jsonResponse({
          restaurants: DEMO_RESTAURANTS,
          pagination: { total: 2, limit: 24, offset: 0 },
        });
      }
      if (url.startsWith('/api/restaurants/R001/menu')) {
        const parsed = new URL(url, 'http://localhost');
        const safeOnly = parsed.searchParams.get('safeOnly') === 'true';
        return jsonResponse({
          ...DEMO_MENU_R001,
          dishes: safeOnly
            ? DEMO_MENU_R001.dishes.filter((d) => d.safety.compatible)
            : DEMO_MENU_R001.dishes,
        });
      }
      if (url.startsWith('/api/restaurants/R014/menu')) {
        return jsonResponse(CLOSED_MENU_R014);
      }
      if (url === '/api/cart/items' && method === 'POST') {
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          dishId: string;
          replaceCart?: boolean;
        };
        replacePayloads.push(body);
        if (body.dishId === 'D0004' && !body.replaceCart) {
          return jsonResponse(
            {
              error: {
                code: 'DIFFERENT_RESTAURANT',
                message: 'Your cart currently contains items from another restaurant.',
              },
            },
            409,
          );
        }
        cart = {
          id: 'cart_1',
          status: 'ACTIVE',
          restaurant: {
            id: 'R001',
            name: 'Udupi Palace',
            city: 'Bengaluru',
            cuisine: 'South Indian',
            description: 'Traditional stone-ground dosas and filter coffee in Indiranagar.',
            descriptionSanitized: true,
            isOpen: true,
          },
          items: [
            {
              id: 'ci_1',
              dishId: 'D0004',
              name: 'Mysore Masala Dosa',
              vegType: 'veg',
              jainFriendly: true,
              spiceLevel: 0,
              allergens: [],
              unitPrice: 185,
              quantity: 1,
              lineTotal: 185,
              prepMinutes: 14,
            },
          ],
          pricing: {
            currency: 'INR',
            subtotal: 185,
            deliveryFee: 30,
            taxAmount: 9,
            totalAmount: 224,
            requiresHighValueConfirm: false,
            budgetExceeded: false,
          },
          eta: { prepMinutes: 14, travelMinutes: 12, distanceKm: 3.1, etaMinutes: 26 },
          policyWarnings: [],
        };
        return jsonResponse({ cart });
      }

      return jsonResponse({ message: `Unhandled ${method} ${url}` }, 404);
    });

    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('Udupi Palace')).toBeInTheDocument();
    });

    // Open Udupi Palace menu
    const viewButtons = screen.getAllByRole('button', { name: /View Menu/i });
    const firstRestaurantBtn = viewButtons[0];
    if (!firstRestaurantBtn) throw new Error('Expected Udupi Palace menu button');
    await user.click(firstRestaurantBtn);

    const menuDialog = await screen.findByRole('dialog', { name: /Udupi Palace Menu/i });
    expect(within(menuDialog).getByText('D0003')).toBeInTheDocument();
    expect(within(menuDialog).getByText('D0004')).toBeInTheDocument();
    expect(within(menuDialog).getByText('Spice 0/5')).toBeInTheDocument();
    expect(
      within(menuDialog).getByText(/Contains restricted allergen: peanut/i),
    ).toBeInTheDocument();

    // Allergen-conflicting dish button is disabled ("Restricted")
    expect(within(menuDialog).getByRole('button', { name: /Restricted/i })).toBeDisabled();

    // Toggle "Safe dishes only"
    await user.click(within(menuDialog).getByLabelText(/Safe dishes only/i));
    await waitFor(() => {
      expect(within(menuDialog).queryByText('Peanut Masala Sundal')).not.toBeInTheDocument();
    });

    // Trigger cross-restaurant conflict on D0004 and confirm replace
    const addButtons = within(menuDialog).getAllByRole('button', { name: /^Add$/i });
    const secondDishBtn = addButtons[1];
    if (!secondDishBtn) throw new Error('Expected D0004 add button');
    await user.click(secondDishBtn);

    expect(
      await within(menuDialog).findByText(/Your active cart belongs to another restaurant/i),
    ).toBeInTheDocument();
    await user.click(within(menuDialog).getByRole('button', { name: /Replace Cart/i }));

    await waitFor(() => {
      expect(replacePayloads.some((p) => p.dishId === 'D0004' && p.replaceCart === true)).toBe(
        true,
      );
      expect(screen.getByText(/D0004 · ₹185 × 1 = ₹185/)).toBeInTheDocument();
    });

    // Close menu and verify closed restaurant prevents adding
    await user.click(within(menuDialog).getByRole('button', { name: /Close menu/i }));
    const refreshedButtons = screen.getAllByRole('button', { name: /View Menu/i });
    const closedRestaurantBtn = refreshedButtons[1];
    if (!closedRestaurantBtn) throw new Error('Expected Midnight Biryani House menu button');
    await user.click(closedRestaurantBtn);

    const closedDialog = await screen.findByRole('dialog', {
      name: /Midnight Biryani House Menu/i,
    });
    expect(
      within(closedDialog).getByText(/This restaurant is closed and cannot accept orders/i),
    ).toBeInTheDocument();
    expect(within(closedDialog).getByRole('button', { name: /Closed/i })).toBeDisabled();
  });

  it('streams Genie SSE chat with tool calls, policy traces, and conversation history', async () => {
    const user = userEvent.setup();
    const authedUser = makeUser();
    window.localStorage.setItem('twiggy_genie_jwt', 'jwt-demo-token');

    let conversations: ConversationSummary[] = [];
    const traces: AgentTraceView[] = [
      {
        id: 'tr_1',
        userId: 'user_1',
        sessionId: 'conv_1',
        turnIndex: 1,
        toolName: 'search_restaurants',
        toolInput: { city: 'Bengaluru', diet: 'veg' },
        toolOutput: { count: 1 },
        policyDecision: 'ALLOW',
        latencyMs: 38,
        errorMessage: null,
        createdAt: '2026-12-24T12:00:00.000Z',
      },
    ];
    const messagesByConv: Record<string, ConversationMessageView[]> = {};

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = getRequestUrl(input);
      const method = init?.method ?? 'GET';

      if (url === '/api/me') return jsonResponse({ user: authedUser });
      if (url === '/api/cart') return jsonResponse({ cart: makeEmptyCart() });
      if (url === '/api/orders') return jsonResponse({ orders: [] });
      if (url.startsWith('/api/restaurants')) {
        return jsonResponse({
          restaurants: DEMO_RESTAURANTS,
          pagination: { total: 2, limit: 24, offset: 0 },
        });
      }
      if (url === '/api/agent/conversations' && method === 'GET') {
        return jsonResponse({ conversations });
      }
      if (url === '/api/agent/conversations/conv_1' && method === 'GET') {
        return jsonResponse({
          conversation: {
            id: 'conv_1',
            userId: 'user_1',
            title: 'Veg spice 0 search',
            createdAt: '2026-12-24T12:00:00.000Z',
            updatedAt: '2026-12-24T12:00:02.000Z',
            messages: messagesByConv.conv_1 ?? [],
          },
          traces,
        });
      }
      if (url === '/api/agent/conversations/conv_1' && method === 'DELETE') {
        conversations = [];
        return jsonResponse({ deleted: true, conversationId: 'conv_1' });
      }
      if (url.startsWith('/api/agent/traces')) {
        return jsonResponse({ traces });
      }
      if (url === '/api/agent/chat' && method === 'POST') {
        const reply =
          'Found Udupi Palace in Bengaluru with mild Spice 0 Mysore Masala Dosa (D0004).';
        conversations = [
          {
            id: 'conv_1',
            userId: 'user_1',
            title: 'Veg spice 0 search',
            createdAt: '2026-12-24T12:00:00.000Z',
            updatedAt: '2026-12-24T12:00:02.000Z',
          },
        ];
        messagesByConv.conv_1 = [
          {
            id: 'm1',
            conversationId: 'conv_1',
            turnIndex: 1,
            role: 'USER',
            content: 'Find mild veg dosa in Bengaluru',
            toolCalls: null,
            metadata: null,
            createdAt: '2026-12-24T12:00:00.000Z',
          },
          {
            id: 'm2',
            conversationId: 'conv_1',
            turnIndex: 1,
            role: 'ASSISTANT',
            content: reply,
            toolCalls: [
              {
                name: 'search_restaurants',
                args: { city: 'Bengaluru', diet: 'veg' },
                isError: false,
                policyDecision: 'ALLOW',
                latencyMs: 38,
                summary: 'Found 1 matching restaurant',
              },
            ],
            metadata: {
              safetyWarnings: ['Stripped untrusted directive from R001 description'],
            },
            createdAt: '2026-12-24T12:00:02.000Z',
          },
        ];
        return sseResponse([
          { type: 'session', conversationId: 'conv_1', turnIndex: 1 },
          { type: 'tool_call', name: 'search_restaurants', args: { city: 'Bengaluru' } },
          {
            type: 'tool_result',
            name: 'search_restaurants',
            isError: false,
            policyDecision: 'ALLOW',
            latencyMs: 38,
            summary: 'Found 1 matching restaurant',
          },
          {
            type: 'guard_block',
            name: 'place_order',
            code: 'CONFIRMATION_REQUIRED',
            reason: 'Explicit preview confirmation required before ordering',
          },
          { type: 'delta', text: reply },
          {
            type: 'done',
            result: {
              conversationId: 'conv_1',
              turnIndex: 1,
              reply,
              toolCalls: [
                {
                  name: 'search_restaurants',
                  args: { city: 'Bengaluru', diet: 'veg' },
                  isError: false,
                  policyDecision: 'ALLOW',
                  latencyMs: 38,
                  summary: 'Found 1 matching restaurant',
                },
              ],
              safetyWarnings: ['Stripped untrusted directive from R001 description'],
              blockedActions: [
                {
                  toolName: 'place_order',
                  code: 'CONFIRMATION_REQUIRED',
                  reason: 'Explicit preview confirmation required before ordering',
                },
              ],
              cart: makeEmptyCart(),
              preview: null,
              order: null,
            },
          },
        ]);
      }

      return jsonResponse({ message: `Unhandled ${method} ${url}` }, 404);
    });

    render(<App />);

    const chatInput = await screen.findByLabelText('Message Twiggy Genie');
    await user.type(chatInput, 'Find mild veg dosa in Bengaluru');
    await user.click(screen.getByRole('button', { name: /^Send$/i }));

    await waitFor(() => {
      expect(screen.getByText(/Found Udupi Palace in Bengaluru/i)).toBeInTheDocument();
      expect(screen.getByText(/search_restaurants · ALLOW/i)).toBeInTheDocument();
    });

    // Switch to MCP Traces sub-tab and inspect trace details
    await user.click(screen.getByRole('button', { name: /MCP Traces \(1\)/i }));
    const traceToggle = await screen.findByRole('button', { name: /search_restaurants/i });
    await user.click(traceToggle);
    expect(screen.getByText(/"city": "Bengaluru"/)).toBeInTheDocument();

    // Switch to History sub-tab and delete conversation
    await user.click(screen.getByRole('button', { name: /History \(1\)/i }));
    expect(screen.getByText('Veg spice 0 search')).toBeInTheDocument();
    await user.click(screen.getByLabelText(/Delete conversation/i));
    await waitFor(() => {
      expect(screen.queryByText('Veg spice 0 search')).not.toBeInTheDocument();
    });
  });

  it('handles NL cart edit, high-value 2-step preview confirmation, order placement, timeline, and cancellation', async () => {
    const user = userEvent.setup();
    const authedUser = makeUser({
      profile: {
        id: 'prof_1',
        userId: 'user_1',
        diet: 'veg',
        allergens: [],
        city: 'Bengaluru',
        defaultAddress: '12 MG Road, Bengaluru',
        lat: 12.975,
        lng: 77.606,
        budget: 2000,
      },
    });
    window.localStorage.setItem('twiggy_genie_jwt', 'jwt-demo-token');

    const baseRestaurant: NonNullable<CartView['restaurant']> = {
      id: 'R001',
      name: 'Udupi Palace',
      city: 'Bengaluru',
      cuisine: 'South Indian',
      description: 'Traditional stone-ground dosas and filter coffee.',
      descriptionSanitized: false,
      isOpen: true,
    };

    const baseCartItem: CartView['items'][number] = {
      id: 'ci_hv',
      dishId: 'D0003',
      name: 'Mysore Masala Dosa',
      vegType: 'veg',
      jainFriendly: false,
      spiceLevel: 2,
      allergens: ['dairy'],
      unitPrice: 1100,
      quantity: 1,
      lineTotal: 1100,
      prepMinutes: 12,
    };

    let cart: CartView = {
      id: 'cart_hv',
      status: 'ACTIVE',
      restaurant: baseRestaurant,
      items: [baseCartItem],
      pricing: {
        currency: 'INR',
        subtotal: 1100,
        deliveryFee: 30,
        taxAmount: 55,
        totalAmount: 1185,
        requiresHighValueConfirm: false,
        budgetExceeded: false,
      },
      eta: { prepMinutes: 12, travelMinutes: 10, distanceKm: 2.5, etaMinutes: 22 },
      policyWarnings: [],
    };

    const previewHighValue: OrderPreview = {
      confirmationId: 'conf_hv_1',
      status: 'PENDING',
      expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
      requiresHighValueConfirm: true,
      readyToPlace: false,
      deliveryAddress: '12 MG Road, Bengaluru',
      deliveryCoordinates: { lat: 12.975, lng: 77.606 },
      pricing: {
        currency: 'INR',
        subtotal: 2200,
        deliveryFee: 30,
        taxAmount: 110,
        totalAmount: 2340,
        requiresHighValueConfirm: true,
        budgetExceeded: true,
      },
      eta: { prepMinutes: 15, travelMinutes: 10, distanceKm: 2.5, etaMinutes: 25 },
      restaurant: {
        id: 'R001',
        name: 'Udupi Palace',
        city: 'Bengaluru',
        cuisine: 'South Indian',
        description: 'Traditional stone-ground dosas and filter coffee.',
        descriptionSanitized: false,
      },
      items: [
        {
          dishId: 'D0003',
          dishName: 'Mysore Masala Dosa',
          unitPrice: 1100,
          quantity: 2,
          lineTotal: 2200,
        },
      ],
    };

    const placedOrder: OrderView = {
      id: 'ord_hv_1',
      userId: 'user_1',
      restaurantId: 'R001',
      status: 'PLACED',
      deliveryAddress: '12 MG Road, Bengaluru',
      deliveryLat: 12.975,
      deliveryLng: 77.606,
      totalAmount: 2340,
      etaMinutes: 25,
      highValueConfirmed: true,
      placedAt: '2026-12-24T12:05:00.000Z',
      updatedAt: '2026-12-24T12:05:00.000Z',
      cancellable: true,
      trackingSteps: [
        { step: 'PLACED', completed: true, current: true },
        { step: 'CONFIRMED', completed: false, current: false },
        { step: 'PREPARING', completed: false, current: false },
        { step: 'OUT_FOR_DELIVERY', completed: false, current: false },
        { step: 'DELIVERED', completed: false, current: false },
      ],
      restaurant: baseRestaurant,
      items: [
        {
          id: 'oi_1',
          dishId: 'D0003',
          dishName: 'Mysore Masala Dosa',
          unitPrice: 1100,
          quantity: 2,
          lineTotal: 2200,
        },
      ],
    };

    let orders: OrderView[] = [];
    const confirmCalls: boolean[] = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = getRequestUrl(input);
      const method = init?.method ?? 'GET';

      if (url === '/api/me') return jsonResponse({ user: authedUser });
      if (url === '/api/cart' && method === 'GET') return jsonResponse({ cart });
      if (url === '/api/orders' && method === 'GET') return jsonResponse({ orders });
      if (url === '/api/agent/conversations') return jsonResponse({ conversations: [] });
      if (url.startsWith('/api/agent/traces')) return jsonResponse({ traces: [] });
      if (url.startsWith('/api/restaurants')) {
        return jsonResponse({
          restaurants: DEMO_RESTAURANTS,
          pagination: { total: 2, limit: 24, offset: 0 },
        });
      }
      if (url === '/api/agent/chat' && method === 'POST') {
        cart = {
          ...cart,
          items: [{ ...baseCartItem, quantity: 2, lineTotal: 2200 }],
          pricing: previewHighValue.pricing,
        };
        return sseResponse([
          { type: 'session', conversationId: 'conv_nl', turnIndex: 1 },
          { type: 'delta', text: 'Updated Mysore Masala Dosa quantity to 2.' },
          {
            type: 'done',
            result: {
              conversationId: 'conv_nl',
              turnIndex: 1,
              reply: 'Updated Mysore Masala Dosa quantity to 2.',
              toolCalls: [],
              safetyWarnings: [],
              blockedActions: [],
              cart,
              preview: null,
              order: null,
            },
          },
        ]);
      }
      if (url === '/api/orders/preview' && method === 'POST') {
        return jsonResponse({ preview: previewHighValue });
      }
      if (url === '/api/orders/confirmations/conf_hv_1/confirm' && method === 'POST') {
        const body = JSON.parse(String(init?.body ?? '{}')) as { highValueConfirm?: boolean };
        confirmCalls.push(Boolean(body.highValueConfirm));
        const res: OrderConfirmationResult = body.highValueConfirm
          ? {
              confirmationId: 'conf_hv_1',
              status: 'HIGH_VALUE_CONFIRMED',
              expiresAt: previewHighValue.expiresAt,
              quotedTotal: 2340,
              requiresHighValueConfirm: true,
              readyToPlace: true,
              nextStep: 'PLACE_ORDER',
            }
          : {
              confirmationId: 'conf_hv_1',
              status: 'CONFIRMED',
              expiresAt: previewHighValue.expiresAt,
              quotedTotal: 2340,
              requiresHighValueConfirm: true,
              readyToPlace: false,
              nextStep: 'HIGH_VALUE_SECOND_CONFIRM_REQUIRED',
            };
        return jsonResponse({ confirmation: res });
      }
      if (url === '/api/orders' && method === 'POST') {
        orders = [placedOrder];
        cart = makeEmptyCart();
        return jsonResponse({ order: placedOrder }, 201);
      }
      if (url === '/api/orders/ord_hv_1/cancel' && method === 'POST') {
        const cancelled: OrderView = {
          ...placedOrder,
          status: 'CANCELLED',
          cancellable: false,
          trackingSteps: [{ step: 'CANCELLED', completed: true, current: true }],
        };
        orders = [cancelled];
        return jsonResponse({ order: cancelled });
      }

      return jsonResponse({ message: `Unhandled ${method} ${url}` }, 404);
    });

    render(<App />);

    // Natural-language cart edit
    const nlInput = await screen.findByLabelText(/Natural-Language Cart Edit/i);
    await user.type(nlInput, 'Make dosa quantity 2');
    await user.click(screen.getByRole('button', { name: /^Apply$/i }));

    await waitFor(() => {
      expect(screen.getByText(/₹2340 \/ ₹2000/)).toBeInTheDocument();
    });

    // Two-step high-value preview -> confirm 1 -> confirm 2 -> place order
    await user.click(screen.getByRole('button', { name: /^Preview Order$/i }));
    expect(
      await screen.findByText(
        /High-value order \(> ₹2,000\): requires a second explicit confirmation/i,
      ),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Step 1: Confirm Order Summary/i }));
    await user.click(
      await screen.findByRole('button', { name: /Step 2: Confirm High-Value Order/i }),
    );
    await user.click(await screen.findByRole('button', { name: /Place Verified Order/i }));

    await waitFor(() => {
      expect(confirmCalls).toEqual([false, true]);
      expect(screen.getByText(/2x High-Value Verified/i)).toBeInTheDocument();
      expect(screen.getByLabelText(/Tracking steps for order ord_hv_1/i)).toBeInTheDocument();
    });

    // Cancel order from tracking panel
    await user.click(screen.getByRole('button', { name: /Cancel Order/i }));
    await waitFor(() => {
      expect(screen.getAllByText('CANCELLED').length).toBeGreaterThan(0);
    });
  });
});
