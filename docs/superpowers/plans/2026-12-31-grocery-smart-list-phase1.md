# Grocery Smart List (Phase 1 MVP) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a mobile-first, offline-first shared PWA ("Lista Inteligente de Compras") where household members add supermarket items in real time by natural Brazilian Portuguese voice or manually, see a live auto-saved table and running total, and analyze spending and product price evolution in a dashboard.

**Architecture:** Next.js App Router (TypeScript + Tailwind CSS) PWA backed by Firebase Auth and Cloud Firestore (`persistentLocalCache` + `onSnapshot`) for offline-first multi-user sync, plus a `localStorage` fallback repository when Firebase env vars are not yet configured. Server-side `POST /api/voice/parse` uses Gemini (`gemini-2.5-flash`) with Zod validation for natural PT-BR audio transcription and product normalization, with a deterministic local PT-BR parser fallback for offline use. Analytics aggregates (`products` and `priceHistory`) are updated when trips are finalized or edited post-completion.

**Tech Stack:** Next.js 15+ (App Router), React 19, TypeScript, Tailwind CSS, Firebase Web SDK v11 (Auth + Firestore), `@google/genai`, Zod, Recharts, Lucide React, Vitest + React Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-31-grocery-smart-list-design.md`

## Global Constraints

- Locale & currency: Brazilian Portuguese (`pt-BR`), currency BRL (`R$`), decimal formatting `R$ 1.234,56`.
- Mobile-first thumb-reachable UX: usable one-handed on Android Chrome and iOS Safari (both browser and installed PWA).
- Zero data loss: every added/edited item persists locally immediately and syncs when online; no blocking confirmation modal on voice-added items (direct add + transient Undo + tap-to-edit).
- Multi-tenant household isolation from Day 1 via `households/{householdId}` and strict Firestore Security Rules.
- Server-side secrets only: `GEMINI_API_KEY` must never be exposed to the client.
- Phase 1 reserves `receiptReconciliation?` on `ShoppingTrip` without building Phase 2 OCR yet.

## Review Focus

1. **Colloquial PT-BR spoken prices & weights without "cada" or with fractions:** e.g., *"meio quilo de queijo mussarela 22 reais"* must compute `quantity: 0.5, unit: "kg", totalPrice: 22, normalizedUnitPrice: 44` (`R$/kg`), and *"3 pacotes de macarrão 4 e 50 cada"* must compute `quantity: 3, unitPrice: 4.5, totalPrice: 13.5` (pinned in Task 1 & Task 2 tests).
2. **Spoken item with missing or zero price:** e.g., *"detergente Ypê"* without a spoken price must still add the item directly with `unitPrice: 0, totalPrice: 0` and a clear visual indicator to fill price later rather than failing or dropping the item (pinned in Task 2 & Task 5 tests).
3. **Offline / unconfigured AI fallback:** When `navigator.onLine` is false or `GEMINI_API_KEY` is absent, voice/transcript entry must fall back to `localParser` and write directly to local cache without throwing unhandled errors (pinned in Task 2 & Task 5 tests).
4. **Post-completion trip edits & min/max price recomputation:** Editing or deleting an item on an already-completed trip must accurately recompute `minUnitPrice`, `maxUnitPrice`, `lastUnitPrice`, `totalSpent`, and `purchaseCount` from remaining `priceHistory` entries instead of leaving stale extremes (pinned in Task 3 tests).
5. **Cross-month price evolution with different package sizes or brands:** Two purchases of the same canonical product with different brands (e.g., *Moça* vs *Piracanjuba*) or weights (`500g` vs `1kg`) must plot comparable `normalizedUnitPrice` points with brand metadata intact for tooltips and filtering (pinned in Task 1 & Task 6 tests).

---

## File Structure

- `package.json`, `next.config.ts`, `vitest.config.ts`, `vitest.setup.ts`, `.env.example`, `public/manifest.webmanifest`, `public/sw.js`, `public/icons/icon.svg`
- `src/types/grocery.ts` — Core domain types (`Household`, `ShoppingTrip`, `ShoppingItem`, `ProductSummary`, `PriceHistoryEntry`, `ParsedVoiceItem`, `UnitType`, `NormalizedUnit`).
- `src/lib/normalization.ts` — `slugifyCanonicalKey`, `computeNormalizedUnitPrice`, `formatBRL`, `formatDateBR`.
- `src/lib/voice/schema.ts` — Zod schemas for voice parsing requests and responses.
- `src/lib/voice/localParser.ts` — Deterministic PT-BR natural-speech parser for offline/fallback usage.
- `src/app/api/voice/parse/route.ts` — Server route handling Gemini audio/text parsing + Zod validation + local fallback.
- `src/lib/firebase/client.ts` — Firebase Auth & Firestore offline-first (`persistentLocalCache`) initialization.
- `src/lib/repository/types.ts` — `GroceryRepository` interface.
- `src/lib/repository/analyticsAggregator.ts` — Pure trip-completion & post-completion product/priceHistory recomputation.
- `src/lib/repository/firestoreRepository.ts` — Real-time Firestore implementation.
- `src/lib/repository/localRepository.ts` — Offline/localStorage implementation for local dev/demo without Firebase credentials.
- `firestore.rules`, `firestore.indexes.json` — Security rules (authored via `firestore-rules-author`) and composite indexes.
- `src/context/AppContext.tsx` — Auth, household sharing, trips, and network status state provider.
- `src/hooks/useVoiceCapture.ts` — Cross-platform `MediaRecorder` + Web Speech API offline fallback hook.
- `src/components/pwa/ServiceWorkerRegister.tsx` — Registers `/sw.js`.
- `src/components/layout/AppShell.tsx` — Mobile-first layout, header, bottom navigation, stale-trip banner.
- `src/components/auth/AuthScreen.tsx` — Google & Email/Password login + instant local mode option.
- `src/components/household/HouseholdPanel.tsx` — Shared household members, invite code sharing, join household by code.
- `src/app/page.tsx` — Home screen: "Nova Compra" creator (optional supermarket name + recent chips), active trips, recent completed trips.
- `src/app/trips/[tripId]/page.tsx` — Active & completed shopping list screen: live table, running total, voice direct-add, undo toast, manual add/edit, finalize trip.
- `src/components/trip/ItemEditorSheet.tsx` — Tap-to-edit bottom sheet with household product autocomplete & delete.
- `src/components/trip/ManualAddSheet.tsx` — Quick manual item entry bottom sheet.
- `src/lib/analytics/dashboardMetrics.ts` — Pure dashboard computations (spend by day, top expensive, top frequent/relevant, price evolution series).
- `src/app/dashboard/page.tsx` — Analytics Dashboard page with Recharts visualizations and interactive product price evolution.
- `src/app/household/page.tsx` — Dedicated household sharing & settings route.

---

### Task 1: Project Scaffolding, PWA Shell, Domain Types & Normalization Math

**Files:**
- Create: `package.json`, `tsconfig.json`, `next.config.ts`, `postcss.config.mjs`, `vitest.config.ts`, `vitest.setup.ts`, `.env.example`
- Create: `public/manifest.webmanifest`, `public/sw.js`, `public/icons/icon.svg`
- Create: `src/app/layout.tsx`, `src/app/globals.css`, `src/components/pwa/ServiceWorkerRegister.tsx`
- Create: `src/types/grocery.ts`
- Create: `src/lib/normalization.ts`
- Test: `src/lib/__tests__/normalization.test.ts`

**Interfaces:**
- Produces:
  - `src/types/grocery.ts`: `UnitType = "un" | "kg" | "g" | "l" | "ml" | "pct"`, `NormalizedUnit = "un" | "kg" | "l"`, `Household`, `ShoppingTrip`, `ShoppingItem`, `ProductSummary`, `PriceHistoryEntry`, `ParsedVoiceItem`, `ReceiptReconciliation` (Phase 2 hook).
  - `src/lib/normalization.ts`:
    - `slugifyCanonicalKey(name: string): string`
    - `computeNormalizedUnitPrice(quantity: number, unit: UnitType, totalPrice: number): { normalizedUnitPrice: number; normalizedUnit: NormalizedUnit }`
    - `formatBRL(value: number): string`
    - `formatDateBR(isoDate: string): string`

- [ ] **Step 1: Scaffold Next.js App Router project with Tailwind CSS, TypeScript, Vitest, and core dependencies**

Install `next`, `react`, `react-dom`, `firebase`, `@google/genai`, `zod`, `recharts`, `lucide-react`, and devDependencies `typescript`, `@types/node`, `@types/react`, `@types/react-dom`, `tailwindcss`, `@tailwindcss/postcss`, `vitest`, `@vitejs/plugin-react`, `jsdom`, `@testing-library/react`, `@testing-library/jest-dom`. Add PWA manifest (`public/manifest.webmanifest`), icon (`public/icons/icon.svg`), offline app-shell service worker (`public/sw.js`), `.env.example`, and `vitest.config.ts`.

- [ ] **Step 2: Write failing tests for normalization math & formatting**

Create `src/lib/__tests__/normalization.test.ts` testing:
- `slugifyCanonicalKey("Leite Condensado Moça")` -> `"leite-condensado-moca"` (strips accents, trims, collapses whitespace/punctuation).
- `computeNormalizedUnitPrice(0.5, "kg", 22)` -> `{ normalizedUnitPrice: 44, normalizedUnit: "kg" }`.
- `computeNormalizedUnitPrice(500, "g", 22)` -> `{ normalizedUnitPrice: 44, normalizedUnit: "kg" }`.
- `computeNormalizedUnitPrice(500, "ml", 4.5)` -> `{ normalizedUnitPrice: 9, normalizedUnit: "l" }`.
- `computeNormalizedUnitPrice(2, "un", 13)` -> `{ normalizedUnitPrice: 6.5, normalizedUnit: "un" }`.
- `computeNormalizedUnitPrice(0, "un", 10)` -> `{ normalizedUnitPrice: 0, normalizedUnit: "un" }` (safe zero guard).
- `formatBRL(1234.5)` contains `1.234,56` and `R$`.

- [ ] **Step 3: Run test to verify it fails**

Run: `npx vitest run src/lib/__tests__/normalization.test.ts`
Expected: FAIL (module not found).

- [ ] **Step 4: Implement `src/types/grocery.ts` and `src/lib/normalization.ts`**

Define all shared TypeScript interfaces matching the spec's Firestore schema and implement the normalization/formatting helpers.

- [ ] **Step 5: Run tests to verify they pass**

Run: `npx vitest run src/lib/__tests__/normalization.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "feat: scaffold Next.js PWA, domain types, and normalization utilities"
```

---

### Task 2: PT-BR Local Voice Parser & Gemini `/api/voice/parse` Route

**Files:**
- Create: `src/lib/voice/schema.ts`
- Create: `src/lib/voice/localParser.ts`
- Create: `src/app/api/voice/parse/route.ts`
- Test: `src/lib/voice/__tests__/localParser.test.ts`
- Test: `src/app/api/voice/parse/__tests__/route.test.ts`

**Interfaces:**
- Consumes: `ParsedVoiceItem`, `UnitType` from `src/types/grocery.ts`; `slugifyCanonicalKey`, `computeNormalizedUnitPrice` from `src/lib/normalization.ts`.
- Produces:
  - `src/lib/voice/schema.ts`: `parsedVoiceItemSchema`, `voiceParseResponseSchema`.
  - `src/lib/voice/localParser.ts`: `parsePortugueseUtterance(transcript: string, existingProducts?: Array<{ canonicalKey: string; canonicalName: string }>): ParsedVoiceItem`.
  - `src/app/api/voice/parse/route.ts`: `POST(req: Request): Promise<Response>` returning `{ item: ParsedVoiceItem, source: "gemini" | "local" }`.

- [ ] **Step 1: Write failing tests for PT-BR local parser**

Create `src/lib/voice/__tests__/localParser.test.ts` asserting:
- `"dois leites condensados Moça 6 e 50 cada"` -> `quantity: 2, unitPrice: 6.5, totalPrice: 13`, `canonicalKey` matches `"leite-condensado"` when provided in `existingProducts`.
- `"arroz 5 quilos 28 reais"` -> `quantity: 5, unit: "kg", totalPrice: 28, normalizedUnitPrice: 5.6`.
- `"meio quilo de queijo mussarela 22 reais"` -> `quantity: 0.5, unit: "kg", totalPrice: 22, normalizedUnitPrice: 44`.
- `"3 pacotes de macarrão por 18 reais"` -> `quantity: 3, unit: "pct", unitPrice: 6, totalPrice: 18`.
- `"café 15,90"` -> `quantity: 1, unitPrice: 15.9, totalPrice: 15.9`.
- `"detergente Ypê"` (no price spoken) -> `quantity: 1, unitPrice: 0, totalPrice: 0, name` includes `"Detergente Ypê"`.

- [ ] **Step 2: Write failing tests for `/api/voice/parse` route**

Create `src/app/api/voice/parse/__tests__/route.test.ts` asserting:
- JSON `{ transcript: "café 15,90" }` without `GEMINI_API_KEY` falls back cleanly to `localParser` with HTTP 200 and `source: "local"`.
- Empty request returns HTTP 400 with descriptive PT-BR error message.
- When Gemini client is mocked/injected and returns valid JSON, returns HTTP 200 with `source: "gemini"` and computed `normalizedUnitPrice`.

- [ ] **Step 3: Run tests to verify they fail**

Run: `npx vitest run src/lib/voice/__tests__/localParser.test.ts src/app/api/voice/parse/__tests__/route.test.ts`
Expected: FAIL.

- [ ] **Step 4: Implement `schema.ts`, `localParser.ts`, and `route.ts`**

Implement spoken PT-BR number words (`um/uma`, `dois/duas`, `três`, `meio/meia`, etc.), currency expressions (`"6 e 50"`, `"6,50"`, `"28 reais"`), `"cada"` vs `"por"` total/unit disambiguation, existing-product canonical matching, and Gemini `gemini-2.5-flash` structured JSON extraction for both audio blobs and text transcripts.

- [ ] **Step 5: Run tests to verify they pass**

Run: `npx vitest run src/lib/voice/__tests__/localParser.test.ts src/app/api/voice/parse/__tests__/route.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/lib/voice src/app/api/voice
git commit -m "feat: add PT-BR voice parser and Gemini /api/voice/parse endpoint"
```

---

### Task 3: Data Layer (Firestore Offline-First + Local Demo Fallback) & Security Rules

**Files:**
- Create: `src/lib/firebase/client.ts`
- Create: `src/lib/repository/types.ts`
- Create: `src/lib/repository/analyticsAggregator.ts`
- Create: `src/lib/repository/firestoreRepository.ts`
- Create: `src/lib/repository/localRepository.ts`
- Create: `firestore.rules` (authored via `firestore-rules-author` subagent)
- Create: `firestore.indexes.json`
- Test: `src/lib/repository/__tests__/analyticsAggregator.test.ts`
- Test: `src/lib/repository/__tests__/localRepository.test.ts`

**Interfaces:**
- Consumes: `src/types/grocery.ts`, `src/lib/normalization.ts`.
- Produces:
  - `src/lib/firebase/client.ts`: `isFirebaseConfigured()`, `getFirebaseAuth()`, `getFirebaseDb()`.
  - `src/lib/repository/types.ts`: `GroceryRepository` with methods: `ensureUserHousehold`, `joinHouseholdByCode`, `subscribeHousehold`, `subscribeTrips`, `createTrip`, `updateTrip`, `subscribeTripItems`, `addItem`, `updateItem`, `deleteItem`, `completeTrip`, `subscribeProducts`, `getProductPriceHistory`.
  - `src/lib/repository/analyticsAggregator.ts`: `recomputeProductSummary(canonicalKey: string, canonicalName: string, normalizedUnit: NormalizedUnit, entries: PriceHistoryEntry[]): ProductSummary | null`.

- [ ] **Step 1: Write failing tests for analytics aggregator & local repository**

Create `src/lib/repository/__tests__/analyticsAggregator.test.ts` testing:
- Recomputing `ProductSummary` from multiple `PriceHistoryEntry` items accurately computes `minUnitPrice`, `maxUnitPrice`, `lastUnitPrice`, `totalSpent`, `totalQuantityBought`, `purchaseCount`, and `lastSupermarket`.
- Deleting the previously most-expensive entry and recomputing lowers `maxUnitPrice` accurately (no stale extremes).

Create `src/lib/repository/__tests__/localRepository.test.ts` testing:
- Creating a household, generating an invite code, joining with a second user UID.
- Creating a trip, adding items, verifying `totalAmount` & `itemCount` update immediately.
- Deleting an item and re-adding via undo.
- Completing a trip populates `products` and `priceHistory`; editing a completed trip's item updates `products` and `priceHistory` accurately.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/lib/repository/__tests__`
Expected: FAIL.

