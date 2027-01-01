import React from "react";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import DashboardPage from "@/app/dashboard/page";
import { AppProvider } from "@/context/AppContext";
import { createLocalRepository } from "@/lib/repository/localRepository";
import type { GroceryRepository } from "@/lib/repository/types";
import type {
  Household,
  PriceHistoryEntry,
  ProductSummary,
  ShoppingTrip,
} from "@/types/grocery";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    back: vi.fn(),
  }),
  usePathname: () => "/dashboard",
}));

vi.mock("@/lib/firebase/client", () => ({
  isFirebaseConfigured: () => false,
  getFirebaseAuth: () => null,
  getFirebaseDb: () => null,
  getFirebaseApp: () => null,
}));

vi.mock("recharts", async () => {
  const actual = await vi.importActual<typeof import("recharts")>("recharts");
  return {
    ...actual,
    ResponsiveContainer: ({
      children,
    }: {
      children: React.ReactElement;
    }) => (
      <div style={{ width: 400, height: 224 }}>
        {React.isValidElement(children)
          ? React.cloneElement(
              children as React.ReactElement<{ width?: number; height?: number }>,
              { width: 400, height: 224 }
            )
          : children}
      </div>
    ),
  };
});

class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}

function buildPopulatedRepository(): GroceryRepository {
  const household: Household = {
    id: "hh_dash",
    name: "Casa de Teste",
    memberIds: ["local-user"],
    inviteCode: "DASH01",
    createdAt: "2026-10-01T10:00:00.000Z",
    updatedAt: "2026-10-01T10:00:00.000Z",
  };

  const trips: ShoppingTrip[] = [
    {
      id: "trip_1",
      supermarketName: "Carrefour",
      status: "completed",
      startedAt: "2026-10-10T10:00:00.000Z",
      completedAt: "2026-10-10T11:00:00.000Z",
      totalAmount: 150.0,
      itemCount: 5,
      createdBy: "local-user",
      updatedAt: "2026-10-10T11:00:00.000Z",
    },
    {
      id: "trip_2",
      supermarketName: "Atacadão",
      status: "completed",
      startedAt: "2026-11-15T10:00:00.000Z",
      completedAt: "2026-11-15T11:00:00.000Z",
      totalAmount: 250.0,
      itemCount: 8,
      createdBy: "local-user",
      updatedAt: "2026-11-15T11:00:00.000Z",
    },
  ];

  const products: ProductSummary[] = [
    {
      canonicalKey: "leite-condensado",
      canonicalName: "Leite condensado",
      normalizedUnit: "un",
      lastUnitPrice: 7.45,
      minUnitPrice: 6.19,
      maxUnitPrice: 7.45,
      totalQuantityBought: 6,
      totalSpent: 41.2,
      purchaseCount: 4,
      lastPurchasedAt: "2026-11-15T11:00:00.000Z",
      lastSupermarket: "Atacadão",
    },
    {
      canonicalKey: "azeite-extra-virgem",
      canonicalName: "Azeite extra virgem",
      normalizedUnit: "un",
      lastUnitPrice: 44.9,
      minUnitPrice: 39.9,
      maxUnitPrice: 44.9,
      totalQuantityBought: 2,
      totalSpent: 84.8,
      purchaseCount: 2,
      lastPurchasedAt: "2026-11-15T11:00:00.000Z",
      lastSupermarket: "Atacadão",
    },
  ];

  const historyByProduct: Record<string, PriceHistoryEntry[]> = {
    "leite-condensado": [
      {
        id: "trip_1__i1",
        tripId: "trip_1",
        date: "2026-10-10T11:00:00.000Z",
        supermarketName: "Carrefour",
        brand: "Moça",
        unitPrice: 6.19,
        normalizedUnitPrice: 6.19,
        normalizedUnit: "un",
        quantity: 2,
        totalPrice: 12.38,
        itemName: "Leite condensado Moça 395g",
      },
      {
        id: "trip_2__i1",
        tripId: "trip_2",
        date: "2026-11-15T11:00:00.000Z",
        supermarketName: "Atacadão",
        brand: "Itambé",
        unitPrice: 7.45,
        normalizedUnitPrice: 7.45,
        normalizedUnit: "un",
        quantity: 2,
        totalPrice: 14.9,
        itemName: "Leite condensado Itambé 395g",
      },
    ],
    "azeite-extra-virgem": [
      {
        id: "trip_1__i2",
        tripId: "trip_1",
        date: "2026-10-10T11:00:00.000Z",
        supermarketName: "Carrefour",
        brand: "Gallo",
        unitPrice: 39.9,
        normalizedUnitPrice: 39.9,
        normalizedUnit: "un",
        quantity: 1,
        totalPrice: 39.9,
        itemName: "Azeite Gallo 500ml",
      },
      {
        id: "trip_2__i2",
        tripId: "trip_2",
        date: "2026-11-15T11:00:00.000Z",
        supermarketName: "Atacadão",
        brand: "Gallo",
        unitPrice: 44.9,
        normalizedUnitPrice: 44.9,
        normalizedUnit: "un",
        quantity: 1,
        totalPrice: 44.9,
        itemName: "Azeite Gallo 500ml",
      },
    ],
  };

  return {
    ensureUserHousehold: vi.fn().mockResolvedValue(household),
    joinHouseholdByCode: vi.fn().mockResolvedValue(household),
    listUserHouseholds: vi.fn().mockResolvedValue([household]),
    setActiveHousehold: vi.fn().mockResolvedValue(household),
    subscribeHousehold: vi.fn((_id, onChange) => {
      onChange(household);
      return () => {};
    }),
    subscribeTrips: vi.fn((_id, onChange) => {
      onChange(trips);
      return () => {};
    }),
    createTrip: vi.fn(),
    updateTrip: vi.fn(),
    subscribeTripItems: vi.fn(() => () => {}),
    addItem: vi.fn(),
    updateItem: vi.fn(),
    deleteItem: vi.fn(),
    deleteTrip: vi.fn(),
    completeTrip: vi.fn(),
    subscribeProducts: vi.fn((_id, onChange) => {
      onChange(products);
      return () => {};
    }),
    getProductPriceHistory: vi.fn(async (_hhId, key) => historyByProduct[key] ?? []),
    seedDemoData: vi.fn().mockResolvedValue(undefined),
  };
}

