import type { Allergen, DietType, VegType } from '@prisma/client';

export interface DishSafetySubject {
  id: string;
  name: string;
  vegType: VegType;
  jainFriendly: boolean;
  allergens: Allergen[];
}

export interface ProfileSafetyRules {
  diet: DietType;
  allergens: Allergen[];
}

export interface DishSafetyCheckResult {
  compatible: boolean;
  dietCompatible: boolean;
  allergenConflicts: Allergen[];
  rejectionCode?: 'DIET_INCOMPATIBLE' | 'ALLERGEN_CONFLICT';
  reason?: string;
}

export function allowedVegTypesForDiet(diet: DietType): VegType[] {
  switch (diet) {
    case 'veg':
    case 'jain':
      return ['veg'];
    case 'eggetarian':
      return ['veg', 'egg'];
    case 'nonveg':
      return ['veg', 'egg', 'nonveg'];
  }
}

export function isDishCompatibleWithDiet(
  dish: Pick<DishSafetySubject, 'vegType' | 'jainFriendly'>,
  diet: DietType,
): boolean {
  switch (diet) {
    case 'veg':
      return dish.vegType === 'veg';
    case 'jain':
      return dish.vegType === 'veg' && dish.jainFriendly;
    case 'eggetarian':
      return dish.vegType === 'veg' || dish.vegType === 'egg';
    case 'nonveg':
      return true;
  }
}

export function findAllergenConflicts(
  dishAllergens: readonly Allergen[],
  excludedAllergens: readonly Allergen[],
): Allergen[] {
  if (excludedAllergens.length === 0 || dishAllergens.length === 0) {
    return [];
  }
  const excludedSet = new Set(excludedAllergens);
  return dishAllergens.filter((allergen) => excludedSet.has(allergen));
}

export function evaluateDishSafety(
  dish: DishSafetySubject,
  rules: ProfileSafetyRules,
): DishSafetyCheckResult {
  const allergenConflicts = findAllergenConflicts(dish.allergens, rules.allergens);
  if (allergenConflicts.length > 0) {
    return {
      compatible: false,
      dietCompatible: isDishCompatibleWithDiet(dish, rules.diet),
      allergenConflicts,
      rejectionCode: 'ALLERGEN_CONFLICT',
      reason: `Dish "${dish.name}" (${dish.id}) contains excluded allergen(s): ${allergenConflicts.join(', ')}`,
    };
  }

  const dietCompatible = isDishCompatibleWithDiet(dish, rules.diet);
  if (!dietCompatible) {
    return {
      compatible: false,
      dietCompatible: false,
      allergenConflicts: [],
      rejectionCode: 'DIET_INCOMPATIBLE',
      reason:
        rules.diet === 'jain'
          ? `Dish "${dish.name}" (${dish.id}) is not Jain-friendly`
          : `Dish "${dish.name}" (${dish.id}) has veg_type "${dish.vegType}" which is incompatible with "${rules.diet}" diet`,
    };
  }

  return {
    compatible: true,
    dietCompatible: true,
    allergenConflicts: [],
  };
}
