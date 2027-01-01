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

  it("keeps swipe-delete red backdrop and Excluir button hidden behind newly added voice items", async () => {
    const { repo } = await setupTripHarness("test-voice-no-red-bleed");

    render(
      <AppProvider repositoryOverride={repo}>
        <TripDetailPage />
      </AppProvider>
    );

    await screen.findByText(/Atacadão/i);

    fireEvent.click(
      screen.getByRole("button", { name: /Digitar frase de voz/i })
    );
    const voiceInput = await screen.findByLabelText(/Frase por voz/i);
    fireEvent.change(voiceInput, {
      target: { value: "azeitona 12 e 90" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Enviar frase/i }));

    const itemNameEl = await within(
      await screen.findByRole("list")
    ).findByText(/Azeitona/i);

    const foregroundContainer = itemNameEl.closest('[role="button"]')!;
    const rowContent = foregroundContainer.firstElementChild!;
    const swipeWrapper = foregroundContainer.parentElement!;
    const deleteBtn = screen.getByLabelText(/Excluir Azeitona/i);
    const deleteBackdrop = deleteBtn.parentElement!;

    // While closed, the red backdrop and Excluir button must be visually hidden
    expect(swipeWrapper).not.toHaveClass("bg-rose-600");
    expect(deleteBackdrop).toHaveClass("opacity-0");
    expect(deleteBackdrop).toHaveClass("pointer-events-none");

    // Foreground must be opaque so the delete action can never bleed through
    expect(foregroundContainer).toHaveClass("bg-white");
    expect(rowContent).toHaveClass("bg-emerald-50");
    expect(rowContent.className).not.toContain("bg-emerald-50/");

    // Swiping left reveals the red backdrop and Excluir action
    fireEvent.touchStart(foregroundContainer, {
      touches: [{ clientX: 260, clientY: 120 }],
    });
    fireEvent.touchMove(foregroundContainer, {
      touches: [{ clientX: 160, clientY: 122 }],
    });
    fireEvent.touchEnd(foregroundContainer);

    expect(swipeWrapper).toHaveClass("bg-rose-600");
    expect(deleteBackdrop).toHaveClass("opacity-100");
    expect(deleteBackdrop).not.toHaveClass("pointer-events-none");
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

  it("marks trip completed when tapping Finalizar compra and shows completed banner + Conferir nota CTA", async () => {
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
      screen.getByText(/Conferir com Nota Fiscal/i)
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Conferir nota/i })
    ).toBeInTheDocument();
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

    // Hidden delete button should not be tabbable or exposed to assistive tech while closed
    const hiddenDeleteBtn = screen.getByLabelText(/Excluir Café Melitta/i);
    expect(hiddenDeleteBtn).toHaveAttribute("tabindex", "-1");
    expect(hiddenDeleteBtn).toHaveAttribute("aria-hidden", "true");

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
    expect(deleteBtn).toHaveAttribute("tabindex", "0");
    expect(deleteBtn).toHaveAttribute("aria-hidden", "false");
    fireEvent.click(deleteBtn);

    await waitFor(() => {
      expect(screen.queryByText(/Café Melitta/i)).not.toBeInTheDocument();
    });

    // Undo snackbar restores the deleted item
    const undoBtn = await screen.findByRole("button", { name: /Desfazer/i });
    fireEvent.click(undoBtn);

    expect(await screen.findByText(/Café Melitta/i)).toBeInTheDocument();
  });

  it("restores another member's swipe-deleted item with current user's uid (C4)", async () => {
    const { repo, household, trip } = await setupTripHarness("test-undo-uid");
    await repo.addItem(household.id, trip.id, {
      name: "Azeite Gallo",
      canonicalKey: "azeite",
      canonicalName: "Azeite",
      quantity: 1,
      unit: "un",
      unitPrice: 39.9,
      totalPrice: 39.9,
      inputMethod: "manual",
      createdBy: "other-household-member",
    });

    const addItemSpy = vi.spyOn(repo, "addItem");

    render(
      <AppProvider repositoryOverride={repo}>
        <TripDetailPage />
      </AppProvider>
    );

    const itemText = await screen.findByText(/Azeite Gallo/i);
    const swipeContainer = itemText.closest('[role="button"]')!;

    fireEvent.touchStart(swipeContainer, {
      touches: [{ clientX: 260, clientY: 120 }],
    });
    fireEvent.touchMove(swipeContainer, {
      touches: [{ clientX: 160, clientY: 122 }],
    });
    fireEvent.touchEnd(swipeContainer);

    fireEvent.click(
      screen.getByRole("button", { name: /Excluir Azeite Gallo/i })
    );

    const undoBtn = await screen.findByRole("button", { name: /Desfazer/i });
    fireEvent.click(undoBtn);

    await waitFor(() => {
      expect(addItemSpy).toHaveBeenCalledWith(
        household.id,
        trip.id,
        expect.objectContaining({
          name: "Azeite Gallo",
          createdBy: "local-user",
        })
      );
    });
  });

  it("parses Brazilian thousands separators and closes modal sheets with Escape (I3)", async () => {
    const { repo } = await setupTripHarness("test-br-decimals-esc");

    render(
      <AppProvider repositoryOverride={repo}>
        <TripDetailPage />
      </AppProvider>
    );

    await screen.findByText(/Atacadão/i);

    // Open ManualAddSheet and close with Escape
    fireEvent.click(screen.getByRole("button", { name: /\+\s*Manual/i }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    // Re-open ManualAddSheet and enter Brazilian thousands formatted price "1.234,56"
    fireEvent.click(screen.getByRole("button", { name: /\+\s*Manual/i }));
    fireEvent.change(await screen.findByLabelText(/Produto/i), {
      target: { value: "Cesta Básica" },
    });
    fireEvent.change(screen.getByLabelText(/Quantidade/i), {
      target: { value: "1" },
    });
    fireEvent.change(screen.getByLabelText(/Preço unitário/i), {
      target: { value: "1.234,56" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Adicionar à lista/i }));

    await waitFor(() => {
      expect(screen.getByText("Cesta Básica")).toBeInTheDocument();
    });
    expect(screen.getAllByText(/1\.234,56/).length).toBeGreaterThanOrEqual(2);
  });

  it("passes empty string when clearing supermarket name or item brand (I4)", async () => {
    const { repo, household, trip } = await setupTripHarness("test-clear-fields");
    const item = await repo.addItem(household.id, trip.id, {
      name: "Arroz",
      canonicalKey: "arroz",
      canonicalName: "Arroz",
      brand: "Camil",
      quantity: 1,
      unit: "kg",
      unitPrice: 7.5,
      totalPrice: 7.5,
      inputMethod: "manual",
      createdBy: "local-user",
    });

    const updateTripSpy = vi.spyOn(repo, "updateTrip");
    const updateItemSpy = vi.spyOn(repo, "updateItem");

    render(
      <AppProvider repositoryOverride={repo}>
        <TripDetailPage />
      </AppProvider>
    );

    // Clear supermarket name
    const marketBtn = await screen.findByTitle(/Toque para editar o supermercado/i);
    fireEvent.click(marketBtn);
    const marketInput = await screen.findByLabelText(/Nome do supermercado/i);
    fireEvent.change(marketInput, { target: { value: "   " } });
    fireEvent.blur(marketInput);

    await waitFor(() => {
      expect(updateTripSpy).toHaveBeenCalledWith(household.id, trip.id, {
        supermarketName: "",
      });
    });

    // Clear item brand
    const itemText = await screen.findByText(/^Arroz$/i);
    fireEvent.click(itemText);
    const brandInput = await screen.findByLabelText(/Marca/i);
    fireEvent.change(brandInput, { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: /Salvar alterações/i }));

    await waitFor(() => {
      expect(updateItemSpy).toHaveBeenCalledWith(
        household.id,
        trip.id,
        item.id,
        expect.objectContaining({ brand: "" })
      );
    });
  });
});