describe("DashboardPage", () => {
  beforeEach(() => {
    window.localStorage.clear();
    globalThis.ResizeObserver = ResizeObserverMock as unknown as typeof ResizeObserver;
  });

  afterEach(() => {
    cleanup();
  });

  it("shows empty state with demo seed button and populates charts when clicked", async () => {
    const repo = createLocalRepository("test-dashboard-empty");

    render(
      <AppProvider repositoryOverride={repo}>
        <DashboardPage />
      </AppProvider>
    );

    const seedButton = await screen.findByRole("button", {
      name: /carregar dados de exemplo/i,
    });
    expect(seedButton).toBeInTheDocument();

    fireEvent.click(seedButton);

    await waitFor(() => {
      expect(screen.getByText(/gastos por dia de compra/i)).toBeInTheDocument();
      expect(screen.getByText(/evolução de preços/i)).toBeInTheDocument();
    });

    expect(screen.getByText(/total gasto/i)).toBeInTheDocument();
    expect(screen.getByText(/compras finalizadas/i)).toBeInTheDocument();
    expect(screen.getByText(/ticket médio/i)).toBeInTheDocument();
  });

  it("renders KPI cards, spending history, top items tabs, and interactive price evolution selector", async () => {
    const repo = buildPopulatedRepository();

    render(
      <AppProvider repositoryOverride={repo}>
        <DashboardPage />
      </AppProvider>
    );

    // KPI cards
    await waitFor(() => {
      expect(screen.getByText(/total gasto/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/400,00/)).toBeInTheDocument();
    expect(screen.getByText(/200,00/)).toBeInTheDocument();

    // Spending by day section
    expect(screen.getByText(/gastos por dia de compra/i)).toBeInTheDocument();

    // Price evolution defaults to Leite condensado (most purchases)
    const select = await screen.findByLabelText(/selecionar produto/i);
    expect(select).toHaveValue("leite-condensado");

    await waitFor(() => {
      expect(repo.getProductPriceHistory).toHaveBeenCalledWith(
        "hh_dash",
        "leite-condensado"
      );
      expect(screen.getByText(/\+20,4%/)).toBeInTheDocument();
    });

    // Brand filter pills appear because Moça & Itambé exist
    expect(screen.getByRole("button", { name: "Todas" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Moça" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Itambé" })).toBeInTheDocument();

    // Switching product loads Azeite extra virgem price history
    fireEvent.change(select, { target: { value: "azeite-extra-virgem" } });
    await waitFor(() => {
      expect(repo.getProductPriceHistory).toHaveBeenCalledWith(
        "hh_dash",
        "azeite-extra-virgem"
      );
      expect(screen.getByText(/\+12,5%/)).toBeInTheDocument();
    });

    // Top items panel switches between Mais caros and Mais comprados
    const mostExpensiveTab = screen.getByRole("tab", { name: /mais caros/i });
    const mostRelevantTab = screen.getByRole("tab", { name: /mais comprados/i });
    expect(mostExpensiveTab).toHaveAttribute("aria-selected", "true");
    expect(screen.getAllByText(/azeite extra virgem/i).length).toBeGreaterThan(0);

    fireEvent.click(mostRelevantTab);
    expect(mostRelevantTab).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText(/4 compras/i)).toBeInTheDocument();
  });
});
