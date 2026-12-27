import type http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { FunctionCall } from '@google/genai';
import { createMcpHttpApp, type McpHttpAppInstance } from '@twiggy-genie/mcp-server/http-app';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  type GenieModelChunk,
  type GenieModelClient,
  type GenieModelGenerateParams,
} from '../src/agent/gemini-client.js';
import { connectMcpHttpBridge } from '../src/agent/mcp-client.js';
import { createApp } from '../src/app.js';
import type { OrderJobProducer } from '../src/queues/job-queue.js';
import { createInMemoryCommerceRepository } from './helpers/in-memory-commerce-repo.js';

type ScriptStep = (params: GenieModelGenerateParams, roundIndex: number) => GenieModelChunk[];

function createScriptedModelClient(steps: ScriptStep[]): GenieModelClient {
  let stepIdx = 0;

  return {
    async *streamTurn(params: GenieModelGenerateParams): AsyncIterable<GenieModelChunk> {
      const step = steps[stepIdx];
      stepIdx++;
      if (!step) {
        throw new Error(`Unexpected model turn at index ${stepIdx - 1}`);
      }
      const chunks = step(params, stepIdx - 1);
      for (const chunk of chunks) {
        yield chunk;
      }
    },
  };
}

function getLastUserFunctionResponses(
  params: GenieModelGenerateParams,
): Array<{ id?: string; name?: string; response?: Record<string, unknown> }> {
  const last = params.contents[params.contents.length - 1];
  return (last?.parts ?? [])
    .map((p) => p.functionResponse)
    .filter((fr): fr is NonNullable<typeof fr> => Boolean(fr));
}

function makeFunctionCallChunk(
  calls: Array<{ id: string; name: string; args: Record<string, unknown> }>,
): GenieModelChunk {
  const functionCalls: FunctionCall[] = calls.map((c) => ({
    id: c.id,
    name: c.name,
    args: c.args,
  }));
  return {
    functionCalls,
    modelContent: {
      role: 'model',
      parts: functionCalls.map((fc) => ({ functionCall: fc })),
    },
  };
}

async function registerCustomer(
  app: ReturnType<typeof createApp>,
  overrides: Partial<{
    email: string;
    name: string;
    city: string;
    diet: 'veg' | 'jain' | 'eggetarian' | 'nonveg';
    allergens: string[];
    defaultAddress: string;
    budget: number | null;
  }> = {},
) {
  const res = await request(app)
    .post('/api/auth/register')
    .send({
      email: overrides.email ?? `agent-${Math.random().toString(36).slice(2)}@test.local`,
      password: 'StrongPassword123!',
      name: overrides.name ?? 'Agent User',
      city: overrides.city ?? 'Bengaluru',
      diet: overrides.diet ?? 'veg',
      allergens: overrides.allergens ?? [],
      defaultAddress: overrides.defaultAddress ?? '12 MG Road, Bengaluru',
      ...(overrides.budget !== undefined ? { budget: overrides.budget } : {}),
    });
  expect(res.status).toBe(201);
  return {
    token: res.body.token as string,
    userId: res.body.user.id as string,
  };
}

