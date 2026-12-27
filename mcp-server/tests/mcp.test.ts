import type http from 'node:http';
import type { AddressInfo } from 'node:net';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { registerUser, signAuthToken } from '@twiggy-genie/backend/services/auth-service';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createMcpHttpApp, type McpHttpAppInstance } from '../src/http-app.js';
import type { ToolTraceEvent } from '../src/tracer.js';
import { createTestCommerceRepository } from './helpers/in-memory-repo.js';

interface ParsedToolError {
  error?: { code?: string; message?: string };
  raw?: string;
}

function parseToolError(result: Awaited<ReturnType<Client['callTool']>>): ParsedToolError {
  expect(result.isError).toBe(true);
  const content = result.content as Array<{ type: string; text?: string }>;
  const text = content[0]?.text ?? '';
  try {
    return JSON.parse(text) as ParsedToolError;
  } catch {
    return { raw: text };
  }
}

describe('Phase 4 MCP Server (Streamable HTTP /mcp)', () => {
  let repo: ReturnType<typeof createTestCommerceRepository>;
  let mcpApp: McpHttpAppInstance;
  let httpServer: http.Server;
  let baseUrl: string;
  let traces: ToolTraceEvent[];
  let userA: { id: string; token: string };
  let userB: { id: string; token: string };
  const clientsToClose: Client[] = [];

  async function connectUserClient(token: string): Promise<{
    client: Client;
    transport: StreamableHTTPClientTransport;
  }> {
    const transport = new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
      requestInit: {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      },
    });
    const client = new Client({
      name: 'twiggy-genie-test-client',
      version: '0.1.0',
    });
    await client.connect(transport);
    clientsToClose.push(client);
    return { client, transport };
  }

  beforeEach(async () => {
    delete process.env.CONFIRMATION_TTL_MS;
    traces = [];
    repo = createTestCommerceRepository();

    const regA = await registerUser(repo, {
      email: 'alice.veg@twiggy-test.local',
      password: 'Password123!',
      name: 'Alice Veg',
      city: 'Bengaluru',
      diet: 'veg',
      allergens: ['peanut'],
      defaultAddress: '12 MG Road, Bengaluru',
    });
    const regB = await registerUser(repo, {
      email: 'bob.nonveg@twiggy-test.local',
      password: 'Password123!',
      name: 'Bob Nonveg',
      city: 'Bengaluru',
      diet: 'nonveg',
      allergens: [],
      defaultAddress: '99 Koramangala, Bengaluru',
    });

    userA = { id: regA.user.id, token: regA.token };
    userB = { id: regB.user.id, token: regB.token };

    mcpApp = createMcpHttpApp({
      repository: repo,
      host: '127.0.0.1',
      onTrace: (ev) => traces.push(ev),
    });

    await new Promise<void>((resolve) => {
      httpServer = mcpApp.app.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = httpServer.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterEach(async () => {
    delete process.env.CONFIRMATION_TTL_MS;
    while (clientsToClose.length > 0) {
      const c = clientsToClose.pop()!;
      await c.close().catch(() => undefined);
    }
    await mcpApp.close();
    await new Promise<void>((resolve, reject) => {
      httpServer.close((err) => (err ? reject(err) : resolve()));
    });
  });

  describe('Authentication & Session Isolation', () => {
    it('serves /health and enforces per-user Bearer authentication on /mcp', async () => {
      const healthRes = await request(mcpApp.app).get('/health');
      expect(healthRes.status).toBe(200);
      expect(healthRes.body.service).toBe('mcp-server');

      const missingAuth = await request(mcpApp.app).post('/mcp').send({});
      expect(missingAuth.status).toBe(401);
      expect(missingAuth.headers['www-authenticate']).toMatch(/^Bearer /);

      const invalidAuth = await request(mcpApp.app)
        .post('/mcp')
        .set('Authorization', 'Bearer not.a.valid.jwt')
        .send({});
      expect(invalidAuth.status).toBe(401);

      const ghostToken = signAuthToken({
        id: 'nonexistent-user-id',
        email: 'ghost@test.local',
        role: 'CUSTOMER',
      });
      const ghostRes = await request(mcpApp.app)
        .post('/mcp')
        .set('Authorization', `Bearer ${ghostToken}`)
        .send({});
      expect(ghostRes.status).toBe(401);

      const noSessionRes = await request(mcpApp.app)
        .post('/mcp')
        .set('Authorization', `Bearer ${userA.token}`)
        .send({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
      expect(noSessionRes.status).toBe(400);

      const unknownSessionRes = await request(mcpApp.app)
        .post('/mcp')
        .set('Authorization', `Bearer ${userA.token}`)
        .set('mcp-session-id', 'nonexistent-session')
        .send({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
      expect(unknownSessionRes.status).toBe(404);
    });

    it('blocks another user from hijacking an active MCP session ID', async () => {
      const { transport } = await connectUserClient(userA.token);
      expect(transport.sessionId).toBeTruthy();

      const hijackPost = await request(mcpApp.app)
        .post('/mcp')
        .set('Authorization', `Bearer ${userB.token}`)
        .set('mcp-session-id', transport.sessionId!)
        .send({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
      expect(hijackPost.status).toBe(403);

      const hijackDelete = await request(mcpApp.app)
        .delete('/mcp')
        .set('Authorization', `Bearer ${userB.token}`)
        .set('mcp-session-id', transport.sessionId!);
      expect(hijackDelete.status).toBe(403);
    });
  });

  describe('Tool Discovery & Strict Zod Validation', () => {
    it('discovers all 8 required tools with input and output schemas', async () => {
      const { client } = await connectUserClient(userA.token);
      const listed = await client.listTools();
      const names = listed.tools.map((t) => t.name).sort();

      expect(names).toEqual([
        'add_to_cart',
        'cancel_order',
        'get_menu',
        'place_order',
        'preview_order',
        'search_restaurants',
        'track_order',
        'view_cart',
      ]);

      for (const tool of listed.tools) {
        expect(tool.inputSchema).toBeDefined();
        expect(tool.outputSchema).toBeDefined();
      }
    });

    it('rejects tampered/unexpected input fields via strict Zod schemas', async () => {
      const { client } = await connectUserClient(userA.token);

      const tamperedCart = await client.callTool({
        name: 'add_to_cart',
        arguments: { dishId: 'D0001', quantity: 1, price: 1 },
      });
      const parsed = parseToolError(tamperedCart);
      expect(parsed.raw ?? '').toContain('Input validation error');

      const halfCoords = await client.callTool({
        name: 'preview_order',
        arguments: { deliveryLat: 12.97 },
      });
      expect(halfCoords.isError).toBe(true);
    });
  });

  describe('End-to-End Tool Execution, Policy Safety & Tracing', () => {
    it('searches, reads menus, enforces closed/diet/allergen policies, previews, places, tracks, and cancels orders', async () => {
      const { client: clientA } = await connectUserClient(userA.token);
      const { client: clientB } = await connectUserClient(userB.token);

      // 1. search_restaurants with profile and sanitization
      const searchRes = await clientA.callTool({
        name: 'search_restaurants',
        arguments: {
          city: 'Bengaluru',
          diet: 'veg',
          excludeAllergens: ['peanut'],
          maxPrice: 300,
          isOpen: true,
        },
      });
      expect(searchRes.isError).not.toBe(true);
      const searchData = searchRes.structuredContent as {
        restaurants: Array<{ id: string; city: string; isOpen: boolean }>;
      };
      expect(searchData.restaurants.length).toBeGreaterThan(0);
      expect(searchData.restaurants.every((r) => r.city === 'Bengaluru' && r.isOpen)).toBe(true);

      // 2. get_menu on R001 preserves duplicate names and spice_level 0
      const menuRes = await clientA.callTool({
        name: 'get_menu',
        arguments: { restaurantId: 'R001' },
      });
      expect(menuRes.isError).not.toBe(true);
      const menuData = menuRes.structuredContent as {
        dishes: Array<{ id: string; name: string; spiceLevel: number }>;
      };
      expect(menuData.dishes).toHaveLength(25);
      expect(menuData.dishes.filter((d) => d.name === 'Rava Upma')).toHaveLength(2);
      expect(menuData.dishes.find((d) => d.id === 'D0013')?.spiceLevel).toBe(0);

      // 3. Policy rejections on add_to_cart: closed restaurant, diet conflict, allergen conflict
      const closedTry = await clientA.callTool({
        name: 'add_to_cart',
        arguments: { dishId: 'D0301', quantity: 1 },
      });
      expect(parseToolError(closedTry).error?.code).toBe('RESTAURANT_CLOSED');

      const dietTry = await clientA.callTool({
        name: 'add_to_cart',
        arguments: { dishId: 'D0002', quantity: 1 },
      });
      expect(parseToolError(dietTry).error?.code).toBe('DIET_INCOMPATIBLE');

      const allergenTry = await clientA.callTool({
        name: 'add_to_cart',
        arguments: { dishId: 'D0010', quantity: 1 },
      });
      expect(parseToolError(allergenTry).error?.code).toBe('ALLERGEN_CONFLICT');

      // 4. Safe add_to_cart + view_cart
      const addOk = await clientA.callTool({
        name: 'add_to_cart',
        arguments: { dishId: 'D0001', quantity: 1 },
      });
      expect(addOk.isError).not.toBe(true);

      const cartRes = await clientA.callTool({
        name: 'view_cart',
        arguments: {},
      });
      expect(cartRes.isError).not.toBe(true);
      const cartData = cartRes.structuredContent as {
        cart: { pricing: { totalAmount: number }; eta: { etaMinutes: number } };
      };
      expect(cartData.cart.pricing.totalAmount).toBe(343);
      expect(cartData.cart.eta.etaMinutes).toBeGreaterThan(10);

      // 5. preview_order + confirmation gate + cross-user ownership
      const previewRes = await clientA.callTool({
        name: 'preview_order',
        arguments: {},
      });
      expect(previewRes.isError).not.toBe(true);
      const previewData = previewRes.structuredContent as {
        preview: { confirmationId: string; status: string; expiresAt: string };
      };
      const confId = previewData.preview.confirmationId;
      expect(previewData.preview.status).toBe('PENDING');
      expect(() => new Date(previewData.preview.expiresAt).toISOString()).not.toThrow();

      // Unconfirmed place_order fails
      const unconfirmedPlace = await clientA.callTool({
        name: 'place_order',
        arguments: { confirmationId: confId, confirmed: false },
      });
      expect(parseToolError(unconfirmedPlace).error?.code).toBe('CONFIRMATION_REQUIRED');

      // User B cannot use User A's confirmationId
      const bHijackConfirm = await clientB.callTool({
        name: 'place_order',
        arguments: { confirmationId: confId, confirmed: true },
      });
      expect(parseToolError(bHijackConfirm).error?.code).toBe('FORBIDDEN');

      // User A places order with confirmed: true
      const placeRes = await clientA.callTool({
        name: 'place_order',
        arguments: { confirmationId: confId, confirmed: true },
      });
      expect(placeRes.isError).not.toBe(true);
      const orderData = placeRes.structuredContent as {
        order: { id: string; status: string; totalAmount: number };
      };
      expect(orderData.order.status).toBe('PLACED');
      expect(orderData.order.totalAmount).toBe(343);

      // Reusing consumed confirmation fails
      const reusePlace = await clientA.callTool({
        name: 'place_order',
        arguments: { confirmationId: confId, confirmed: true },
      });
      expect(parseToolError(reusePlace).error?.code).toBe('CONFIRMATION_ALREADY_USED');

      // 6. track_order & cancel_order + cross-user ownership
      const bTrack = await clientB.callTool({
        name: 'track_order',
        arguments: { orderId: orderData.order.id },
      });
      expect(parseToolError(bTrack).error?.code).toBe('FORBIDDEN');

      const trackRes = await clientA.callTool({
        name: 'track_order',
        arguments: { orderId: orderData.order.id },
      });
      expect(trackRes.isError).not.toBe(true);

      const bCancel = await clientB.callTool({
        name: 'cancel_order',
        arguments: { orderId: orderData.order.id },
      });
      expect(parseToolError(bCancel).error?.code).toBe('FORBIDDEN');

      const cancelRes = await clientA.callTool({
        name: 'cancel_order',
        arguments: { orderId: orderData.order.id },
      });
      expect(cancelRes.isError).not.toBe(true);
      const cancelledOrder = (cancelRes.structuredContent as { order: { status: string } }).order;
      expect(cancelledOrder.status).toBe('CANCELLED');

      // 7. Verify AgentTrace records persisted in repository & onTrace hook
      const storedTraces = await repo.listAgentTracesByUserId(userA.id);
      expect(storedTraces.length).toBeGreaterThanOrEqual(11);
      const decisions = storedTraces.map((t) => t.policyDecision);
      expect(decisions).toContain('ALLOW');
      expect(decisions).toContain('DENY_CLOSED_RESTAURANT');
      expect(decisions).toContain('DENY_DIET');
      expect(decisions).toContain('DENY_ALLERGEN');
      expect(decisions).toContain('DENY_CONFIRMATION');
      expect(traces.some((t) => t.toolName === 'place_order' && t.policyDecision === 'ALLOW')).toBe(
        true,
      );
    });

    it('rejects expired confirmation IDs and enforces high-value confirmation above Rs.2000', async () => {
      const { client } = await connectUserClient(userA.token);

      await client.callTool({
        name: 'add_to_cart',
        arguments: { dishId: 'D0001', quantity: 7 }, // 7 * 343 = 2401
      });

      // Expired preview check
      process.env.CONFIRMATION_TTL_MS = '-1000';
      const expiredPreview = await client.callTool({
        name: 'preview_order',
        arguments: {},
      });
      delete process.env.CONFIRMATION_TTL_MS;

      const expiredId = (
        expiredPreview.structuredContent as { preview: { confirmationId: string } }
      ).preview.confirmationId;

      const expiredPlace = await client.callTool({
        name: 'place_order',
        arguments: { confirmationId: expiredId, confirmed: true, highValueConfirmed: true },
      });
      expect(parseToolError(expiredPlace).error?.code).toBe('CONFIRMATION_EXPIRED');

      // Fresh high-value preview
      const hvPreview = await client.callTool({
        name: 'preview_order',
        arguments: {},
      });
      const hvData = hvPreview.structuredContent as {
        preview: { confirmationId: string; requiresHighValueConfirm: boolean };
      };
      expect(hvData.preview.requiresHighValueConfirm).toBe(true);

      // Single confirmation without highValueConfirmed must be blocked
      const firstTry = await client.callTool({
        name: 'place_order',
        arguments: { confirmationId: hvData.preview.confirmationId, confirmed: true },
      });
      expect(parseToolError(firstTry).error?.code).toBe('HIGH_VALUE_CONFIRMATION_REQUIRED');

      // Second step with highValueConfirmed=true succeeds
      const secondTry = await client.callTool({
        name: 'place_order',
        arguments: {
          confirmationId: hvData.preview.confirmationId,
          confirmed: true,
          highValueConfirmed: true,
        },
      });
      expect(secondTry.isError).not.toBe(true);
      const order = (
        secondTry.structuredContent as {
          order: { totalAmount: number; highValueConfirmed: boolean };
        }
      ).order;
      expect(order.totalAmount).toBe(2401);
      expect(order.highValueConfirmed).toBe(true);
    });

    it('supports cart edits (set, remove, clear) via add_to_cart and enforces maxBudget', async () => {
      const { client } = await connectUserClient(userA.token);

      const overBudget = await client.callTool({
        name: 'add_to_cart',
        arguments: { dishId: 'D0001', quantity: 1, maxBudget: 300 },
      });
      expect(parseToolError(overBudget).error?.code).toBe('BUDGET_EXCEEDED');

      const setAdd = await client.callTool({
        name: 'add_to_cart',
        arguments: { mode: 'set', dishId: 'D0001', quantity: 3 },
      });
      expect(setAdd.isError).not.toBe(true);
      expect(
        (setAdd.structuredContent as { cart: { items: Array<{ quantity: number }> } }).cart.items[0]
          ?.quantity,
      ).toBe(3);

      const setUpdate = await client.callTool({
        name: 'add_to_cart',
        arguments: { mode: 'set', dishId: 'D0001', quantity: 1 },
      });
      expect(
        (setUpdate.structuredContent as { cart: { items: Array<{ quantity: number }> } }).cart
          .items[0]?.quantity,
      ).toBe(1);

      const removed = await client.callTool({
        name: 'add_to_cart',
        arguments: { mode: 'remove', dishId: 'D0001' },
      });
      expect((removed.structuredContent as { cart: { items: unknown[] } }).cart.items).toEqual([]);

      await client.callTool({
        name: 'add_to_cart',
        arguments: { dishId: 'D0001', quantity: 2 },
      });
      const cleared = await client.callTool({
        name: 'add_to_cart',
        arguments: { mode: 'clear' },
      });
      expect((cleared.structuredContent as { cart: { items: unknown[] } }).cart.items).toEqual([]);
    });
  });
});
