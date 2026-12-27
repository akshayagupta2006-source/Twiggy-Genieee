import type { Allergen, DietType } from '../types/commerce';

export const CITIES = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Pune', 'Chennai'] as const;

export const CUISINES = [
  'South Indian',
  'North Indian',
  'Biryani',
  'Chinese',
  'Street Food',
  'Seafood',
  'Healthy',
  'Desserts',
] as const;

export const DIET_OPTIONS: ReadonlyArray<{
  value: DietType;
  label: string;
  description: string;
}> = [
  { value: 'veg', label: 'Vegetarian', description: 'Plant-forward & dairy dishes' },
  { value: 'jain', label: 'Jain', description: 'Strict Jain-friendly veg dishes only' },
  { value: 'eggetarian', label: 'Eggetarian', description: 'Veg + egg dishes, no meat' },
  { value: 'nonveg', label: 'Non-Veg', description: 'All kitchens & proteins' },
];

export const ALLERGEN_OPTIONS: ReadonlyArray<{ value: Allergen; label: string }> = [
  { value: 'peanut', label: 'Peanut' },
  { value: 'tree_nut', label: 'Tree Nut' },
  { value: 'dairy', label: 'Dairy' },
  { value: 'gluten', label: 'Gluten' },
  { value: 'soy', label: 'Soy' },
  { value: 'egg', label: 'Egg' },
  { value: 'shellfish', label: 'Shellfish' },
];

export interface CuisineVisualTheme {
  gradient: string;
  accent: string;
  plateColor: string;
  garnishColor: string;
  tagline: string;
}

const DEFAULT_VISUAL: CuisineVisualTheme = {
  gradient: 'from-[#F9E3CC] via-[#F5CFA6] to-[#E9A674]',
  accent: '#F9571F',
  plateColor: '#FFFDF9',
  garnishColor: '#1E7B4E',
  tagline: 'Chef-curated regional plates',
};

const CUISINE_THEMES: Readonly<Record<string, CuisineVisualTheme>> = {
  'South Indian': {
    gradient: 'from-[#FCE7CD] via-[#F6C892] to-[#E89149]',
    accent: '#D9601A',
    plateColor: '#FFFDF7',
    garnishColor: '#2A7B4F',
    tagline: 'Crisp dosas, filter-roast aromatics & sambar',
  },
  'North Indian': {
    gradient: 'from-[#FCDAC2] via-[#F5AC7E] to-[#DC5B2C]',
    accent: '#C94416',
    plateColor: '#FFF9F2',
    garnishColor: '#3B7A4A',
    tagline: 'Slow-simmered gravies & tandoor warmth',
  },
  Biryani: {
    gradient: 'from-[#FDE6BF] via-[#F2BC63] to-[#D9781E]',
    accent: '#B8540D',
    plateColor: '#FFFDF6',
    garnishColor: '#236E45',
    tagline: 'Saffron-layered basmati & sealed handi spice',
  },
  Chinese: {
    gradient: 'from-[#FCE0D2] via-[#F39F82] to-[#CF462E]',
    accent: '#BC321E',
    plateColor: '#FFFDFB',
    garnishColor: '#2E7D4A',
    tagline: 'Wok-seared classics & hand-tossed noodles',
  },
  'Street Food': {
    gradient: 'from-[#FFF0C2] via-[#F7CC68] to-[#EB7D23]',
    accent: '#D95511',
    plateColor: '#FFFDF9',
    garnishColor: '#1F7A4D',
    tagline: 'Tangy chaats, crisp pavs & spice-market bites',
  },
  Seafood: {
    gradient: 'from-[#DCEEEB] via-[#9FD0CA] to-[#3B8B88]',
    accent: '#1F6C69',
    plateColor: '#FBFDFC',
    garnishColor: '#D97B1D',
    tagline: 'Coastal spice crusts & coconut-tamarind heat',
  },
  Healthy: {
    gradient: 'from-[#E4EFE0] via-[#B4D4A7] to-[#4E8F5B]',
    accent: '#236D40',
    plateColor: '#FCFEFA',
    garnishColor: '#E86C24',
    tagline: 'Sprout bowls, millets & bright herb dressings',
  },
  Desserts: {
    gradient: 'from-[#FCE5EA] via-[#F4B8C4] to-[#DA657B]',
    accent: '#B93C56',
    plateColor: '#FFFDFB',
    garnishColor: '#D9820B',
    tagline: 'Cardamom mithai, warm cocoa & custard silk',
  },
};

const CUISINE_IMAGE_MAP: Readonly<Record<string, string>> = {
  'South Indian': '/images/south-indian.jpg',
  'North Indian': '/images/north-indian.jpg',
  Biryani: '/images/biryani.jpg',
  Chinese: '/images/chinese.jpg',
  Healthy: '/images/healthy.jpg',
  Desserts: '/images/desserts.jpg',
};

export function getCuisineImageUrl(cuisine: string): string | null {
  return CUISINE_IMAGE_MAP[cuisine] ?? null;
}

export function getCuisineTheme(cuisine: string): CuisineVisualTheme {
  return CUISINE_THEMES[cuisine] ?? DEFAULT_VISUAL;
}