- [ ] **Step 3: Implement Firebase client, analytics aggregator, Firestore repository, and Local repository**

Ensure Firestore uses `initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) })` with safe fallback to memory cache in SSR/tests.

- [ ] **Step 4: Author `firestore.rules` (via `firestore-rules-author` subagent) and `firestore.indexes.json`**

Delegate `firestore.rules` authoring to `firestore-rules-author` enforcing strict `request.auth.uid in household.memberIds` isolation, controlled invite-code joining, field validation, and schema integrity.

- [ ] **Step 5: Run tests to verify they pass**

Run: `npx vitest run src/lib/repository/__tests__`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/lib/firebase src/lib/repository firestore.rules firestore.indexes.json
git commit -m "feat: add offline-first Firestore/local repository, analytics aggregator, and security rules"
```

---

### Task 4: Auth, Shared Household Context & Mobile App Shell

**Files:**
- Create: `src/context/AppContext.tsx`
- Create: `src/components/layout/AppShell.tsx`
- Create: `src/components/auth/AuthScreen.tsx`
- Create: `src/components/household/HouseholdPanel.tsx`
- Create: `src/app/page.tsx`
- Create: `src/app/household/page.tsx`
- Modify: `src/app/layout.tsx`
- Test: `src/components/__tests__/HomeAndHousehold.test.tsx`

**Interfaces:**
- Consumes: `GroceryRepository`, `isFirebaseConfigured`, `localRepository`, `firestoreRepository`.
- Produces: `useApp()` hook providing `{ user, household, trips, products, repository, isOnline, isDemoMode, signInWithGoogle, signInWithEmail, signUpWithEmail, signOut, enterDemoMode }`.

- [ ] **Step 1: Write failing component tests for Home & Household flows**

Create `src/components/__tests__/HomeAndHousehold.test.tsx` verifying:
- Home screen renders "Nova Compra" CTA, optional supermarket name input, and recent supermarket quick-chips.
- Clicking "Nova Compra" creates a trip and navigates to `/trips/[tripId]`.
- An open trip from a previous day displays a reminder banner to resume or finalize it.
- Household panel displays the invite code and allows joining another household by code.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/components/__tests__/HomeAndHousehold.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement `AppContext`, `AppShell`, `AuthScreen`, `HouseholdPanel`, `app/page.tsx`, and `app/household/page.tsx`**

Design a crisp, high-contrast mobile-first UI in Brazilian Portuguese (`pt-BR`) with emerald/slate supermarket-friendly palette, clear offline status pill, and thumb-reachable bottom navigation.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/components/__tests__/HomeAndHousehold.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/context src/components/layout src/components/auth src/components/household src/app/page.tsx src/app/household src/app/layout.tsx src/components/__tests__
git commit -m "feat: add Auth, shared household context, mobile app shell, and Home screen"
```

