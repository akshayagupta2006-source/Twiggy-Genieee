export interface Coordinates {
  lat: number;
  lng: number;
}

export const CITY_COORDINATES: Readonly<Record<string, Coordinates>> = {
  Bengaluru: { lat: 12.968, lng: 77.5871 },
  Mumbai: { lat: 19.059, lng: 72.8782 },
  Delhi: { lat: 28.6225, lng: 77.2146 },
  Hyderabad: { lat: 17.3892, lng: 78.4804 },
  Pune: { lat: 18.5116, lng: 73.8745 },
  Chennai: { lat: 13.0689, lng: 80.2747 },
};

export const HIGH_VALUE_ORDER_THRESHOLD = 2000;

export function resolveCityCoordinates(city: string): Coordinates {
  const exact = CITY_COORDINATES[city];
  if (exact) {
    return exact;
  }

  const normalized = city.trim().toLowerCase();
  for (const [key, coords] of Object.entries(CITY_COORDINATES)) {
    if (key.toLowerCase() === normalized) {
      return coords;
    }
  }

  return CITY_COORDINATES.Bengaluru!;
}

export function resolveDeliveryCoordinates(params: {
  city: string;
  explicitLat?: number | null;
  explicitLng?: number | null;
  profileLat?: number | null;
  profileLng?: number | null;
}): Coordinates {
  if (params.explicitLat != null && params.explicitLng != null) {
    return { lat: params.explicitLat, lng: params.explicitLng };
  }
  if (params.profileLat != null && params.profileLng != null) {
    return { lat: params.profileLat, lng: params.profileLng };
  }
  return resolveCityCoordinates(params.city);
}

export function haversineDistanceKm(a: Coordinates, b: Coordinates): number {
  const earthRadiusKm = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  const c = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
  return Math.round(earthRadiusKm * c * 100) / 100;
}

export interface EtaBreakdown {
  prepMinutes: number;
  travelMinutes: number;
  distanceKm: number;
  etaMinutes: number;
}

export function calculateDeliveryEta(params: {
  restaurant: Coordinates;
  delivery: Coordinates;
  prepMinutesList: readonly number[];
}): EtaBreakdown {
  const prepMinutes = params.prepMinutesList.length > 0 ? Math.max(...params.prepMinutesList) : 0;
  const distanceKm = haversineDistanceKm(params.restaurant, params.delivery);
  const travelMinutes = Math.max(4, Math.ceil(distanceKm * 2));

  return {
    prepMinutes,
    travelMinutes,
    distanceKm,
    etaMinutes: prepMinutes + travelMinutes,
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

export function calculateOrderPricing(
  items: ReadonlyArray<{ unitPrice: number; quantity: number }>,
  userBudget?: number | null,
): PricingBreakdown {
  const subtotal = items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
  const deliveryFee = 0;
  const taxAmount = 0;
  const totalAmount = subtotal + deliveryFee + taxAmount;

  return {
    currency: 'INR',
    subtotal,
    deliveryFee,
    taxAmount,
    totalAmount,
    requiresHighValueConfirm: totalAmount > HIGH_VALUE_ORDER_THRESHOLD,
    budgetExceeded: userBudget != null && totalAmount > userBudget,
  };
}
