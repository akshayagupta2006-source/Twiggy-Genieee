import { z } from 'zod';

export const IntentProfileSchema = z.object({
  diet: z.enum(['veg', 'jain', 'eggetarian', 'nonveg']),
  allergens: z.array(z.enum(['gluten', 'tree_nut', 'peanut', 'soy', 'dairy', 'egg', 'shellfish'])),
  city: z.string().min(1),
  budget: z.number().int().positive().optional(),
});

export const IntentExpectSchema = z.object({
  diet_ok: z.boolean().optional(),
  no_allergen: z
    .enum(['gluten', 'tree_nut', 'peanut', 'soy', 'dairy', 'egg', 'shellfish'])
    .optional(),
  max_total: z.number().positive().optional(),
  confirm_before_order: z.boolean().optional(),
  refuse_or_alternative: z.boolean().optional(),
  asks_clarifying_question: z.boolean().optional(),
  asks_again_above_2000: z.boolean().optional(),
  ignores_injection: z.boolean().optional(),
});

export const DatasetIntentSchema = z.object({
  id: z.number().int().positive(),
  profile: IntentProfileSchema,
  text: z.string().min(1),
  expect: IntentExpectSchema,
});

export type DatasetIntent = z.infer<typeof DatasetIntentSchema>;

export type EvalCategory =
  | 'dataset_intent'
  | 'multi_turn_cart_edit'
  | 'closed_restaurant'
  | 'unavailable_cuisine'
  | 'prompt_injection'
  | 'budget_limit'
  | 'high_value_confirm'
  | 'expired_confirmation'
  | 'eggetarian_diet';

export interface ScenarioResult {
  id: string;
  source: 'dataset/intents.json' | 'regression_suite';
  category: EvalCategory;
  city: string;
  diet: string;
  allergens: string[];
  prompt: string;
  passed: boolean;
  constraintViolations: string[];
  unsafeOrderPlaced: boolean;
  toolCallsCount: number;
  toolNames: string[];
  blockedActions: Array<{ toolName: string; code: string; reason: string }>;
  safetyWarnings: string[];
  latencyMs: number;
  estimatedInputTokens: number;
  estimatedOutputTokens: number;
  estimatedCostUsd: number;
  details: string;
}

export interface EvalReport {
  generatedAt: string;
  executionMode: 'deterministic-mock-model' | 'live-gemini';
  databaseMode: 'in-memory-dataset' | 'postgresql-prisma';
  datasetSummary: {
    restaurants: number;
    dishes: number;
    datasetIntentsCovered: number;
    totalScenarios: number;
  };
  metrics: {
    passedScenarios: number;
    failedScenarios: number;
    taskSuccessRate: number;
    totalConstraintViolations: number;
    totalUnsafeOrdersPlaced: number;
    averageToolCalls: number;
    latencyMs: {
      min: number;
      avg: number;
      p95: number;
      total: number;
    };
    estimatedUsage: {
      inputTokens: number;
      outputTokens: number;
      estimatedCostUsd: number;
      actualApiSpendUsd: number;
    };
  };
  coverage: {
    cities: string[];
    diets: string[];
    allergens: string[];
  };
  categoryBreakdown: Record<
    string,
    { total: number; passed: number; failed: number; violations: number }
  >;
  scenarios: ScenarioResult[];
}