---

### Task 5: Active Shopping List Screen — Live Table, Voice Direct-Add & Manual Entry

**Files:**
- Create: `src/hooks/useVoiceCapture.ts`
- Create: `src/components/trip/ItemEditorSheet.tsx`
- Create: `src/components/trip/ManualAddSheet.tsx`
- Create: `src/app/trips/[tripId]/page.tsx`
- Test: `src/components/trip/__tests__/ShoppingListFlow.test.tsx`

**Interfaces:**
- Consumes: `useApp()`, `/api/voice/parse`, `parsePortugueseUtterance`, `formatBRL`.
- Produces: Complete active & completed shopping list experience with voice direct-add, offline fallback, undo snackbar, manual entry, tap-to-edit with product autocomplete, and trip completion.

- [ ] **Step 1: Write failing tests for active shopping list flow**

Create `src/components/trip/__tests__/ShoppingListFlow.test.tsx` verifying:
- Adding an item manually updates the live table and running total (`R$`) immediately.
- Voice direct-add adds the parsed item directly to the table without a confirmation modal and shows a **Desfazer** button that removes it when clicked.
- Adding a voice item with missing price (`0`) renders a clear badge ("Definir preço") and lets the user tap the row to set the price.
- Tapping **Finalizar compra** marks the trip completed and displays the completed state (including the Phase 2 receipt OCR placeholder card).

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/components/trip/__tests__/ShoppingListFlow.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement `useVoiceCapture.ts`, `ItemEditorSheet.tsx`, `ManualAddSheet.tsx`, and `src/app/trips/[tripId]/page.tsx`**

