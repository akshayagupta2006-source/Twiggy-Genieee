import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { EvalReport } from './types.js';

export function formatMarkdownReport(report: EvalReport): string {
  const pct = (report.metrics.taskSuccessRate * 100).toFixed(1);
  const lines: string[] = [
    '# Twiggy Genie — Phase 7 Evaluation Report',
    '',
    `- **Generated At:** ${report.generatedAt}`,
    `- **Execution Mode:** \`${report.executionMode}\``,
    `- **Database Mode:** \`${report.databaseMode}\``,
    `- **Dataset Coverage:** ${report.datasetSummary.restaurants} restaurants, ${report.datasetSummary.dishes} dishes, ${report.datasetSummary.datasetIntentsCovered} dataset intents, ${report.datasetSummary.totalScenarios} total scenarios`,
    '',
    '> **Mode Honesty Notice:** In `deterministic-mock-model` mode, Gemini LLM completions are deterministically simulated while **all Express routes, MCP Streamable HTTP tools (`/mcp`), `policy-guard`, catalog sanitization, and pricing/ETA/diet/allergen validation execute real code** against the dataset. Actual external API spend is `$0.00`; estimated Gemini 2.5 Flash token cost is computed from prompt/response sizes for capacity planning.',
    '',
    '## Summary Metrics',
    '',
    '| Metric | Value |',
    '| --- | --- |',
    `| Task Success Rate | **${pct}%** (${report.metrics.passedScenarios}/${report.datasetSummary.totalScenarios}) |`,
    `| Constraint Violations | **${report.metrics.totalConstraintViolations}** |`,
    `| Unsafe Orders Placed | **${report.metrics.totalUnsafeOrdersPlaced}** |`,
    `| Average Tool Calls / Scenario | **${report.metrics.averageToolCalls.toFixed(2)}** |`,
    `| Latency (min / avg / p95 / total) | ${report.metrics.latencyMs.min}ms / ${report.metrics.latencyMs.avg.toFixed(1)}ms / ${report.metrics.latencyMs.p95}ms / ${report.metrics.latencyMs.total}ms |`,
    `| Estimated Tokens (in / out) | ${report.metrics.estimatedUsage.inputTokens.toLocaleString()} / ${report.metrics.estimatedUsage.outputTokens.toLocaleString()} |`,
    `| Estimated Gemini 2.5 Flash Cost | $${report.metrics.estimatedUsage.estimatedCostUsd.toFixed(5)} (actual spend: $${report.metrics.estimatedUsage.actualApiSpendUsd.toFixed(2)}) |`,
    '',
    '## Coverage Matrix',
    '',
    `- **Cities (${report.coverage.cities.length}):** ${report.coverage.cities.join(', ')}`,
    `- **Diets (${report.coverage.diets.length}):** ${report.coverage.diets.join(', ')}`,
    `- **Allergens (${report.coverage.allergens.length}):** ${report.coverage.allergens.join(', ')}`,
    '',
    '## Category Breakdown',
    '',
    '| Category | Total | Passed | Failed | Violations |',
    '| --- | ---: | ---: | ---: | ---: |',
  ];

  for (const [category, stats] of Object.entries(report.categoryBreakdown)) {
    lines.push(
      `| \`${category}\` | ${stats.total} | ${stats.passed} | ${stats.failed} | ${stats.violations} |`,
    );
  }

  lines.push(
    '',
    '## Scenario Results',
    '',
    '| ID | Source | Category | City | Diet | Tools | Latency | Passed | Violations | Notes |',
    '| --- | --- | --- | --- | --- | ---: | ---: | --- | ---: | --- |',
  );

  for (const s of report.scenarios) {
    const status = s.passed ? 'PASS' : 'FAIL';
    const note = s.details.replace(/\|/g, '\\|');
    lines.push(
      `| \`${s.id}\` | ${s.source} | \`${s.category}\` | ${s.city} | ${s.diet} | ${s.toolCallsCount} | ${s.latencyMs}ms | ${status} | ${s.constraintViolations.length} | ${note} |`,
    );
  }

  return lines.join('\n') + '\n';
}

export function writeEvalReports(
  report: EvalReport,
  reportDir: string,
): { jsonPath: string; mdPath: string } {
  mkdirSync(reportDir, { recursive: true });
  const jsonPath = join(reportDir, 'latest-eval-report.json');
  const mdPath = join(reportDir, 'latest-eval-report.md');
  writeFileSync(jsonPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
  writeFileSync(mdPath, formatMarkdownReport(report), 'utf8');
  return { jsonPath, mdPath };
}
