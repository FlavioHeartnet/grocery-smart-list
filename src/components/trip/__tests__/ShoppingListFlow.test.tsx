import React from "react";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import TripDetailPage from "@/app/trips/[tripId]/page";
import { AppProvider } from "@/context/AppContext";
import { createLocalRepository } from "@/lib/repository/localRepository";

let mockedTripId = "trip_1";

vi.mock("next/navigation", () => ({
  useParams: () => ({ tripId: mockedTripId }),
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    back: vi.fn(),
  }),
  usePathname: () => `/trips/${mockedTripId}`,
}));

vi.mock("@/lib/firebase/client", () => ({
  isFirebaseConfigured: () => false,
  getFirebaseAuth: () => null,
  getFirebaseDb: () => null,
  getFirebaseApp: () => null,
}));

async function setupTripHarness(storageKey: string) {
  const repo = createLocalRepository(storageKey);
  const household = await repo.ensureUserHousehold({
    uid: "local-user",
    displayName: "Você",
    email: "local@grocery-smart-list.app",
  });
  const trip = await repo.createTrip(household.id, {
    supermarketName: "Atacadão",
    createdBy: "local-user",
  });
  mockedTripId = trip.id;
  return { repo, household, trip };
}

describe("Active Shopping List Flow", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("adds an item manually and updates the live table and running total immediately", async () => {
    const { repo } = await setupTripHarness("test-manual-add");

    render(
      <AppProvider repositoryOverride={repo}>
        <TripDetailPage />
      </AppProvider>
    );

    await screen.findByText(/Atacadão/i);

    const manualBtn = screen.getByRole("button", { name: /\+\s*Manual/i });
    fireEvent.click(manualBtn);

    const nameInput = await screen.findByLabelText(/Produto/i);
    const qtyInput = screen.getByLabelText(/Quantidade/i);
    const unitPriceInput = screen.getByLabelText(/Preço unitário/i);

    fireEvent.change(nameInput, { target: { value: "Café Pilão" } });
    fireEvent.change(qtyInput, { target: { value: "2" } });
    fireEvent.change(unitPriceInput, { target: { value: "18,50" } });

    const submitBtn = screen.getByRole("button", { name: /Adicionar à lista/i });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(screen.getByText("Café Pilão")).toBeInTheDocument();
    });

    // 2 * 18.50 = R$ 37,00
    expect(screen.getAllByText(/37,00/).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(/1 item/i)).toBeInTheDocument();
  });

  it("adds a voice item directly without confirmation modal and allows Desfazer to remove it", async () => {
    const { repo } = await setupTripHarness("test-voice-direct-add");

    render(
      <AppProvider repositoryOverride={repo}>
        <TripDetailPage />
      </AppProvider>
    );

    await screen.findByText(/Atacadão/i);

    // Open quick voice text fallback input to deterministically trigger voice direct-add
    const voiceTextToggle = screen.getByRole("button", {
      name: /Digitar frase de voz/i,
    });
    fireEvent.click(voiceTextToggle);

    const voiceInput = await screen.findByLabelText(/Frase por voz/i);
    fireEvent.change(voiceInput, {
      target: { value: "2 leites condensados 6 e 50 cada" },
    });

    const voiceSubmit = screen.getByRole("button", {
      name: /Enviar frase/i,
    });
    fireEvent.click(voiceSubmit);

    // Item appears directly in the list without any confirmation modal
    await waitFor(() => {
      const list = screen.getByRole("list");
      expect(
        within(list).getByText(/Leites Condensados/i)
      ).toBeInTheDocument();
      expect(within(list).getByText(/13,00/)).toBeInTheDocument();
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    // Undo snackbar appears with Desfazer button
    const undoStatus = await screen.findByRole("status");
    expect(undoStatus).toHaveTextContent(/Adicionado:/i);
    const undoButton = screen.getByRole("button", { name: /Desfazer/i });
    fireEvent.click(undoButton);

    await waitFor(() => {
      expect(screen.queryByRole("list")).not.toBeInTheDocument();
    });
    expect(screen.getByText(/Sua lista está vazia/i)).toBeInTheDocument();
    expect(screen.getByText(/0 itens/i)).toBeInTheDocument();
  });

  it("shows 'Definir preço' badge for voice item with missing price and lets user tap row to set price", async () => {
    const { repo } = await setupTripHarness("test-missing-price");

    render(
      <AppProvider repositoryOverride={repo}>
        <TripDetailPage />
      </AppProvider>
    );

    await screen.findByText(/Atacadão/i);

    const voiceTextToggle = screen.getByRole("button", {
      name: /Digitar frase de voz/i,
    });
    fireEvent.click(voiceTextToggle);

    const voiceInput = await screen.findByLabelText(/Frase por voz/i);
    fireEvent.change(voiceInput, {
      target: { value: "detergente Ypê" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Enviar frase/i }));

    // Item appears with "Definir preço" badge
    const badge = await screen.findByText(/Definir preço/i);
    expect(badge).toBeInTheDocument();
    const list = screen.getByRole("list");
    expect(within(list).getByText(/^Detergente$/i)).toBeInTheDocument();
    expect(within(list).getByText(/^Ypê$/i)).toBeInTheDocument();

    // Tap the item row to open ItemEditorSheet
    fireEvent.click(badge);

    const dialog = await screen.findByRole("dialog");
    expect(dialog).toBeInTheDocument();

    const unitPriceInput = screen.getByLabelText(/Preço unitário/i);
    fireEvent.change(unitPriceInput, { target: { value: "3,49" } });

    const saveBtn = screen.getByRole("button", { name: /Salvar alterações/i });
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(screen.queryByText(/Definir preço/i)).not.toBeInTheDocument();
    });
    expect(screen.getAllByText(/3,49/).length).toBeGreaterThanOrEqual(2);
  });

  it("marks trip completed when tapping Finalizar compra and shows completed banner + Phase 2 OCR card", async () => {
    const { repo } = await setupTripHarness("test-complete-trip");

    render(
      <AppProvider repositoryOverride={repo}>
        <TripDetailPage />
      </AppProvider>
    );

    await screen.findByText(/Atacadão/i);

    const finalizeBtn = screen.getByRole("button", {
      name: /Finalizar compra/i,
    });
    fireEvent.click(finalizeBtn);

    await waitFor(() => {
      expect(screen.getByText(/Compra finalizada/i)).toBeInTheDocument();
    });

    expect(
      screen.getByText(/Conferir com Nota Fiscal \(OCR\)/i)
    ).toBeInTheDocument();
    expect(screen.getByText(/Em breve · Fase 2/i)).toBeInTheDocument();
  });

  it("supports swipe-left to delete an item with Undo restoration", async () => {
    const { repo, household, trip } = await setupTripHarness("test-swipe-delete");
    await repo.addItem(household.id, trip.id, {
      name: "Café Melitta",
      canonicalKey: "cafe",
      canonicalName: "Café",
      brand: "Melitta",
      quantity: 1,
      unit: "un",
      unitPrice: 18.5,
      totalPrice: 18.5,
      inputMethod: "manual",
      createdBy: "local-user",
    });

    render(
      <AppProvider repositoryOverride={repo}>
        <TripDetailPage />
      </AppProvider>
    );

    const itemText = await screen.findByText(/Café Melitta/i);
    const swipeContainer = itemText.closest('[role="button"]')!;

    // Simulate swipe left gesture
    fireEvent.touchStart(swipeContainer, {
      touches: [{ clientX: 260, clientY: 120 }],
    });
    fireEvent.touchMove(swipeContainer, {
      touches: [{ clientX: 160, clientY: 122 }],
    });
    fireEvent.touchEnd(swipeContainer);

    // Click the revealed delete action
    const deleteBtn = screen.getByRole("button", {
      name: /Excluir Café Melitta/i,
    });
    fireEvent.click(deleteBtn);

    await waitFor(() => {
      expect(screen.queryByText(/Café Melitta/i)).not.toBeInTheDocument();
    });

    // Undo snackbar restores the deleted item
    const undoBtn = await screen.findByRole("button", { name: /Desfazer/i });
    fireEvent.click(undoBtn);

    expect(await screen.findByText(/Café Melitta/i)).toBeInTheDocument();
  });
});