Support `MediaRecorder` MIME negotiation (`audio/webm;codecs=opus` -> `audio/webm` -> `audio/mp4` -> default) for Android & iOS Safari, plus browser `SpeechRecognition` fallback when offline. Include a toggleable voice mode button ("Falar" / "Ouvindo...") in the bottom thumb dock alongside "+ Manual".

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/components/trip/__tests__/ShoppingListFlow.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/hooks src/components/trip src/app/trips
git commit -m "feat: add active shopping list with voice direct-add, undo, and manual editor"
```

---

### Task 6: Analytics Dashboard & Price Evolution Charts

**Files:**
- Create: `src/lib/analytics/dashboardMetrics.ts`
- Create: `src/components/dashboard/SpendingByDayChart.tsx`
- Create: `src/components/dashboard/PriceEvolutionChart.tsx`
- Create: `src/components/dashboard/TopItemsPanel.tsx`
- Create: `src/app/dashboard/page.tsx`
- Create: `README.md`
- Test: `src/lib/analytics/__tests__/dashboardMetrics.test.ts`
- Test: `src/components/dashboard/__tests__/DashboardView.test.tsx`

**Interfaces:**
- Consumes: `useApp()`, `ShoppingTrip`, `ProductSummary`, `PriceHistoryEntry`, `formatBRL`, `formatDateBR`.
- Produces:
  - `src/lib/analytics/dashboardMetrics.ts`: `computeSpendingByDay`, `computeTopExpensiveProducts`, `computeMostRelevantProducts`, `buildPriceEvolutionSeries`.

- [ ] **Step 1: Write failing tests for dashboard metrics & UI**

Create `src/lib/analytics/__tests__/dashboardMetrics.test.ts` verifying:
- `computeSpendingByDay` aggregates completed trips by date (ignoring active trips).
- `computeTopExpensiveProducts` sorts by highest `maxUnitPrice` / `lastUnitPrice`.
- `computeMostRelevantProducts` ranks by `purchaseCount` and `totalSpent`.
- `buildPriceEvolutionSeries` returns chronologically sorted `normalizedUnitPrice` points with `brand`, `supermarketName`, percentage delta between first and last point, and supports optional `brand` filter.

Create `src/components/dashboard/__tests__/DashboardView.test.tsx` verifying:
- Dashboard renders KPI cards, spending history, top expensive/relevant items, and interactive product selector for price evolution.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/lib/analytics/__tests__/dashboardMetrics.test.ts src/components/dashboard/__tests__/DashboardView.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement `dashboardMetrics.ts`, dashboard chart components, `src/app/dashboard/page.tsx`, and `README.md`**

Include an optional "Carregar dados de exemplo" button in demo mode when the dashboard is empty so a new reviewer can immediately explore multi-month price evolution charts (e.g., *Leite condensado* across 3 months) as well as their own completed trips.

- [ ] **Step 4: Run full test suite and production build**

Run: `npx vitest run && npm run build`
Expected: All tests PASS and Next.js production build succeeds with zero TypeScript/lint errors.

- [ ] **Step 5: Commit**

```bash
git add src/lib/analytics src/components/dashboard src/app/dashboard README.md
git commit -m "feat: add analytics dashboard with spending history, top items, and price evolution"
```
