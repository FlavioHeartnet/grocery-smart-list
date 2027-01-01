import React from "react";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ReceiptReconciliationSheet } from "@/components/trip/ReceiptReconciliationSheet";
import type { GroceryRepository } from "@/lib/repository/types";
import type {
  ProductSummary,
  ShoppingItem,
  ShoppingTrip,
} from "@/types/grocery";

function createMockRepository(): GroceryRepository {
  return {
    ensureUserHousehold: vi.fn(),
    joinHouseholdByCode: vi.fn(),
    listUserHouseholds: vi.fn().mockResolvedValue([]),
    setActiveHousehold: vi.fn(),
    subscribeHousehold: vi.fn(() => vi.fn()),
    subscribeTrips: vi.fn(() => vi.fn()),
    createTrip: vi.fn(),
    updateTrip: vi.fn().mockResolvedValue({}),
    subscribeTripItems: vi.fn(() => vi.fn()),
    addItem: vi.fn().mockResolvedValue({}),
    updateItem: vi.fn().mockResolvedValue({}),
    deleteItem: vi.fn().mockResolvedValue(undefined),
    deleteTrip: vi.fn().mockResolvedValue(undefined),
    completeTrip: vi.fn(),
    subscribeProducts: vi.fn(() => vi.fn()),
    getProductPriceHistory: vi.fn().mockResolvedValue([]),
  };
}

const baseTrip: ShoppingTrip = {
  id: "trip-1",
  supermarketName: "Atacadão",
  status: "completed",
  startedAt: "2027-01-01T10:00:00.000Z",
  completedAt: "2027-01-01T11:00:00.000Z",
  totalAmount: 43.0,
  itemCount: 2,
  createdBy: "user-1",
  updatedAt: "2027-01-01T11:00:00.000Z",
};

const baseItems: ShoppingItem[] = [
  {
    id: "item-1",
    name: "Arroz Tio João",
    canonicalKey: "arroz",
    canonicalName: "Arroz",
    brand: "Tio João",
    quantity: 1,
    unit: "pct",
    unitPrice: 25.0,
    normalizedUnitPrice: 25.0,
    normalizedUnit: "un",
    totalPrice: 25.0,
    inputMethod: "manual",
    createdBy: "user-1",
    createdAt: "2027-01-01T10:05:00.000Z",
    updatedAt: "2027-01-01T10:05:00.000Z",
  },
  {
    id: "item-2",
    name: "Café Pilão",
    canonicalKey: "cafe",
    canonicalName: "Café",
    quantity: 1,
    unit: "un",
    unitPrice: 18.0,
    normalizedUnitPrice: 18.0,
    normalizedUnit: "un",
    totalPrice: 18.0,
    inputMethod: "voice",
    createdBy: "user-1",
    createdAt: "2027-01-01T10:10:00.000Z",
    updatedAt: "2027-01-01T10:10:00.000Z",
  },
];

const baseProducts: ProductSummary[] = [
  {
    canonicalKey: "arroz",
    canonicalName: "Arroz",
    normalizedUnit: "un",
    lastUnitPrice: 25.0,
    minUnitPrice: 22.0,
    maxUnitPrice: 26.0,
    totalQuantityBought: 2,
    totalSpent: 50.0,
    purchaseCount: 2,
    lastPurchasedAt: "2027-01-01T10:05:00.000Z",
  },
];

const mockReceiptResponse = {
  receipt: {
    supermarketName: "Atacadão",
    date: "2027-01-01",
    items: [
      {
        name: "Arroz Tio João",
        brand: "Tio João",
        quantity: 1,
        unit: "pct",
        unitPrice: 25.0,
        totalPrice: 25.0,
      },
      {
        name: "Café Pilão",
        brand: "Pilão",
        quantity: 1,
        unit: "un",
        unitPrice: 20.5,
        totalPrice: 20.5,
      },
      {
        name: "Leite Integral Italac",
        brand: "Italac",
        quantity: 2,
        unit: "l",
        unitPrice: 5.5,
        totalPrice: 11.0,
      },
    ],
    receiptTotal: 56.5,
  },
  source: "gemini",
};

