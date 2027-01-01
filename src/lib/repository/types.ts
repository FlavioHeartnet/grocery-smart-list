import type {
  Household,
  InputMethod,
  NormalizedUnit,
  PriceHistoryEntry,
  ProductSummary,
  ReceiptReconciliation,
  ShoppingItem,
  ShoppingTrip,
  TripStatus,
  UnitType,
} from "@/types/grocery";

export type Unsubscribe = () => void;

export interface EnsureHouseholdUserInput {
  uid: string;
  displayName: string;
  email: string;
  photoURL?: string;
}

export interface CreateTripInput {
  supermarketName?: string;
  createdBy: string;
}

export interface UpdateTripInput {
  supermarketName?: string;
  status?: TripStatus;
  completedAt?: string;
  receiptReconciliation?: ReceiptReconciliation;
}

export interface AddItemInput {
  id?: string;
  name: string;
  canonicalKey?: string;
  canonicalName?: string;
  brand?: string;
  quantity: number;
  unit: UnitType;
  unitPrice: number;
  totalPrice?: number;
  normalizedUnitPrice?: number;
  normalizedUnit?: NormalizedUnit;
  inputMethod: InputMethod;
  rawTranscript?: string;
  createdBy: string;
}

export interface UpdateItemInput {
  name?: string;
  canonicalKey?: string;
  canonicalName?: string;
  brand?: string;
  quantity?: number;
  unit?: UnitType;
  unitPrice?: number;
  totalPrice?: number;
  normalizedUnitPrice?: number;
  normalizedUnit?: NormalizedUnit;
}

export interface GroceryRepository {
  ensureUserHousehold(user: EnsureHouseholdUserInput): Promise<Household>;
  joinHouseholdByCode(
    user: EnsureHouseholdUserInput,
    inviteCode: string
  ): Promise<Household>;
  listUserHouseholds(userId: string): Promise<Household[]>;
  setActiveHousehold(
    user: EnsureHouseholdUserInput,
    householdId: string
  ): Promise<Household>;
  subscribeHousehold(
    householdId: string,
    onChange: (household: Household | null) => void,
    onError?: (error: Error) => void
  ): Unsubscribe;
  subscribeTrips(
    householdId: string,
    onChange: (trips: ShoppingTrip[]) => void,
    onError?: (error: Error) => void
  ): Unsubscribe;
  createTrip(householdId: string, input: CreateTripInput): Promise<ShoppingTrip>;
  updateTrip(
    householdId: string,
    tripId: string,
    updates: UpdateTripInput
  ): Promise<ShoppingTrip>;
  subscribeTripItems(
    householdId: string,
    tripId: string,
    onChange: (items: ShoppingItem[]) => void,
    onError?: (error: Error) => void
  ): Unsubscribe;
  addItem(
    householdId: string,
    tripId: string,
    input: AddItemInput
  ): Promise<ShoppingItem>;
  updateItem(
    householdId: string,
    tripId: string,
    itemId: string,
    updates: UpdateItemInput
  ): Promise<ShoppingItem>;
  deleteItem(householdId: string, tripId: string, itemId: string): Promise<void>;
  deleteTrip(householdId: string, tripId: string): Promise<void>;
  completeTrip(householdId: string, tripId: string): Promise<ShoppingTrip>;
  subscribeProducts(
    householdId: string,
    onChange: (products: ProductSummary[]) => void,
    onError?: (error: Error) => void
  ): Unsubscribe;
  getProductPriceHistory(
    householdId: string,
    canonicalKey: string
  ): Promise<PriceHistoryEntry[]>;
  seedDemoData?(householdId: string, userId: string): Promise<void>;
}
