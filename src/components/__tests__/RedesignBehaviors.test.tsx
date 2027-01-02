import React, { StrictMode } from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import HomePage from "@/app/page";
import TripDetailPage from "@/app/trips/[tripId]/page";
import { HouseholdPanel } from "@/components/household/HouseholdPanel";
import { Sheet } from "@/components/ui/Sheet";
import { AppProvider } from "@/context/AppContext";
import { createLocalRepository } from "@/lib/repository/localRepository";
import type { ShoppingItem } from "@/types/grocery";

let tripId = "";

vi.mock("next/navigation", () => ({
  useParams: () => ({ tripId }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
  usePathname: () => "/",
}));

vi.mock("@/lib/firebase/client", () => ({
  configureFirebaseClient: vi.fn(),
  isFirebaseConfigured: () => false,
  getFirebaseAuth: () => null,
  getFirebaseDb: () => null,
  getFirebaseApp: () => null,
}));

async function setup(key: string, prices: Record<string, number>) {
  const repo = createLocalRepository(key);
  const household = await repo.ensureUserHousehold({
    uid: "local-user",
    displayName: "Você",
    email: "local@grocery-smart-list.app",
  });
  const trip = await repo.createTrip(household.id, {
    supermarketName: "Assaí",
    createdBy: "local-user",
  });
  tripId = trip.id;
  for (const [name, price] of Object.entries(prices)) {
    await repo.addItem(household.id, trip.id, {
      name,
      quantity: 1,
      unit: "un",
      unitPrice: price,
      totalPrice: price,
      inputMethod: "manual",
      createdBy: "local-user",
    });
  }
  return { repo, household, trip, completeTrip: vi.spyOn(repo, "completeTrip") };
}

const readItems = (
  repo: ReturnType<typeof createLocalRepository>,
  householdId: string,
  tripId: string
) =>
  new Promise<ShoppingItem[]>((resolve) => {
    repo.subscribeTripItems(householdId, tripId, resolve)();
  });

const renderWith = (
  repo: ReturnType<typeof createLocalRepository>,
  page: React.ReactNode
) => render(<AppProvider repositoryOverride={repo}>{page}</AppProvider>);

describe("redesign behaviors", () => {
  beforeEach(() => window.localStorage.clear());
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("warns before finalizing with an unpriced item and respects the choice", async () => {
    const { repo, completeTrip } = await setup("t-unpriced", {
      Arroz: 21,
      Detergente: 0,
    });
    renderWith(repo, <TripDetailPage />);

    expect(await screen.findByText("1 sem preço")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Finalizar compra" }));
    expect(await screen.findByRole("dialog")).toHaveTextContent(/Detergente/);
    expect(completeTrip).not.toHaveBeenCalled();

    fireEvent.click(
      screen.getByRole("button", { name: "Finalizar mesmo assim" })
    );
    await waitFor(() => expect(completeTrip).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    );
  });

  it("takes the user from the warning straight to the unpriced item", async () => {
    const { repo } = await setup("t-complete-prices", { Detergente: 0 });
    renderWith(repo, <TripDetailPage />);

    await screen.findByText("1 sem preço");
    // A real tap focuses the button; fireEvent.click alone does not.
    const finalize = screen.getByRole("button", { name: "Finalizar compra" });
    finalize.focus();
    fireEvent.click(finalize);
    fireEvent.click(
      await screen.findByRole("button", { name: "Completar preços" })
    );
    expect(await screen.findByLabelText("Produto")).toHaveValue("Detergente");
    expect(screen.getByLabelText(/Preço unitário/)).toHaveFocus();
  });

  it("closes the warning when someone else prices the last item", async () => {
    const { repo, household, trip, completeTrip } = await setup("t-remote", {
      Detergente: 0,
    });
    renderWith(repo, <TripDetailPage />);

    await screen.findByText("1 sem preço");
    fireEvent.click(screen.getByRole("button", { name: "Finalizar compra" }));
    await screen.findByRole("dialog");
    await act(async () => {
      const [item] = await readItems(repo, household.id, trip.id);
      await repo.updateItem(household.id, trip.id, item.id, {
        unitPrice: 3,
        totalPrice: 3,
      });
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(completeTrip).not.toHaveBeenCalled();
  });

  it("undoes an editor deletion with the latest version of the item", async () => {
    const { repo, household, trip } = await setup("t-undo-latest", { Arroz: 21 });
    renderWith(repo, <TripDetailPage />);

    fireEvent.click(await screen.findByText("Arroz"));
    await screen.findByRole("dialog");
    await act(async () => {
      const [item] = await readItems(repo, household.id, trip.id);
      await repo.updateItem(household.id, trip.id, item.id, {
        unitPrice: 30,
        totalPrice: 30,
      });
    });
    fireEvent.click(screen.getByRole("button", { name: "Excluir" }));
    fireEvent.click(await screen.findByRole("button", { name: "Desfazer" }));
    await screen.findByText("Arroz");
    const [restored] = await readItems(repo, household.id, trip.id);
    expect(restored.totalPrice).toBe(30);
  });

  it("shows a voice error even when another error is on screen", async () => {
    const { repo } = await setup("t-two-errors", { Arroz: 21 });
    vi.spyOn(repo, "updateTrip").mockRejectedValue(new Error("Falha no mercado"));
    renderWith(repo, <TripDetailPage />);

    await screen.findByText("Arroz");
    fireEvent.click(screen.getByTitle("Toque para editar o supermercado"));
    const market = screen.getByLabelText("Nome do supermercado");
    fireEvent.change(market, { target: { value: "Extra" } });
    fireEvent.submit(market.closest("form")!);
    expect(await screen.findByText("Falha no mercado")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Falar" }));
    await waitFor(() => expect(screen.getAllByRole("alert")).toHaveLength(2));
  });

  it("warns on Home before finalizing an old trip with an unpriced item", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 5, 1, 12) });
    const { repo, completeTrip } = await setup("t-home-unpriced", { Café: 0 });
    vi.setSystemTime(new Date(2026, 5, 3, 12));
    renderWith(repo, <HomePage />);

    await screen.findByText(/1 sem preço/);
    fireEvent.click(screen.getByRole("button", { name: "Finalizar" }));
    expect(await screen.findByRole("dialog")).toHaveTextContent(/Café/);
    expect(completeTrip).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole("button", { name: "Finalizar mesmo assim" })
    );
    await waitFor(() => expect(completeTrip).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    );
  });

  it("keeps the autofocused field focused under StrictMode", () => {
    const trigger = document.createElement("button");
    document.body.append(trigger);
    trigger.focus();
    const { unmount } = render(
      <StrictMode>
        <Sheet titleId="t" title="Teste" onClose={() => {}}>
          <input aria-label="Campo" autoFocus />
        </Sheet>
      </StrictMode>
    );
    expect(screen.getByLabelText("Campo")).toHaveFocus();
    unmount();
    expect(trigger).toHaveFocus();
    trigger.remove();
  });

  it("finalizes in one tap when every item has a price", async () => {
    const { repo, completeTrip } = await setup("t-priced", { Arroz: 21 });
    renderWith(repo, <TripDetailPage />);

    await screen.findByText("Arroz");
    fireEvent.click(screen.getByRole("button", { name: "Finalizar compra" }));
    await waitFor(() => expect(completeTrip).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("offers undo after deleting from the editor", async () => {
    const { repo } = await setup("t-editor-undo", { Arroz: 21 });
    renderWith(repo, <TripDetailPage />);

    fireEvent.click(await screen.findByText("Arroz"));
    fireEvent.click(await screen.findByRole("button", { name: "Excluir" }));
    await waitFor(() =>
      expect(screen.queryByRole("list")).not.toBeInTheDocument()
    );

    fireEvent.click(await screen.findByRole("button", { name: "Desfazer" }));
    expect(await screen.findByText("Arroz")).toBeInTheDocument();
  });

  it("keeps unit and total price in step when using the quantity buttons", async () => {
    const { repo } = await setup("t-stepper", { Arroz: 21.5 });
    renderWith(repo, <TripDetailPage />);

    fireEvent.click(await screen.findByText("Arroz"));
    fireEvent.click(await screen.findByRole("button", { name: "Mais um" }));
    expect(screen.getByLabelText("Quantidade")).toHaveValue("2");
    expect(screen.getByLabelText(/Preço total/)).toHaveValue("43,00");
  });

  it("returns to the same total after one more and one less", async () => {
    const { repo, household, trip } = await setup("t-stepper-cents", {});
    await repo.addItem(household.id, trip.id, {
      name: "Sabonete",
      quantity: 3,
      unit: "un",
      unitPrice: 3.33,
      totalPrice: 10,
      inputMethod: "manual",
      createdBy: "local-user",
    });
    renderWith(repo, <TripDetailPage />);

    fireEvent.click(await screen.findByText("Sabonete"));
    fireEvent.click(await screen.findByRole("button", { name: "Mais um" }));
    expect(screen.getByLabelText(/Preço total/)).toHaveValue("13,33");
    fireEvent.click(screen.getByRole("button", { name: "Menos um" }));
    expect(screen.getByLabelText(/Preço total/)).toHaveValue("10,00");
  });

  it("returns focus to the row that opened the editor", async () => {
    const { repo } = await setup("t-focus", { Arroz: 21 });
    renderWith(repo, <TripDetailPage />);

    const row = (await screen.findByText("Arroz")).closest<HTMLElement>(
      '[role="button"]'
    )!;
    row.focus();
    fireEvent.click(row);
    await screen.findByRole("dialog");
    expect(row).not.toHaveFocus();
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(row).toHaveFocus());
  });

  it("deletes an active trip from Home without swiping", async () => {
    const { repo, household, trip } = await setup("t-home-delete", {});
    const deleteTrip = vi.spyOn(repo, "deleteTrip");
    renderWith(repo, <HomePage />);

    fireEvent.click(await screen.findByRole("button", { name: "Apagar Assaí" }));
    fireEvent.click(
      await screen.findByRole("button", { name: "Excluir compra" })
    );
    await waitFor(() =>
      expect(deleteTrip).toHaveBeenCalledWith(household.id, trip.id)
    );
  });

  it("does not claim the invite code was copied when copying fails", async () => {
    const { repo } = await setup("t-copy", {});
    vi.stubGlobal("navigator", { ...window.navigator, clipboard: undefined });
    renderWith(repo, <HouseholdPanel />);

    fireEvent.click(await screen.findByRole("button", { name: "Copiar código" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/Não deu/);
    expect(screen.queryByText("Copiado")).not.toBeInTheDocument();
  });
});
