import 'dotenv/config';
import { runEvaluationSuite } from './runner.js';

async function main(): Promise<void> {
  const args = new Set(process.argv.slice(2));
  const liveGemini = args.has('--live');
  const useDatabase = args.has('--db');

  if (liveGemini && !process.env.GEMINI_API_KEY?.trim()) {
    console.error('[evals] --live requested but GEMINI_API_KEY is not set');
    process.exit(1);
  }

  const report = await runEvaluationSuite({
    liveGemini,
    useDatabase,
  });

  console.log(
    `[evals] mode=${report.executionMode} db=${report.databaseMode} ` +
      `passed=${report.metrics.passedScenarios}/${report.datasetSummary.totalScenarios} ` +
      `successRate=${(report.metrics.taskSuccessRate * 100).toFixed(1)}% ` +
      `violations=${report.metrics.totalConstraintViolations} ` +
      `unsafeOrders=${report.metrics.totalUnsafeOrdersPlaced} ` +
      `avgToolCalls=${report.metrics.averageToolCalls.toFixed(2)} ` +
      `avgLatencyMs=${report.metrics.latencyMs.avg.toFixed(1)}`,
  );

  if (report.metrics.failedScenarios > 0 || report.metrics.totalUnsafeOrdersPlaced > 0) {
    process.exit(1);
  }
}

void main();