describe("ReceiptReconciliationSheet", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("disables capture and gallery inputs and shows offline message when offline", () => {
    const repository = createMockRepository();

    render(
      <ReceiptReconciliationSheet
        isOpen
        onClose={vi.fn()}
        trip={baseTrip}
        items={baseItems}
        products={baseProducts}
        isOnline={false}
        userId="user-1"
        householdId="hh-1"
        repository={repository}
      />
    );

    expect(
      screen.getByText(/Conecte-se à internet para ler a nota fiscal\./i)
    ).toBeInTheDocument();

    expect(screen.getByTestId("receipt-camera-input")).toBeDisabled();
    expect(screen.getByTestId("receipt-gallery-input")).toBeDisabled();
    expect(
      screen.getByRole("button", { name: /Tirar foto da nota/i })
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: /Escolher da galeria/i })
    ).toBeDisabled();
  });

  it("uploads a receipt image, renders reconciliation rows, and applies selected adjustments", async () => {
    const repository = createMockRepository();
    const onClose = vi.fn();
    const onReconciled = vi.fn();

    const fetchMock = vi.spyOn(global, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify(mockReceiptResponse), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );

    render(
      <ReceiptReconciliationSheet
        isOpen
        onClose={onClose}
        trip={baseTrip}
        items={baseItems}
        products={baseProducts}
        isOnline
        userId="user-1"
        householdId="hh-1"
        repository={repository}
        onReconciled={onReconciled}
      />
    );

    const galleryInput = screen.getByTestId("receipt-gallery-input");
    const mockFile = new File(["fake-receipt-image"], "nota.jpg", {
      type: "image/jpeg",
    });

    fireEvent.change(galleryInput, { target: { files: [mockFile] } });

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: /Aplicar ajustes \(2\)/i })
      ).toBeInTheDocument();
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/receipt/ocr",
      expect.objectContaining({ method: "POST" })
    );

    // Summary & rows rendered
    expect(screen.getByText(/Conferidos: 1/i)).toBeInTheDocument();
    expect(screen.getByText(/Divergências: 1/i)).toBeInTheDocument();
    expect(screen.getByText(/Faltando na lista: 1/i)).toBeInTheDocument();
    expect(screen.getByText("Arroz Tio João")).toBeInTheDocument();
    expect(screen.getByText("Café Pilão")).toBeInTheDocument();
    expect(screen.getByText("Leite Integral Italac")).toBeInTheDocument();
    expect(screen.getByText("Preço diferente")).toBeInTheDocument();
    expect(screen.getByText("Faltando na lista")).toBeInTheDocument();
    expect(screen.getByText("Conferido")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: /Aplicar ajustes \(2\)/i })
    );

    await waitFor(() => {
      expect(repository.updateTrip).toHaveBeenCalledTimes(1);
    });

    expect(repository.updateItem).toHaveBeenCalledWith(
      "hh-1",
      "trip-1",
      "item-2",
      {
        quantity: 1,
        unit: "un",
        unitPrice: 20.5,
        totalPrice: 20.5,
        brand: "Pilão",
      }
    );

    expect(repository.addItem).toHaveBeenCalledWith("hh-1", "trip-1", {
      name: "Leite Integral Italac",
      canonicalKey: "leite-integral-italac",
      canonicalName: "Leite Integral Italac",
      brand: "Italac",
      quantity: 2,
      unit: "l",
      unitPrice: 5.5,
      totalPrice: 11.0,
      inputMethod: "manual",
      createdBy: "user-1",
    });

    expect(repository.deleteItem).not.toHaveBeenCalled();

    expect(repository.updateTrip).toHaveBeenCalledWith(
      "hh-1",
      "trip-1",
      expect.objectContaining({
        receiptReconciliation: expect.objectContaining({
          status: "applied",
          receiptTotal: 56.5,
          listTotal: 56.5,
          delta: 0,
          matchedCount: 3,
          discrepancyCount: 0,
        }),
      })
    );

    expect(onReconciled).toHaveBeenCalledWith(
      expect.objectContaining({ status: "applied" })
    );
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("does not re-add an already-added missing_in_list row when retrying after a partial failure", async () => {
    const repository = createMockRepository();
    const onClose = vi.fn();

    vi.mocked(repository.updateTrip)
      .mockRejectedValueOnce(new Error("Falha temporária ao salvar viagem"))
      .mockResolvedValueOnce(baseTrip);

    vi.spyOn(global, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify(mockReceiptResponse), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );

    render(
      <ReceiptReconciliationSheet
        isOpen
        onClose={onClose}
        trip={baseTrip}
        items={baseItems}
        products={baseProducts}
        isOnline
        userId="user-1"
        householdId="hh-1"
        repository={repository}
      />
    );

    const galleryInput = screen.getByTestId("receipt-gallery-input");
    const mockFile = new File(["fake-receipt-image"], "nota.jpg", {
      type: "image/jpeg",
    });

    fireEvent.change(galleryInput, { target: { files: [mockFile] } });

    const applyBtn = await screen.findByRole("button", {
      name: /Aplicar ajustes \(2\)/i,
    });
    fireEvent.click(applyBtn);

    await waitFor(() => {
      expect(
        screen.getByText(/Falha temporária ao salvar viagem/i)
      ).toBeInTheDocument();
    });

    expect(repository.updateItem).toHaveBeenCalledTimes(1);
    expect(repository.addItem).toHaveBeenCalledTimes(1);
    expect(repository.updateTrip).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();

    // Retry clicking the primary save button
    const retryBtn = screen.getByRole("button", {
      name: /Salvar conferência/i,
    });
    fireEvent.click(retryBtn);

    await waitFor(() => {
      expect(repository.updateTrip).toHaveBeenCalledTimes(2);
    });

    // Already-applied mutations must NOT be executed a second time
    expect(repository.updateItem).toHaveBeenCalledTimes(1);
    expect(repository.addItem).toHaveBeenCalledTimes(1);
    expect(repository.updateTrip).toHaveBeenLastCalledWith(
      "hh-1",
      "trip-1",
      expect.objectContaining({
        receiptReconciliation: expect.objectContaining({
          status: "applied",
          receiptTotal: 56.5,
          listTotal: 56.5,
          delta: 0,
          matchedCount: 3,
          discrepancyCount: 0,
        }),
      })
    );
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("matches missing_in_list items against existing household products catalog", async () => {
    const repository = createMockRepository();
    const productsWithMilk: ProductSummary[] = [
      ...baseProducts,
      {
        canonicalKey: "leite-integral",
        canonicalName: "Leite Integral",
        normalizedUnit: "l",
        lastUnitPrice: 5.2,
        minUnitPrice: 4.9,
        maxUnitPrice: 5.5,
        totalQuantityBought: 6,
        totalSpent: 31.2,
        purchaseCount: 3,
        lastPurchasedAt: "2027-01-01T10:05:00.000Z",
      },
    ];

    vi.spyOn(global, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify(mockReceiptResponse), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );

    render(
      <ReceiptReconciliationSheet
        isOpen
        onClose={vi.fn()}
        trip={baseTrip}
        items={baseItems}
        products={productsWithMilk}
        isOnline
        userId="user-1"
        householdId="hh-1"
        repository={repository}
      />
    );

    const galleryInput = screen.getByTestId("receipt-gallery-input");
    const mockFile = new File(["fake-receipt-image"], "nota.jpg", {
      type: "image/jpeg",
    });

    fireEvent.change(galleryInput, { target: { files: [mockFile] } });

    const applyBtn = await screen.findByRole("button", {
      name: /Aplicar ajustes \(2\)/i,
    });
    fireEvent.click(applyBtn);

    await waitFor(() => {
      expect(repository.addItem).toHaveBeenCalledTimes(1);
    });

    expect(repository.addItem).toHaveBeenCalledWith(
      "hh-1",
      "trip-1",
      expect.objectContaining({
        name: "Leite Integral Italac",
        canonicalKey: "leite-integral",
        canonicalName: "Leite Integral",
        brand: "Italac",
      })
    );
  });

  it("saves only the reconciliation summary without mutating items when clicking Salvar só o resumo", async () => {
    const repository = createMockRepository();
    const onClose = vi.fn();
    const onReconciled = vi.fn();

    vi.spyOn(global, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify(mockReceiptResponse), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );

    render(
      <ReceiptReconciliationSheet
        isOpen
        onClose={onClose}
        trip={baseTrip}
        items={baseItems}
        products={baseProducts}
        isOnline
        userId="user-1"
        householdId="hh-1"
        repository={repository}
        onReconciled={onReconciled}
      />
    );

    const galleryInput = screen.getByTestId("receipt-gallery-input");
    const mockFile = new File(["fake-receipt-image"], "nota.jpg", {
      type: "image/jpeg",
    });

    fireEvent.change(galleryInput, { target: { files: [mockFile] } });

    const summaryOnlyBtn = await screen.findByRole("button", {
      name: /Salvar só o resumo/i,
    });
    fireEvent.click(summaryOnlyBtn);

    await waitFor(() => {
      expect(repository.updateTrip).toHaveBeenCalledTimes(1);
    });

    expect(repository.updateItem).not.toHaveBeenCalled();
    expect(repository.addItem).not.toHaveBeenCalled();
    expect(repository.deleteItem).not.toHaveBeenCalled();

    expect(repository.updateTrip).toHaveBeenCalledWith(
      "hh-1",
      "trip-1",
      expect.objectContaining({
        receiptReconciliation: expect.objectContaining({
          status: "discrepancies",
          receiptTotal: 56.5,
          listTotal: 43,
          delta: 13.5,
        }),
      })
    );

    expect(onReconciled).toHaveBeenCalledWith(
      expect.objectContaining({ status: "discrepancies" })
    );
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
