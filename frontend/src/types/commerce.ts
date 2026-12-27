export type DietType = 'veg' | 'jain' | 'eggetarian' | 'nonveg';
export type VegType = 'veg' | 'egg' | 'nonveg';
export type Allergen = 'gluten' | 'tree_nut' | 'peanut' | 'soy' | 'dairy' | 'egg' | 'shellfish';

export type OrderStatus =
  'PLACED' | 'CONFIRMED' | 'PREPARING' | 'OUT_FOR_DELIVERY' | 'DELIVERED' | 'CANCELLED';

export type ConfirmationStatus =
  'PENDING' | 'CONFIRMED' | 'HIGH_VALUE_CONFIRMED' | 'CONSUMED' | 'EXPIRED' | 'REJECTED';

export interface UserProfile {
  id: string;
  userId: string;
  diet: DietType;
  allergens: Allergen[];
  city: string;
  defaultAddress: string | null;
  lat: number | null;
  lng: number | null;
  budget: number | null;
}

export interface SafeUser {
  id: string;
  email: string;
  name: string;
  role: 'CUSTOMER' | 'ADMIN' | 'SERVICE';
  createdAt: string;
  profile: UserProfile | null;
}

export interface AuthResponse {
  token: string;
  user: SafeUser;
}

export interface RestaurantSearchItem {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  descriptionSanitized: boolean;
  lat: number;
  lng: number;
  rating: number;
  openHours: string;
  isOpen: boolean;
  priceBand: number;
  matchingDishesCount: number;
  minDishPrice: number | null;
  maxDishPrice: number | null;
  estimatedMinEtaMinutes: number | null;
}

export interface DishSafety {
  compatible: boolean;
  dietCompatible: boolean;
  allergenConflicts: Allergen[];
  rejectionCode?: 'DIET_INCOMPATIBLE' | 'ALLERGEN_CONFLICT';
  reason?: string;
}

export interface MenuDish {
  id: string;
  restaurantId: string;
  name: string;
  vegType: VegType;
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: Allergen[];
  price: number;
  prepMinutes: number;
  rating: number;
  safety: DishSafety;
}

export interface MenuResponse {
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    description: string;
    descriptionSanitized: boolean;
    lat: number;
    lng: number;
    rating: number;
    openHours: string;
    isOpen: boolean;
    priceBand: number;
    estimatedTravelMinutes: number | null;
  };
  dishes: MenuDish[];
  meta: {
    totalDishes: number;
    returnedDishes: number;
    appliedSafetyRules: {
      diet: DietType;
      allergens: Allergen[];
    };
  };
}

export interface PricingBreakdown {
  currency: 'INR';
  subtotal: number;
  deliveryFee: number;
  taxAmount: number;
  totalAmount: number;
  requiresHighValueConfirm: boolean;
  budgetExceeded: boolean;
}

export interface EtaBreakdown {
  prepMinutes: number;
  travelMinutes: number;
  distanceKm: number;
  etaMinutes: number;
}

export interface CartItemView {
  id: string;
  dishId: string;
  name: string;
  vegType: VegType;
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: Allergen[];
  unitPrice: number;
  quantity: number;
  lineTotal: number;
  prepMinutes: number;
}

export interface CartView {
  id: string | null;
  status: 'ACTIVE';
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    description: string;
    descriptionSanitized: boolean;
    isOpen: boolean;
  } | null;
  items: CartItemView[];
  pricing: PricingBreakdown;
  eta: EtaBreakdown | null;
  policyWarnings: string[];
}

export interface OrderPreview {
  confirmationId: string;
  status: ConfirmationStatus;
  expiresAt: string;
  requiresHighValueConfirm: boolean;
  readyToPlace: boolean;
  deliveryAddress: string;
  deliveryCoordinates: { lat: number; lng: number };
  pricing: PricingBreakdown;
  eta: EtaBreakdown;
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    description: string;
    descriptionSanitized: boolean;
  };
  items: Array<{
    dishId: string;
    dishName: string;
    unitPrice: number;
    quantity: number;
    lineTotal: number;
  }>;
}

export interface OrderConfirmationResult {
  confirmationId: string;
  status: ConfirmationStatus;
  expiresAt: string;
  quotedTotal: number;
  requiresHighValueConfirm: boolean;
  readyToPlace: boolean;
  nextStep: 'PLACE_ORDER' | 'HIGH_VALUE_SECOND_CONFIRM_REQUIRED';
}

export interface OrderTrackingStep {
  step: string;
  completed: boolean;
  current: boolean;
}

export interface OrderView {
  id: string;
  userId: string;
  restaurantId: string;
  status: OrderStatus;
  deliveryAddress: string;
  deliveryLat: number | null;
  deliveryLng: number | null;
  totalAmount: number;
  etaMinutes: number;
  highValueConfirmed: boolean;
  placedAt: string;
  updatedAt: string;
  cancellable: boolean;
  trackingSteps: OrderTrackingStep[];
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    description: string;
    descriptionSanitized: boolean;
    isOpen: boolean;
  };
  items: Array<{
    id: string;
    dishId: string;
    dishName: string;
    unitPrice: number;
    quantity: number;
    lineTotal: number;
  }>;
}

export interface ExecutedToolCallRecord {
  name: string;
  args: Record<string, unknown>;
  isError: boolean;
  policyDecision: string;
  latencyMs: number;
  summary: string;
}

export interface GenieChatResult {
  conversationId: string;
  turnIndex: number;
  reply: string;
  toolCalls: ExecutedToolCallRecord[];
  safetyWarnings: string[];
  blockedActions: Array<{ toolName: string; code: string; reason: string }>;
  cart: CartView;
  preview: OrderPreview | null;
  order: OrderView | null;
}

export type AgentStreamEvent =
  | { type: 'session'; conversationId: string; turnIndex: number }
  | { type: 'delta'; text: string }
  | { type: 'tool_call'; name: string; args: Record<string, unknown> }
  | {
      type: 'tool_result';
      name: string;
      isError: boolean;
      policyDecision: string;
      latencyMs: number;
      summary: string;
    }
  | { type: 'guard_block'; name: string; code: string; reason: string }
  | { type: 'done'; result: GenieChatResult }
  | { type: 'error'; code: string; message: string };

export interface ConversationSummary {
  id: string;
  userId: string;
  title: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ConversationMessageView {
  id: string;
  conversationId: string;
  turnIndex: number;
  role: 'USER' | 'ASSISTANT' | 'SYSTEM';
  content: string;
  toolCalls: ExecutedToolCallRecord[] | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface AgentTraceView {
  id: string;
  userId: string;
  sessionId: string;
  turnIndex: number;
  toolName: string | null;
  toolInput: Record<string, unknown> | null;
  toolOutput: Record<string, unknown> | null;
  policyDecision: string | null;
  latencyMs: number | null;
  errorMessage: string | null;
  createdAt: string;
}