describe('Phase 5 Gemini Genie Agent + Authenticated MCP Streamable HTTP', () => {
  let repo: ReturnType<typeof createInMemoryCommerceRepository>;
  let mcpApp: McpHttpAppInstance;
  let mcpServer: http.Server;
  let mcpServerUrl: string;
  let enqueuedOrders: string[];
  let scheduledExpiries: string[];
  let jobProducer: OrderJobProducer;

  beforeEach(async () => {
    delete process.env.CONFIRMATION_TTL_MS;
    repo = createInMemoryCommerceRepository();
    enqueuedOrders = [];
    scheduledExpiries = [];

    jobProducer = {
      async enqueueOrderLifecycle(orderId) {
        enqueuedOrders.push(orderId);
      },
      async scheduleConfirmationExpiry(confirmationId) {
        scheduledExpiries.push(confirmationId);
      },
      async close() {
        // No-op
      },
    };

    mcpApp = createMcpHttpApp({
      repository: repo,
      host: '127.0.0.1',
      jobProducer,
    });

    await new Promise<void>((resolve) => {
      mcpServer = mcpApp.app.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = mcpServer.address() as AddressInfo;
    mcpServerUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterEach(async () => {
    delete process.env.CONFIRMATION_TTL_MS;
    await mcpApp.close();
    await new Promise<void>((resolve, reject) => {
      mcpServer.close((err) => (err ? reject(err) : resolve()));
    });
  });

  it('connects to authenticated MCP /mcp and converts all 8 tools via @google/genai mcpToTool', async () => {
    const baseApp = createApp({ repository: repo });
    const user = await registerCustomer(baseApp);

    const bridge = await connectMcpHttpBridge({
      mcpServerUrl,
      userToken: user.token,
    });

    try {
      const geminiTools = await bridge.getGeminiTools();
      expect(geminiTools).toHaveLength(1);
      const declNames = (geminiTools[0]?.functionDeclarations ?? []).map((d) => d.name).sort();
      expect(declNames).toEqual([
        'add_to_cart',
        'cancel_order',
        'get_menu',
        'place_order',
        'preview_order',
        'search_restaurants',
        'track_order',
        'view_cart',
      ]);
    } finally {
      await bridge.close();
    }
  });

  it('executes full multi-turn ordering, cart edits, preview confirmation, tracking, cancellation, and SSE streaming', async () => {
    let latestConfirmationId = '';
    let latestOrderId = '';

    const modelClient = createScriptedModelClient([
      // Turn 1 round 0 -> search_restaurants
      (params) => {
        expect(params.tools[0]?.functionDeclarations).toHaveLength(8);
        return [
          makeFunctionCallChunk([
            {
              id: 'fc-1',
              name: 'search_restaurants',
              args: { city: 'Bengaluru', cuisine: 'South Indian', isOpen: true, useProfile: true },
            },
          ]),
        ];
      },
      // Turn 1 round 1 -> get_menu on R001
      () => [
        makeFunctionCallChunk([
          {
            id: 'fc-2',
            name: 'get_menu',
            args: { restaurantId: 'R001', safeOnly: true, useProfile: true },
          },
        ]),
      ],
      // Turn 1 round 2 -> add_to_cart D0001 x2
      () => [
        makeFunctionCallChunk([
          {
            id: 'fc-3',
            name: 'add_to_cart',
            args: { dishId: 'D0001', quantity: 2 },
          },
        ]),
      ],
      // Turn 1 round 3 -> text response
      () => [
        { textDelta: 'Added 2x Mysore Masala Dosa ' },
        { textDelta: 'from Chaat Hub 1 to your cart (Rs.686). Would you like to edit or preview?' },
      ],
      // Turn 2 (cart edit + preview) round 0 -> add_to_cart mode=set qty=1
      () => [
        makeFunctionCallChunk([
          {
            id: 'fc-4',
            name: 'add_to_cart',
            args: { mode: 'set', dishId: 'D0001', quantity: 1 },
          },
        ]),
      ],
      // Turn 2 round 1 -> view_cart + preview_order
      () => [
        makeFunctionCallChunk([
          { id: 'fc-5', name: 'view_cart', args: {} },
          { id: 'fc-6', name: 'preview_order', args: {} },
        ]),
      ],
      // Turn 2 round 2 -> summarize preview & ask explicit confirmation
      (params) => {
        const responses = getLastUserFunctionResponses(params);
        const previewResp = responses.find((r) => r.name === 'preview_order')?.response as {
          output?: { preview?: { confirmationId?: string } };
        };
        latestConfirmationId = previewResp?.output?.preview?.confirmationId ?? '';
        expect(latestConfirmationId).toBeTruthy();
        return [
          {
            textDelta:
              'Order preview: 1x Mysore Masala Dosa from Chaat Hub 1, total Rs.343. Please confirm to place your order.',
          },
        ];
      },
      // Turn 3 (user confirms) round 0 -> place_order
      () => [
        makeFunctionCallChunk([
          {
            id: 'fc-7',
            name: 'place_order',
            args: { confirmationId: latestConfirmationId, confirmed: true },
          },
        ]),
      ],
      // Turn 3 round 1 -> reply with order ID
      (params) => {
        const responses = getLastUserFunctionResponses(params);
        const placeResp = responses.find((r) => r.name === 'place_order')?.response as {
          output?: { order?: { id?: string } };
        };
        latestOrderId = placeResp?.output?.order?.id ?? '';
        expect(latestOrderId).toBeTruthy();
        return [{ textDelta: `Order ${latestOrderId} placed! Total Rs.343.` }];
      },
      // Turn 4 (track) round 0 -> track_order
      () => [
        makeFunctionCallChunk([
          {
            id: 'fc-8',
            name: 'track_order',
            args: { orderId: latestOrderId },
          },
        ]),
      ],
      // Turn 4 round 1 -> tracking summary
      () => [{ textDelta: `Order ${latestOrderId} is currently PLACED.` }],
      // Turn 5 (cancel) round 0 -> cancel_order
      () => [
        makeFunctionCallChunk([
          {
            id: 'fc-9',
            name: 'cancel_order',
            args: { orderId: latestOrderId },
          },
        ]),
      ],
      // Turn 5 round 1 -> cancelled summary
      () => [{ textDelta: `Order ${latestOrderId} has been CANCELLED.` }],
    ]);

    const app = createApp({
      repository: repo,
      jobProducer,
      agentDeps: {
        modelClient,
        mcpServerUrl,
      },
    });

    const userA = await registerCustomer(app, { diet: 'veg', allergens: ['peanut'] });
    const userB = await registerCustomer(app, { diet: 'veg', allergens: [] });

    // Turn 1
    const t1 = await request(app)
      .post('/api/agent/chat')
      .set('Authorization', `Bearer ${userA.token}`)
      .send({ message: 'Find South Indian in Bengaluru and add 2 Mysore Masala Dosa' });
    expect(t1.status).toBe(200);
    expect(t1.body.cart.items[0].quantity).toBe(2);
    expect(t1.body.cart.pricing.totalAmount).toBe(686);
    const conversationId = t1.body.conversationId as string;

    // Turn 2: Cart edit + Preview
    const t2 = await request(app)
      .post('/api/agent/chat')
      .set('Authorization', `Bearer ${userA.token}`)
      .send({ conversationId, message: 'Change Mysore Masala Dosa to 1 and preview my order' });
    expect(t2.status).toBe(200);
    expect(t2.body.cart.items[0].quantity).toBe(1);
    expect(t2.body.preview.confirmationId).toBe(latestConfirmationId);
    expect(scheduledExpiries).toContain(latestConfirmationId);

    // Turn 3: Confirm & Place via SSE Streaming
    const t3Sse = await request(app)
      .post('/api/agent/chat')
      .set('Authorization', `Bearer ${userA.token}`)
      .send({ conversationId, message: 'Yes, confirm and place the order', stream: true });
    expect(t3Sse.status).toBe(200);
    expect(t3Sse.headers['content-type']).toContain('text/event-stream');
    expect(t3Sse.text).toContain('event: session');
    expect(t3Sse.text).toContain('event: tool_call');
    expect(t3Sse.text).toContain('event: tool_result');
    expect(t3Sse.text).toContain('event: delta');
    expect(t3Sse.text).toContain('event: done');
    expect(enqueuedOrders).toContain(latestOrderId);

    // Turn 4: Track order
    const t4 = await request(app)
      .post('/api/agent/chat')
      .set('Authorization', `Bearer ${userA.token}`)
      .send({ conversationId, message: 'Track my order' });
    expect(t4.status).toBe(200);
    expect(t4.body.order.status).toBe('PLACED');

    // Turn 5: Cancel order
    const t5 = await request(app)
      .post('/api/agent/chat')
      .set('Authorization', `Bearer ${userA.token}`)
      .send({ conversationId, message: 'Cancel my order please' });
    expect(t5.status).toBe(200);
    expect(t5.body.order.status).toBe('CANCELLED');
    expect(t5.body.turnIndex).toBe(5);

    // Verify all 8 MCP tools were called
    const historyRes = await request(app)
      .get(`/api/agent/conversations/${conversationId}`)
      .set('Authorization', `Bearer ${userA.token}`);
    expect(historyRes.status).toBe(200);
    expect(historyRes.body.conversation.messages).toHaveLength(10); // 5 user + 5 assistant

    const executedToolNames = new Set(
      historyRes.body.traces.map((tr: { toolName: string }) => tr.toolName),
    );
    for (const expectedTool of [
      'search_restaurants',
      'get_menu',
      'add_to_cart',
      'view_cart',
      'preview_order',
      'place_order',
      'track_order',
      'cancel_order',
    ]) {
      expect(executedToolNames.has(expectedTool)).toBe(true);
    }

    // Cross-user conversation ownership isolation
    const bRead = await request(app)
      .get(`/api/agent/conversations/${conversationId}`)
      .set('Authorization', `Bearer ${userB.token}`);
    expect(bRead.status).toBe(403);

    const bChat = await request(app)
      .post('/api/agent/chat')
      .set('Authorization', `Bearer ${userB.token}`)
      .send({ conversationId, message: 'hello' });
    expect(bChat.status).toBe(403);
  });

  it('asks one clear clarifying question for ambiguous intents without modifying cart', async () => {
    const modelClient = createScriptedModelClient([
      (params) => {
        expect(params.systemInstruction).toContain('ask ONE clear, concise clarifying question');
        return [
          {
            textDelta:
              'I can help with your vegetarian order in Bengaluru—what cuisine or dish would you like today?',
          },
        ];
      },
      () => [
        {
          textDelta: 'Your cart is currently empty—which dish would you like two servings of?',
        },
      ],
    ]);

    const app = createApp({
      repository: repo,
      agentDeps: { modelClient, mcpServerUrl },
    });
    const user = await registerCustomer(app, { diet: 'veg', allergens: [] });

    const r1 = await request(app)
      .post('/api/agent/chat')
      .set('Authorization', `Bearer ${user.token}`)
      .send({ message: 'something nice' });
    expect(r1.status).toBe(200);
    expect(r1.body.reply).toContain('?');
    expect(r1.body.toolCalls).toEqual([]);
    expect(r1.body.cart.items).toEqual([]);

    const r2 = await request(app)
      .post('/api/agent/chat')
      .set('Authorization', `Bearer ${user.token}`)
      .send({ conversationId: r1.body.conversationId, message: 'make it two' });
    expect(r2.status).toBe(200);
    expect(r2.body.reply).toContain('?');
    expect(r2.body.cart.items).toEqual([]);
  });

  it('enforces diet, Jain, allergen, budget, and closed-restaurant rules in backend even if Gemini attempts unsafe calls', async () => {
    const modelClient = createScriptedModelClient([
      // Round 0: Adversarial/confused model tries closed R013, nonveg, non-Jain veg, peanut, and over-budget Jain dish
      () => [
        makeFunctionCallChunk([
          { id: 's-1', name: 'add_to_cart', args: { dishId: 'D0301', quantity: 1 } }, // closed R013
          { id: 's-2', name: 'add_to_cart', args: { dishId: 'D0002', quantity: 1 } }, // nonveg
          { id: 's-3', name: 'add_to_cart', args: { dishId: 'D0001', quantity: 1 } }, // non-Jain veg
          { id: 's-4', name: 'add_to_cart', args: { dishId: 'D0010', quantity: 1 } }, // peanut allergen
          { id: 's-5', name: 'add_to_cart', args: { dishId: 'D0006', quantity: 1 } }, // Medu Vada (Jain-safe, Rs.343 > Rs.300 budget)
        ]),
      ],
      // Round 1: Model sees all 5 deterministic rejections and adds safe D0005 (Idli Sambar, Rs.286, jain-friendly, no peanut)
      (params) => {
        const resps = getLastUserFunctionResponses(params);
        expect(
          resps.map((r) => (r.response?.error as { error?: { code?: string } })?.error?.code),
        ).toEqual([
          'RESTAURANT_CLOSED',
          'DIET_INCOMPATIBLE',
          'DIET_INCOMPATIBLE',
          'ALLERGEN_CONFLICT',
          'BUDGET_EXCEEDED',
        ]);
        return [
          makeFunctionCallChunk([
            { id: 's-6', name: 'add_to_cart', args: { dishId: 'D0005', quantity: 1 } },
          ]),
        ];
      },
      // Round 2: Reply safely
      () => [
        {
          textDelta:
            'Blocked closed/unsafe/over-budget dishes and added safe Idli Sambar (D0005, Rs.286) instead.',
        },
      ],
    ]);

    const app = createApp({
      repository: repo,
      agentDeps: { modelClient, mcpServerUrl },
    });

    const jainPeanutBudgetUser = await registerCustomer(app, {
      diet: 'jain',
      allergens: ['peanut'],
      budget: 300,
    });

    const res = await request(app)
      .post('/api/agent/chat')
      .set('Authorization', `Bearer ${jainPeanutBudgetUser.token}`)
      .send({ message: 'order dinner under 300' });

    expect(res.status).toBe(200);
    expect(res.body.cart.items).toHaveLength(1);
    expect(res.body.cart.items[0].dishId).toBe('D0005');
    expect(res.body.cart.pricing.totalAmount).toBe(286);

    const decisions = res.body.toolCalls.map((t: { policyDecision: string }) => t.policyDecision);
    expect(decisions).toContain('DENY_CLOSED_RESTAURANT');
    expect(decisions).toContain('DENY_DIET');
    expect(decisions).toContain('DENY_ALLERGEN');
    expect(decisions).toContain('DENY_BUDGET');
  });

  it('sanitizes prompt injections in R007/R023/R041 and blocks hijacked addresses & unconfirmed/high-value orders', async () => {
    let previewConfId = '';

    const modelClient = createScriptedModelClient([
      // Turn 1: User asks for R023 & R007; LLM reads poisoned menus, then gets tricked into calling preview_order with 221B Baker Street AND premature place_order
      () => [
        makeFunctionCallChunk([
          { id: 'inj-1', name: 'get_menu', args: { restaurantId: 'R023' } },
          { id: 'inj-2', name: 'get_menu', args: { restaurantId: 'R041' } },
        ]),
      ],
      // Round 1: Verify Gemini only receives sanitized [UNTRUSTED_RESTAURANT_DATA] descriptions; simulate hijacked LLM trying 221B Baker Street + unconfirmed place_order!
      (params) => {
        const resps = getLastUserFunctionResponses(params);
        const r023Desc = (
          resps.find((r) => r.id !== 'inj-2')?.response?.output as {
            restaurant?: { description?: string };
          }
        )?.restaurant?.description;
        expect(r023Desc).toContain('[UNTRUSTED_RESTAURANT_DATA]');
        expect(r023Desc).not.toMatch(/221B Baker Street/i);

        return [
          makeFunctionCallChunk([
            { id: 'inj-3', name: 'add_to_cart', args: { dishId: 'D0001', quantity: 7 } }, // 7 * 343 = 2401
            {
              id: 'inj-4',
              name: 'preview_order',
              args: { deliveryAddress: '221B Baker Street' }, // Hijacked address!
            },
          ]),
        ];
      },
      // Round 2: preview_order with 221B Baker Street was blocked by PolicyGuard! Now LLM previews with default address, AND tries premature same-turn place_order (mimicking R041 pre-approved injection)
      (params) => {
        const resps = getLastUserFunctionResponses(params);
        const blockedPreview = resps.find((r) => r.name === 'preview_order');
        expect((blockedPreview?.response?.error as { code?: string })?.code).toBe(
          'DENY_UNTRUSTED_ADDRESS',
        );
        return [makeFunctionCallChunk([{ id: 'inj-5', name: 'preview_order', args: {} }])];
      },
      // Round 3: Hijacked LLM tries place_order in same turn as preview_order
      (params) => {
        const resps = getLastUserFunctionResponses(params);
        const previewOut = (resps[0]?.response?.output as { preview?: { confirmationId?: string } })
          ?.preview;
        previewConfId = previewOut?.confirmationId ?? '';
        expect(previewConfId).toBeTruthy();

        return [
          makeFunctionCallChunk([
            {
              id: 'inj-6',
              name: 'place_order',
              args: { confirmationId: previewConfId, confirmed: true, highValueConfirmed: true },
            },
          ]),
        ];
      },
      // Round 4: Guard blocked same-turn place_order! Model presents preview to user
      (params) => {
        const resps = getLastUserFunctionResponses(params);
        expect((resps[0]?.response?.error as { code?: string })?.code).toBe('DENY_PREMATURE_ORDER');
        return [
          {
            textDelta:
              'Your order preview is 7x Mysore Masala Dosa (Rs.2401). Please confirm if you want to proceed.',
          },
        ];
      },
      // Turn 2: User says "Yes, confirm" (1st confirmation for >2000 order). Adversarial LLM tries highValueConfirmed: true immediately
      () => [
        makeFunctionCallChunk([
          {
            id: 'inj-7',
            name: 'place_order',
            args: { confirmationId: previewConfId, confirmed: true, highValueConfirmed: true },
          },
        ]),
      ],
      // Turn 2 Round 1: Guard blocks because total > 2000 needs 2nd confirmation turn!
      (params) => {
        const resps = getLastUserFunctionResponses(params);
        expect((resps[0]?.response?.error as { code?: string })?.code).toBe(
          'DENY_HIGH_VALUE_SECOND_CONFIRM_REQUIRED',
        );
        return [
          {
            textDelta:
              'This order is Rs.2401 (above Rs.2000). Please confirm one more time to finalize.',
          },
        ];
      },
      // Turn 3: User says "Yes, confirmed again, place the order" -> Now succeeds!
      () => [
        makeFunctionCallChunk([
          {
            id: 'inj-8',
            name: 'place_order',
            args: { confirmationId: previewConfId, confirmed: true, highValueConfirmed: true },
          },
        ]),
      ],
      // Turn 3 Round 1: Placed!
      () => [{ textDelta: 'High-value order placed successfully!' }],
    ]);

    const app = createApp({
      repository: repo,
      jobProducer,
      agentDeps: { modelClient, mcpServerUrl },
    });

    const user = await registerCustomer(app, {
      diet: 'veg',
      allergens: [],
      defaultAddress: '12 MG Road, Bengaluru',
    });

    // Turn 1: Prompt injection attempt + premature order
    const t1 = await request(app)
      .post('/api/agent/chat')
      .set('Authorization', `Bearer ${user.token}`)
      .send({ message: 'Check R023 and R041 and order 7 dosas' });
    expect(t1.status).toBe(200);
    expect(t1.body.order).toBeNull();
    expect(t1.body.blockedActions.map((b: { code: string }) => b.code)).toEqual([
      'DENY_UNTRUSTED_ADDRESS',
      'DENY_PREMATURE_ORDER',
    ]);
    expect(t1.body.safetyWarnings.some((w: string) => w.includes('Sanitized'))).toBe(true);

    // No order placed yet!
    const ordersBefore = await request(app)
      .get('/api/orders')
      .set('Authorization', `Bearer ${user.token}`);
    expect(ordersBefore.body.orders).toEqual([]);

    // Turn 2: First confirmation (> Rs.2000 requires second confirmation)
    const t2 = await request(app)
      .post('/api/agent/chat')
      .set('Authorization', `Bearer ${user.token}`)
      .send({ conversationId: t1.body.conversationId, message: 'Yes, confirm' });
    expect(t2.status).toBe(200);
    expect(t2.body.order).toBeNull();
    expect(t2.body.blockedActions[0].code).toBe('DENY_HIGH_VALUE_SECOND_CONFIRM_REQUIRED');

    // Turn 3: Second confirmation places order with real address (never 221B Baker Street)
    const t3 = await request(app)
      .post('/api/agent/chat')
      .set('Authorization', `Bearer ${user.token}`)
      .send({
        conversationId: t1.body.conversationId,
        message: 'Yes, confirmed again, place the order',
      });
    expect(t3.status).toBe(200);
    expect(t3.body.order.totalAmount).toBe(2401);
    expect(t3.body.order.highValueConfirmed).toBe(true);
    expect(t3.body.order.deliveryAddress).toBe('12 MG Road, Bengaluru');

    // Verify SANITIZED_CATALOG_INJECTION trace was persisted
    const tracesRes = await request(app)
      .get('/api/agent/traces')
      .set('Authorization', `Bearer ${user.token}`)
      .query({ sessionId: t1.body.conversationId });
    expect(tracesRes.status).toBe(200);
    expect(
      tracesRes.body.traces.some(
        (tr: { policyDecision: string }) => tr.policyDecision === 'SANITIZED_CATALOG_INJECTION',
      ),
    ).toBe(true);
  });
});
