# Delete Active Trip Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Allow users to delete in-progress (`status === "active"`) shopping trips from the Home screen via swipe-left with a confirmation dialog, removing the trip and all its items.

**Architecture:** Add `deleteTrip(householdId, tripId)` to `GroceryRepository` (`localRepository` and `firestoreRepository`) with an active-only guard and batched subcollection cleanup. Wrap active trip cards in `src/app/page.tsx` with `SwipeableItemRow` and gate deletion behind an accessible confirmation dialog.

**Tech Stack:** Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS, Firebase Firestore, Vitest + React Testing Library.

**Spec:** `docs/superpowers/specs/2027-01-01-delete-active-trip-design.md`

## Global Constraints

- Only `status === "active"` trips can be deleted; `deleteTrip` must throw if the trip is `completed`.
- Completed trips (`status === "completed"`) on Home must remain non-swipeable and untouched.
- Deletion must require explicit user confirmation via dialog (dismissible with Cancelar or Escape).
- Firestore deletion must remove both `items` subcollection documents (chunked ≤ 450 ops per batch) and the `trips/{tripId}` document using `commitOfflineSafe`.
- No changes to `firestore.rules` (delete is already permitted for household members).

## Review Focus

1. Deleting a completed trip via `deleteTrip` directly -> must reject with an error and preserve trip, items, products, and priceHistory.
2. Deleting an active trip with items -> must remove both the trip and its `itemsByTrip[tripId]` entries and notify subscribers.
3. Deleting a non-existent trip -> idempotent no-op (does not crash).
4. Canceling or pressing Escape in the Home confirmation modal -> closes dialog without calling `deleteTrip`.
5. `deleteTrip` error in Home -> keeps user on Home, closes or resets loading state, and renders `role="alert"` error message.

---

### Task 1: Add `deleteTrip` to `GroceryRepository`, `localRepository`, and `firestoreRepository`

**Files:**
- Modify: `src/lib/repository/types.ts:104-106`
- Modify: `src/lib/repository/localRepository.ts:800-852`
- Modify: `src/lib/repository/firestoreRepository.ts:1045-1060`
- Modify: `src/components/__tests__/HomeAndHousehold.test.tsx:70-86`
- Modify: `src/components/dashboard/__tests__/DashboardView.test.tsx:200-210`
- Test: `src/lib/repository/__tests__/localRepository.test.ts`

**Interfaces:**
- Produces: `GroceryRepository.deleteTrip(householdId: string, tripId: string): Promise<void>`

- [ ] **Step 1: Write failing tests in `src/lib/repository/__tests__/localRepository.test.ts`**
  - Test deleting an active trip with items removes the trip, removes its items, and updates `subscribeTrips` / `subscribeTripItems`.
  - Test deleting a completed trip rejects with an error and leaves trip/products intact.
  - Test deleting a non-existent trip resolves cleanly (no-op).
- [ ] **Step 2: Run `npx vitest run src/lib/repository/__tests__/localRepository.test.ts` and verify failure**
- [ ] **Step 3: Implement `deleteTrip` in `types.ts`, `localRepository.ts`, `firestoreRepository.ts`, and add `deleteTrip: vi.fn()` to repository mocks in `HomeAndHousehold.test.tsx` and `DashboardView.test.tsx`**
- [ ] **Step 4: Run `npx vitest run src/lib/repository/__tests__/localRepository.test.ts` and verify PASS**

---

### Task 2: Add swipe-to-delete with confirmation dialog for active trips on Home

**Files:**
- Modify: `src/app/page.tsx`
- Test: `src/components/__tests__/HomeAndHousehold.test.tsx`

**Interfaces:**
- Consumes: `repository.deleteTrip(householdId, tripId)`, `SwipeableItemRow`

- [ ] **Step 1: Write failing tests in `src/components/__tests__/HomeAndHousehold.test.tsx`**
  - Test swiping left on an active trip reveals `Excluir <supermarketName>`, clicking opens confirmation dialog (`role="dialog"`), clicking `Cancelar` or pressing `Escape` dismisses without deleting, and confirming calls `repository.deleteTrip(householdId, tripId)` and removes the trip.
  - Test tapping an active trip card (without swiping) navigates to `/trips/${trip.id}`.
  - Test completed trips do NOT render a swipe-delete button.
  - Test error during `deleteTrip` displays an alert message (`role="alert"`).
- [ ] **Step 2: Run `npx vitest run src/components/__tests__/HomeAndHousehold.test.tsx` and verify failure**
- [ ] **Step 3: Update `src/app/page.tsx`**
  - Wrap each active trip card in `SwipeableItemRow` inside a rounded bordered container (`rounded-2xl overflow-hidden border border-emerald-200 shadow-xs`), with `onTap={() => router.push(\`/trips/${trip.id}\`)}` and `onDelete={() => setPendingDeleteTrip(trip)}`.
  - Add accessible confirmation modal (`role="dialog"`, `aria-modal="true"`, Escape to close) showing trip name and item count, with `Cancelar` and `Excluir compra` buttons and loading state (`deletingTripId`).
- [ ] **Step 4: Run full test suite and typecheck (`npm test && npx tsc --noEmit`) and verify all pass**
