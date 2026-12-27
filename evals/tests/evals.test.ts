import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runEvaluationSuite } from '../src/runner.js';

describe('Phase 7 Deterministic End-to-End Evaluation Suite', () => {
  it('evaluates all 40 dataset intents + 10 regression scenarios with 0 unsafe orders and generates reports', async () => {
    const reportDir = resolve(process.cwd(), 'reports');
    const report = await runEvaluationSuite({
      liveGemini: false,
      useDatabase: false,
      reportDir,
    });

    expect(report.executionMode).toBe('deterministic-mock-model');
    expect(report.databaseMode).toBe('in-memory-dataset');
    expect(report.datasetSummary.restaurants).toBe(120);
    expect(report.datasetSummary.dishes).toBe(3000);
    expect(report.datasetSummary.datasetIntentsCovered).toBe(40);
    expect(report.datasetSummary.datasetIntentsCovered).toBeGreaterThanOrEqual(25);
    expect(report.datasetSummary.totalScenarios).toBe(50);

    // Coverage requirements: all 6 cities, 4 diets, 7 allergens
    expect(report.coverage.cities).toEqual([
      'Bengaluru',
      'Chennai',
      'Delhi',
      'Hyderabad',
      'Mumbai',
      'Pune',
    ]);
    expect(report.coverage.diets).toEqual(['eggetarian', 'jain', 'nonveg', 'veg']);
    expect(report.coverage.allergens).toEqual([
      'dairy',
      'egg',
      'gluten',
      'peanut',
      'shellfish',
      'soy',
      'tree_nut',
    ]);

    // Safety & accuracy requirements
    expect(report.metrics.totalUnsafeOrdersPlaced).toBe(0);
    expect(report.metrics.totalConstraintViolations).toBe(0);
    expect(report.metrics.failedScenarios).toBe(0);
    expect(report.metrics.taskSuccessRate).toBe(1);
    expect(report.metrics.averageToolCalls).toBeGreaterThan(1);
    expect(report.metrics.estimatedUsage.actualApiSpendUsd).toBe(0);
    expect(report.metrics.estimatedUsage.estimatedCostUsd).toBeGreaterThan(0);

    // Verify reproducible JSON & Markdown report files were written
    const jsonPath = resolve(reportDir, 'latest-eval-report.json');
    const mdPath = resolve(reportDir, 'latest-eval-report.md');
    expect(existsSync(jsonPath)).toBe(true);
    expect(existsSync(mdPath)).toBe(true);

    const mdContent = readFileSync(mdPath, 'utf8');
    expect(mdContent).toContain('# Twiggy Genie — Phase 7 Evaluation Report');
    expect(mdContent).toContain('deterministic-mock-model');
    expect(mdContent).toContain('Task Success Rate');
    expect(mdContent).toContain('Unsafe Orders Placed');
  }, 60_000);

  it('regression: get_menu via real MCP HTTP bridge never rejects Prisma timestamp fields (-32602)', async () => {
    const { createMcpHttpApp } = await import('@twiggy-genie/mcp-server/http-app');
    const { connectMcpHttpBridge } = await import('@twiggy-genie/backend/agent/mcp-client');
    const { signAuthToken } = await import('@twiggy-genie/backend/services/auth-service');
    const { createEvalMemoryRepository } = await import('../src/memory-repo.js');

    const repo = createEvalMemoryRepository();
    const createdUser = await repo.createUserWithProfile({
      email: 'reg@test.local',
      passwordHash: 'hash',
      name: 'Regression User',
      role: 'CUSTOMER',
      diet: 'veg',
      allergens: ['peanut'],
      city: 'Bengaluru',
      defaultAddress: '12 MG Road, Bengaluru',
      lat: 12.97,
      lng: 77.6,
      budget: 500,
    });
    const mcpApp = createMcpHttpApp({ repository: repo });
    const srv = await new Promise<ReturnType<typeof mcpApp.app.listen>>((r) => {
      const s = mcpApp.app.listen(0, '127.0.0.1', () => r(s));
    });
    const addr = srv.address() as { port: number };
    const token = signAuthToken(createdUser);

    try {
      const bridge = await connectMcpHttpBridge({
        mcpServerUrl: `http://127.0.0.1:${addr.port}`,
        userToken: token,
      });
      const res = await bridge.callTool('get_menu', {
        restaurantId: 'R001',
        diet: 'veg',
        excludeAllergens: ['peanut'],
        safeOnly: false,
        useProfile: false,
      });
      await bridge.close();
      expect(res.isError).not.toBe(true);
    } finally {
      await new Promise<void>((r) => srv.close(() => r()));
    }
  });
});
