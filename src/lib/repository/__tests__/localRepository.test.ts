import { beforeEach, describe, expect, it } from "vitest";
import { createLocalRepository } from "@/lib/repository/localRepository";
import type { GroceryRepository } from "@/lib/repository/types";
import type {
  Household,
  ProductSummary,
  ShoppingItem,
  ShoppingTrip,
} from "@/types/grocery";

describe("localRepository", () => {
  let repo: GroceryRepository;

  const userA = {
    uid: "user-a",
    displayName: "Flávio",
    email: "flavio@example.com",
  };

  const userB = {
    uid: "user-b",
    displayName: "Maria",
    email: "maria@example.com",
  };

  beforeEach(() => {
    window.localStorage.clear();
    repo = createLocalRepository("test-grocery-local-db");
  });

  it("creates a household with an invite code and allows a second user to join by code", async () => {
    const household = await repo.ensureUserHousehold(userA);

    expect(household.id).toBeTruthy();
    expect(household.inviteCode).toMatch(/^[A-Z0-9]{6}$/);
    expect(household.memberIds).toEqual(["user-a"]);

    // Calling ensureUserHousehold again for userA returns the same household
    const sameHousehold = await repo.ensureUserHousehold(userA);
    expect(sameHousehold.id).toBe(household.id);

    // Subscribe to household updates
    const snapshots: Array<Household | null> = [];
    const unsubscribe = repo.subscribeHousehold(household.id, (h) => {
      snapshots.push(h);
    });

    // User B joins using lowercase / padded invite code
    const joined = await repo.joinHouseholdByCode(
      userB,
      ` ${household.inviteCode.toLowerCase()} `
    );

    expect(joined.id).toBe(household.id);
    expect(joined.memberIds).toContain("user-a");
    expect(joined.memberIds).toContain("user-b");
    expect(snapshots[snapshots.length - 1]?.memberIds).toEqual([
      "user-a",
      "user-b",
    ]);

    unsubscribe();

    // Invalid code throws error
    await expect(
      repo.joinHouseholdByCode(userB, "INVALID99")
    ).rejects.toThrow();
  });

  it("creates a trip, adds items, and updates totalAmount and itemCount immediately", async () => {
    const household = await repo.ensureUserHousehold(userA);

    const tripSnapshots: ShoppingTrip[][] = [];
    const unsubTrips = repo.subscribeTrips(household.id, (trips) => {
      tripSnapshots.push(trips);
    });

    const trip = await repo.createTrip(household.id, {
      supermarketName: "Atacadão",
      createdBy: userA.uid,
    });

    expect(trip.status).toBe("active");
    expect(trip.totalAmount).toBe(0);
    expect(trip.itemCount).toBe(0);

    const itemSnapshots: ShoppingItem[][] = [];
    const unsubItems = repo.subscribeTripItems(household.id, trip.id, (items) => {
      itemSnapshots.push(items);
    });

    const item1 = await repo.addItem(household.id, trip.id, {
      name: "Leite condensado Moça",
      canonicalName: "Leite condensado",
      brand: "Moça",
      quantity: 2,
      unit: "un",
      unitPrice: 6.5,
      inputMethod: "voice",
      createdBy: userA.uid,
    });

    expect(item1.totalPrice).toBe(13);
    expect(item1.canonicalKey).toBe("leite-condensado");
    expect(item1.normalizedUnitPrice).toBe(6.5);
    expect(item1.normalizedUnit).toBe("un");

    await repo.addItem(household.id, trip.id, {
      name: "Queijo mussarela",
      quantity: 0.5,
      unit: "kg",
      unitPrice: 44,
      totalPrice: 22,
      inputMethod: "voice",
      createdBy: userA.uid,
    });

    const latestTrips = tripSnapshots[tripSnapshots.length - 1];
    const updatedTrip = latestTrips.find((t) => t.id === trip.id);
    expect(updatedTrip?.itemCount).toBe(2);
    expect(updatedTrip?.totalAmount).toBe(35);
    expect(itemSnapshots[itemSnapshots.length - 1]).toHaveLength(2);

    unsubItems();
    unsubTrips();
  });

  it("supports deleting an item and re-adding it via undo", async () => {
    const household = await repo.ensureUserHousehold(userA);
    const trip = await repo.createTrip(household.id, {
      supermarketName: "Carrefour",
      createdBy: userA.uid,
    });

    const added = await repo.addItem(household.id, trip.id, {
      name: "Café Pilão 500g",
      canonicalName: "Café 500g",
      brand: "Pilão",
      quantity: 1,
      unit: "un",
      unitPrice: 18.9,
      inputMethod: "manual",
      createdBy: userA.uid,
    });

    let latestItems: ShoppingItem[] = [];
    let latestTrips: ShoppingTrip[] = [];
    const unsubItems = repo.subscribeTripItems(household.id, trip.id, (items) => {
      latestItems = items;
    });
    const unsubTrips = repo.subscribeTrips(household.id, (trips) => {
      latestTrips = trips;
    });

    await repo.deleteItem(household.id, trip.id, added.id);
    expect(latestItems).toHaveLength(0);
    expect(latestTrips[0]?.itemCount).toBe(0);
    expect(latestTrips[0]?.totalAmount).toBe(0);

    // Undo: re-add the deleted item preserving its original ID
    const restored = await repo.addItem(household.id, trip.id, {
      id: added.id,
      name: added.name,
      canonicalKey: added.canonicalKey,
      canonicalName: added.canonicalName,
      brand: added.brand,
      quantity: added.quantity,
      unit: added.unit,
      unitPrice: added.unitPrice,
      totalPrice: added.totalPrice,
      inputMethod: added.inputMethod,
      createdBy: added.createdBy,
    });

    expect(restored.id).toBe(added.id);
    expect(latestItems).toHaveLength(1);
    expect(latestTrips[0]?.itemCount).toBe(1);
    expect(latestTrips[0]?.totalAmount).toBe(18.9);

    unsubItems();
    unsubTrips();
  });

  it("populates products and priceHistory on completeTrip and recomputes accurately when editing or deleting completed trip items", async () => {
    const household = await repo.ensureUserHousehold(userA);

    let latestProducts: ProductSummary[] = [];
    const unsubProducts = repo.subscribeProducts(household.id, (products) => {
      latestProducts = products;
    });

    // Trip 1
    const trip1 = await repo.createTrip(household.id, {
      supermarketName: "Carrefour",
      createdBy: userA.uid,
    });
    const t1Item = await repo.addItem(household.id, trip1.id, {
      name: "Leite condensado Moça",
      canonicalName: "Leite condensado",
      brand: "Moça",
      quantity: 2,
      unit: "un",
      unitPrice: 6.5,
      inputMethod: "voice",
      createdBy: userA.uid,
    });

    // Before completion, products should still be empty
    expect(latestProducts).toHaveLength(0);

    const completed1 = await repo.completeTrip(household.id, trip1.id);
    expect(completed1.status).toBe("completed");
    expect(completed1.completedAt).toBeTruthy();

    expect(latestProducts).toHaveLength(1);
    expect(latestProducts[0]).toMatchObject({
      canonicalKey: "leite-condensado",
      minUnitPrice: 6.5,
      maxUnitPrice: 6.5,
      lastUnitPrice: 6.5,
      totalSpent: 13,
      totalQuantityBought: 2,
      purchaseCount: 1,
      lastSupermarket: "Carrefour",
    });

    // Trip 2 with higher price
    const trip2 = await repo.createTrip(household.id, {
      supermarketName: "Pão de Açúcar",
      createdBy: userA.uid,
    });
    const t2Item = await repo.addItem(household.id, trip2.id, {
      name: "Leite condensado Itambé",
      canonicalName: "Leite condensado",
      brand: "Itambé",
      quantity: 1,
      unit: "un",
      unitPrice: 9.0,
      inputMethod: "manual",
      createdBy: userA.uid,
    });
    await repo.completeTrip(household.id, trip2.id);

    const historyAfter2 = await repo.getProductPriceHistory(
      household.id,
      "leite-condensado"
    );
    expect(historyAfter2).toHaveLength(2);
    expect(latestProducts[0]).toMatchObject({
      minUnitPrice: 6.5,
      maxUnitPrice: 9.0,
      totalSpent: 22,
      totalQuantityBought: 3,
      purchaseCount: 2,
    });

    // Edit the expensive item on completed Trip 2 down to 7.00 -> maxUnitPrice must drop to 7.00!
    await repo.updateItem(household.id, trip2.id, t2Item.id, {
      unitPrice: 7.0,
      totalPrice: 7.0,
    });

    expect(latestProducts[0]).toMatchObject({
      minUnitPrice: 6.5,
      maxUnitPrice: 7.0,
      totalSpent: 20,
      totalQuantityBought: 3,
      purchaseCount: 2,
    });

    // Delete item from completed Trip 2 -> maxUnitPrice drops back to 6.50
    await repo.deleteItem(household.id, trip2.id, t2Item.id);
    const historyAfterDelete = await repo.getProductPriceHistory(
      household.id,
      "leite-condensado"
    );
    expect(historyAfterDelete).toHaveLength(1);
    expect(latestProducts[0]).toMatchObject({
      minUnitPrice: 6.5,
      maxUnitPrice: 6.5,
      totalSpent: 13,
      totalQuantityBought: 2,
      purchaseCount: 1,
    });

    // Delete last remaining item -> product summary is removed cleanly
    await repo.deleteItem(household.id, trip1.id, t1Item.id);
    expect(latestProducts).toHaveLength(0);

    unsubProducts();
  });

  it("seeds 3 months of realistic demo data with price history", async () => {
    const household = await repo.ensureUserHousehold(userA);
    expect(repo.seedDemoData).toBeDefined();

    await repo.seedDemoData!(household.id, userA.uid);

    let trips: ShoppingTrip[] = [];
    let products: ProductSummary[] = [];
    const unsubTrips = repo.subscribeTrips(household.id, (t) => {
      trips = t;
    });
    const unsubProducts = repo.subscribeProducts(household.id, (p) => {
      products = p;
    });

    expect(trips.length).toBeGreaterThanOrEqual(3);
    expect(trips.every((t) => t.status === "completed")).toBe(true);
    expect(products.length).toBeGreaterThanOrEqual(4);

    const leiteHistory = await repo.getProductPriceHistory(
      household.id,
      "leite-condensado"
    );
    expect(leiteHistory.length).toBeGreaterThanOrEqual(3);

    unsubTrips();
    unsubProducts();
  });

  it("clamps non-positive quantity to 1 on addItem and updateItem", async () => {
    const household = await repo.ensureUserHousehold(userA);
    const trip = await repo.createTrip(household.id, {
      supermarketName: "Carrefour",
      createdBy: userA.uid,
    });

    const addedZero = await repo.addItem(household.id, trip.id, {
      name: "Detergente Ypê",
      quantity: 0,
      unit: "un",
      unitPrice: 2.5,
      inputMethod: "manual",
      createdBy: userA.uid,
    });

    expect(addedZero.quantity).toBe(1);
    expect(addedZero.totalPrice).toBe(2.5);
    expect(addedZero.normalizedUnitPrice).toBe(2.5);

    const updatedNegative = await repo.updateItem(
      household.id,
      trip.id,
      addedZero.id,
      {
        quantity: -3,
        unitPrice: 3.0,
      }
    );

    expect(updatedNegative.quantity).toBe(1);
    expect(updatedNegative.totalPrice).toBe(3.0);
    expect(updatedNegative.normalizedUnitPrice).toBe(3.0);
  });

  it("falls back to canonicalKey 'item' for emoji-only and symbol-only item names", async () => {
    const household = await repo.ensureUserHousehold(userA);
    const trip = await repo.createTrip(household.id, {
      supermarketName: "Carrefour",
      createdBy: userA.uid,
    });

    const emojiItem = await repo.addItem(household.id, trip.id, {
      name: "🍎",
      quantity: 1,
      unit: "un",
      unitPrice: 4.5,
      inputMethod: "manual",
      createdBy: userA.uid,
    });

    expect(emojiItem.canonicalKey).toBe("item");

    const updatedToSymbols = await repo.updateItem(
      household.id,
      trip.id,
      emojiItem.id,
      { name: "???" }
    );

    expect(updatedToSymbols.canonicalKey).toBe("item");
  });

  it("clamps oversized strings (rawTranscript, name, canonicalName, brand, supermarketName) to Firestore rule bounds", async () => {
    const household = await repo.ensureUserHousehold(userA);
    const trip = await repo.createTrip(household.id, {
      supermarketName: "M".repeat(200),
      createdBy: userA.uid,
    });

    expect(trip.supermarketName).toHaveLength(120);

    const updatedTrip = await repo.updateTrip(household.id, trip.id, {
      supermarketName: "S".repeat(180),
    });
    expect(updatedTrip.supermarketName).toHaveLength(120);

    const item = await repo.addItem(household.id, trip.id, {
      name: "N".repeat(250),
      canonicalName: "C".repeat(250),
      brand: "B".repeat(150),
      rawTranscript: "T".repeat(650),
      quantity: 1,
      unit: "un",
      unitPrice: 10,
      inputMethod: "voice",
      createdBy: userA.uid,
    });

    expect(item.name).toHaveLength(200);
    expect(item.canonicalName).toHaveLength(200);
    expect(item.brand).toHaveLength(100);
    expect(item.rawTranscript).toHaveLength(500);
  });

  it("deletes an active trip along with its items and notifies subscribers", async () => {
    const household = await repo.ensureUserHousehold(userA);
    const trip = await repo.createTrip(household.id, {
      supermarketName: "Angeloni",
      createdBy: userA.uid,
    });
    await repo.addItem(household.id, trip.id, {
      name: "Azeitona",
      canonicalName: "Azeitona",
      quantity: 1,
      unit: "un",
      unitPrice: 12.9,
      inputMethod: "voice",
      createdBy: userA.uid,
    });

    const latestTrips: ShoppingTrip[][] = [];
    const latestItems: ShoppingItem[][] = [];
    const unsubTrips = repo.subscribeTrips(household.id, (trips) => {
      latestTrips.push(trips);
    });
    const unsubItems = repo.subscribeTripItems(household.id, trip.id, (items) => {
      latestItems.push(items);
    });

    expect(latestTrips.at(-1)).toHaveLength(1);
    expect(latestItems.at(-1)).toHaveLength(1);

    await repo.deleteTrip(household.id, trip.id);

    expect(latestTrips.at(-1)).toHaveLength(0);
    expect(latestItems.at(-1)).toHaveLength(0);

    // Deleting an already-removed / non-existent trip is a safe no-op
    await expect(
      repo.deleteTrip(household.id, "non-existent-trip")
    ).resolves.toBeUndefined();

    unsubTrips();
    unsubItems();
  });

  it("rejects deleting a completed trip and preserves its data", async () => {
    const household = await repo.ensureUserHousehold(userA);
    const trip = await repo.createTrip(household.id, {
      supermarketName: "Carrefour",
      createdBy: userA.uid,
    });
    await repo.addItem(household.id, trip.id, {
      name: "Arroz 5kg",
      canonicalName: "Arroz",
      quantity: 1,
      unit: "un",
      unitPrice: 28,
      inputMethod: "manual",
      createdBy: userA.uid,
    });
    await repo.completeTrip(household.id, trip.id);

    await expect(repo.deleteTrip(household.id, trip.id)).rejects.toThrow(
      /em andamento/i
    );

    const tripsSnapshot: ShoppingTrip[][] = [];
    const unsub = repo.subscribeTrips(household.id, (trips) => {
      tripsSnapshot.push(trips);
    });
    expect(tripsSnapshot.at(-1)).toHaveLength(1);
    expect(tripsSnapshot.at(-1)?.[0].id).toBe(trip.id);
    unsub();
  });

  it("lists all households a user belongs to and allows switching active household back and forth", async () => {
    const ownHousehold = await repo.ensureUserHousehold(userA);
    const otherHousehold = await repo.ensureUserHousehold(userB);

    // Initially userA only belongs to their own household
    expect(await repo.listUserHouseholds(userA.uid)).toEqual([ownHousehold]);

    // userA joins userB's household
    await repo.joinHouseholdByCode(userA, otherHousehold.inviteCode);
    const householdsAfterJoin = await repo.listUserHouseholds(userA.uid);
    expect(householdsAfterJoin.map((h) => h.id)).toEqual([
      ownHousehold.id,
      otherHousehold.id,
    ]);

    // Switch back to ownHousehold and verify ensureUserHousehold remembers it
    const switchedBack = await repo.setActiveHousehold(userA, ownHousehold.id);
    expect(switchedBack.id).toBe(ownHousehold.id);
    const ensured = await repo.ensureUserHousehold(userA);
    expect(ensured.id).toBe(ownHousehold.id);

    // Non-member cannot switch into another user's household
    await expect(
      repo.setActiveHousehold(userB, ownHousehold.id)
    ).rejects.toThrow(/não faz parte/i);
  });
});



