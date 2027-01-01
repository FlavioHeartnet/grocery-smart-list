import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import HomePage from "@/app/page";
import { HouseholdPanel } from "@/components/household/HouseholdPanel";
import { AppProvider } from "@/context/AppContext";
import { createLocalRepository } from "@/lib/repository/localRepository";
import type { GroceryRepository } from "@/lib/repository/types";
import type { Household, ShoppingTrip } from "@/types/grocery";

const pushMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: pushMock,
    replace: vi.fn(),
    back: vi.fn(),
  }),
  usePathname: () => "/",
}));

vi.mock("@/lib/firebase/client", () => ({
  isFirebaseConfigured: () => false,
  getFirebaseAuth: () => null,
  getFirebaseDb: () => null,
  getFirebaseApp: () => null,
}));

function buildMockRepository(
  overrides: Partial<GroceryRepository> = {}
): GroceryRepository {
  const defaultHousehold: Household = {
    id: "hh_1",
    name: "Casa de Você",
    memberIds: ["local-user", "partner-1"],
    inviteCode: "FAM999",
    createdAt: "2026-10-01T10:00:00.000Z",
    updatedAt: "2026-10-01T10:00:00.000Z",
  };

  const defaultTrips: ShoppingTrip[] = [];

  return {
    ensureUserHousehold: vi.fn().mockResolvedValue(defaultHousehold),
    joinHouseholdByCode: vi.fn().mockResolvedValue({
      ...defaultHousehold,
      id: "hh_2",
      name: "Casa da Maria",
      inviteCode: "MARIA1",
    }),
    subscribeHousehold: vi.fn((_id, onChange) => {
      onChange(defaultHousehold);
      return () => {};
    }),
    subscribeTrips: vi.fn((_id, onChange) => {
      onChange(defaultTrips);
      return () => {};
    }),
    createTrip: vi.fn().mockResolvedValue({
      id: "trip_new_1",
      supermarketName: "Atacadão",
      status: "active",
      startedAt: new Date().toISOString(),
      totalAmount: 0,
      itemCount: 0,
      createdBy: "local-user",
      updatedAt: new Date().toISOString(),
    }),
    updateTrip: vi.fn(),
    subscribeTripItems: vi.fn(() => () => {}),
    addItem: vi.fn(),
    updateItem: vi.fn(),
    deleteItem: vi.fn(),
    completeTrip: vi.fn().mockResolvedValue({
      id: "trip_old",
      supermarketName: "Carrefour",
      status: "completed",
      startedAt: "2026-12-29T12:00:00.000Z",
      completedAt: new Date().toISOString(),
      totalAmount: 145.5,
      itemCount: 6,
      createdBy: "local-user",
      updatedAt: new Date().toISOString(),
    }),
    subscribeProducts: vi.fn((_id, onChange) => {
      onChange([]);
      return () => {};
    }),
    getProductPriceHistory: vi.fn().mockResolvedValue([]),
    seedDemoData: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

describe("Home screen and Household panel", () => {
  beforeEach(() => {
    pushMock.mockReset();
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("renders Nova Compra CTA, optional supermarket input, and recent supermarket quick-chips", async () => {
    const recentTrips: ShoppingTrip[] = [
      {
        id: "trip_1",
        supermarketName: "Atacadão",
        status: "completed",
        startedAt: "2026-12-20T12:00:00.000Z",
        completedAt: "2026-12-20T13:00:00.000Z",
        totalAmount: 320.5,
        itemCount: 14,
        createdBy: "local-user",
        updatedAt: "2026-12-20T13:00:00.000Z",
      },
      {
        id: "trip_2",
        supermarketName: "Carrefour",
        status: "completed",
        startedAt: "2026-12-10T12:00:00.000Z",
        completedAt: "2026-12-10T13:00:00.000Z",
        totalAmount: 189.9,
        itemCount: 9,
        createdBy: "local-user",
        updatedAt: "2026-12-10T13:00:00.000Z",
      },
    ];

    const repo = buildMockRepository({
      subscribeTrips: vi.fn((_id, onChange) => {
        onChange(recentTrips);
        return () => {};
      }),
    });

    render(
      <AppProvider repositoryOverride={repo}>
        <HomePage />
      </AppProvider>
    );

    const input = await screen.findByPlaceholderText(
      "Ex.: Atacadão, Carrefour..."
    );
    expect(input).toBeInTheDocument();

    const ctaButton = screen.getByRole("button", { name: /Nova Compra/i });
    expect(ctaButton).toBeInTheDocument();

    const atacadaoChip = await screen.findByRole("button", { name: "Atacadão" });
    const carrefourChip = screen.getByRole("button", { name: "Carrefour" });
    expect(atacadaoChip).toBeInTheDocument();
    expect(carrefourChip).toBeInTheDocument();

    fireEvent.click(carrefourChip);
    expect(input).toHaveValue("Carrefour");
  });

  it("creates a new trip and navigates to /trips/[tripId] when clicking Nova Compra", async () => {
    const repo = buildMockRepository();

    render(
      <AppProvider repositoryOverride={repo}>
        <HomePage />
      </AppProvider>
    );

    const input = await screen.findByPlaceholderText(
      "Ex.: Atacadão, Carrefour..."
    );
    fireEvent.change(input, { target: { value: "Atacadão" } });

    const ctaButton = screen.getByRole("button", { name: /Nova Compra/i });
    fireEvent.click(ctaButton);

    await waitFor(() => {
      expect(repo.createTrip).toHaveBeenCalledWith("hh_1", {
        supermarketName: "Atacadão",
        createdBy: "local-user",
      });
    });

    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith("/trips/trip_new_1");
    });
  });

  it("shows a reminder banner for an active trip from a previous day with Continuar and Finalizar actions", async () => {
    const twoDaysAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
    const staleActiveTrip: ShoppingTrip = {
      id: "trip_old",
      supermarketName: "Carrefour",
      status: "active",
      startedAt: twoDaysAgo,
      totalAmount: 145.5,
      itemCount: 6,
      createdBy: "local-user",
      updatedAt: twoDaysAgo,
    };

    const repo = buildMockRepository({
      subscribeTrips: vi.fn((_id, onChange) => {
        onChange([staleActiveTrip]);
        return () => {};
      }),
    });

    render(
      <AppProvider repositoryOverride={repo}>
        <HomePage />
      </AppProvider>
    );

    const banner = await screen.findByRole("region", {
      name: /Compra em aberto/i,
    });
    expect(banner).toBeInTheDocument();
    expect(banner).toHaveTextContent(/Carrefour/i);

    const continueBtn = screen.getByRole("button", { name: /Continuar/i });
    fireEvent.click(continueBtn);
    expect(pushMock).toHaveBeenCalledWith("/trips/trip_old");

    const finalizeBtn = screen.getByRole("button", { name: /Finalizar/i });
    fireEvent.click(finalizeBtn);

    await waitFor(() => {
      expect(repo.completeTrip).toHaveBeenCalledWith("hh_1", "trip_old");
    });
  });

  it("displays household invite code and allows joining another household by code", async () => {
    const localRepo = createLocalRepository("test-household-panel-key");

    // Pre-create another household so we have a real invite code to join
    const otherHousehold = await localRepo.ensureUserHousehold({
      uid: "other-user",
      displayName: "Maria",
      email: "maria@example.com",
    });

    render(
      <AppProvider repositoryOverride={localRepo}>
        <HouseholdPanel />
      </AppProvider>
    );

    // Wait for default local-user household to load
    await waitFor(() => {
      expect(screen.getByText(/Casa de Você/i)).toBeInTheDocument();
    });

    // Invite code copy button is visible
    expect(
      screen.getByRole("button", { name: /Copiar código/i })
    ).toBeInTheDocument();

    // Join the other household by its invite code
    const codeInput = screen.getByPlaceholderText(/Ex\.: ABC123/i);
    fireEvent.change(codeInput, { target: { value: otherHousehold.inviteCode } });

    const joinButton = screen.getByRole("button", {
      name: /Entrar no grupo/i,
    });
    fireEvent.click(joinButton);

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: /Casa de Maria/i })
      ).toBeInTheDocument();
    });

    expect(screen.getByText(otherHousehold.inviteCode)).toBeInTheDocument();
    expect(screen.getByText(/2 membros/i)).toBeInTheDocument();
  });

  it("displays a dismissible sync error alert when a real-time subscription reports an error", async () => {
    const permissionError = Object.assign(new Error("Missing permissions"), {
      code: "permission-denied",
    });

    const repo = buildMockRepository({
      subscribeTrips: vi.fn((_id, _onChange, onError) => {
        onError?.(permissionError);
        return () => {};
      }),
    });

    render(
      <AppProvider repositoryOverride={repo}>
        <HomePage />
      </AppProvider>
    );

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/Sem permissão para sincronizar os dados/i);

    const closeBtn = screen.getByRole("button", {
      name: /Fechar aviso de sincronização/i,
    });
    fireEvent.click(closeBtn);

    await waitFor(() => {
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });
  });
});
