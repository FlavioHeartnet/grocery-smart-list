export type UnitType = "un" | "kg" | "g" | "l" | "ml" | "pct";

export type NormalizedUnit = "un" | "kg" | "l";

export type InputMethod = "voice" | "manual";

export type TripStatus = "active" | "completed";

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  photoURL?: string;
  activeHouseholdId?: string;
  householdIds: string[];
}

export interface Household {
  id: string;
  name: string;
  memberIds: string[];
  inviteCode: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * Reserved Phase 2 hook for receipt (nota fiscal) OCR reconciliation.
 */
export interface ReceiptReconciliation {
  status: "pending" | "matched" | "discrepancies" | "applied";
  supermarketName?: string;
  receiptTotal?: number;
  listTotal?: number;
  delta?: number;
  matchedCount?: number;
  discrepancyCount?: number;
  reconciledAt?: string;
  notes?: string;
}

export interface ShoppingTrip {
  id: string;
  supermarketName?: string;
  status: TripStatus;
  startedAt: string;
  completedAt?: string;
  totalAmount: number;
  itemCount: number;
  createdBy: string;
  updatedAt: string;
  receiptReconciliation?: ReceiptReconciliation;
}

export interface ShoppingItem {
  id: string;
  name: string;
  canonicalKey: string;
  canonicalName: string;
  brand?: string;
  quantity: number;
  unit: UnitType;
  unitPrice: number;
  normalizedUnitPrice: number;
  normalizedUnit: NormalizedUnit;
  totalPrice: number;
  inputMethod: InputMethod;
  rawTranscript?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProductSummary {
  canonicalKey: string;
  canonicalName: string;
  normalizedUnit: NormalizedUnit;
  lastUnitPrice: number;
  minUnitPrice: number;
  maxUnitPrice: number;
  totalQuantityBought: number;
  totalSpent: number;
  purchaseCount: number;
  lastPurchasedAt: string;
  lastSupermarket?: string;
}

export interface PriceHistoryEntry {
  id: string;
  tripId: string;
  date: string;
  supermarketName?: string;
  brand?: string;
  unitPrice: number;
  normalizedUnitPrice: number;
  normalizedUnit: NormalizedUnit;
  quantity: number;
  totalPrice: number;
  itemName: string;
}

export interface ParsedVoiceItem {
  name: string;
  canonicalKey: string;
  canonicalName: string;
  brand?: string;
  quantity: number;
  unit: UnitType;
  unitPrice: number;
  totalPrice: number;
  normalizedUnitPrice: number;
  normalizedUnit: NormalizedUnit;
  rawTranscript?: string;
  confidence?: number;
}
