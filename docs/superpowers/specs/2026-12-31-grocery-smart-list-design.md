# Design Document: Grocery Smart List (PWA)

**Date:** 2026-12-31  
**Project:** `FlavioHeartnet/grocery-smart-list`  
**Status:** Ready for User Approval

---

## 1. Intent & Why

Mobile spreadsheets help people track supermarket spending, but they are manual, slow to type while walking through aisles, and fragile—if the app closes or crashes without saving, work is lost.

**Grocery Smart List** is a mobile-first **Progressive Web App (PWA)** designed to replace manual spreadsheets during grocery shopping. Its core purpose is to let shoppers speak items and prices naturally in real time while shopping, immediately persisting every entry (even offline) into a clean, live-updating table with a running total.

Beyond the active shopping trip, the app builds a shared household purchase history and provides an **analytics dashboard** showing spending by shopping day, the most expensive and most relevant/frequently purchased items, and **price evolution over time** for the same product (for example, tracking how the price of *leite condensado* changes from month to month).

As a lower-priority **Phase 2** capability, shoppers will be able to photograph the supermarket receipt (*nota fiscal*) at the end of a trip so OCR extracts the receipt's items and total and reconciles them against the shopping list.

---

## 2. Goals, Non-Goals, and Anti-Goals

### Goals
1. **Mobile-first installable PWA** usable on both Android (Chrome) and iOS (Safari) with thumb-friendly controls.
2. **Zero data loss & offline-first persistence:** every item added is saved locally immediately and synced to the cloud when online, surviving app closures, phone locks, and weak supermarket signal.
3. **Voice-first direct item entry + manual option:** creating a shopping list opens the active list screen where the user can add items manually or enable voice input to speak items naturally in Portuguese (PT-BR) and have them parsed and added **directly** into the table with real-time total calculation.
4. **Shared household from Day 1:** multiple people (e.g., couple/family) can share active shopping lists, edit items in real time, and view the same historical dashboard.
5. **Historical Analytics Dashboard:**
   - Total spending per shopping day/trip (and optional supermarket).
   - Most expensive items purchased.
   - Most relevant / most frequently bought items (by frequency and cumulative spend).
   - Price evolution chart per product across months/trips.
6. **Phase 2 (Lower Priority) — Receipt OCR Reconciliation:** capture a photo of the *nota fiscal* at the end of a trip, extract items and total via OCR/Vision, and highlight matches/discrepancies against the list.

### Non-Goals (v1)
- Native iOS/Android app store builds (PWA web app only).
- Barcode scanning or direct SEFAZ NFC-e QR-code scraping (Phase 2 uses receipt photo OCR).
- External/crowdsourced supermarket price comparison (price history is derived solely from the household's own purchases).
- Meal planning, pantry inventory management, or payment/checkout integrations.

### Anti-Goals (Failure Modes to Avoid)
- **Data loss in the aisle:** losing items if the browser tab reloads, the app is backgrounded, or mobile signal drops.
- **High-friction voice flow:** forcing confirmation dialogs on every spoken item (slows down shopping; instead, add directly with one-tap Undo and tap-to-edit).
- **iOS breakage:** relying solely on browser `SpeechRecognition` APIs that fail or behave poorly on iOS Safari PWAs.
- **Broken price-evolution charts:** failing to normalize slightly different spoken names for the same product (e.g., *"leite condensado"* vs *"leite condensado Moça"*).

---

## 3. Constraints

- **Locale & Language:** Brazilian Portuguese (`pt-BR`), currency BRL (`R$`). Natural speech includes colloquial patterns such as *"dois leites condensados Moça seis e cinquenta cada"*, *"arroz 5 quilos 28 reais"*, *"meio quilo de queijo mussarela 22 reais"*.
- **Environment:** Noisy supermarket aisles, one-handed mobile use, intermittent cellular signal.
- **Cross-platform:** Must work reliably on Android Chrome and iOS Safari (both in-browser and installed to Home Screen).
- **Security & Privacy:** Household data must be strictly isolated to household members via Firestore Security Rules. AI API keys (`GEMINI_API_KEY`) must remain server-side only.

---

## 4. Approaches Considered

### Approach 1 (Selected): Next.js (PWA) + Firebase (Auth + Firestore) + Gemini
- **Summary:** Next.js App Router PWA hosted on Vercel or Firebase App Hosting; Firebase Auth for accounts; Cloud Firestore with native browser offline persistence (`persistentLocalCache`) and real-time listeners (`onSnapshot`) for shared households; Gemini multimodal API (via server-side Next.js API routes) for PT-BR audio transcription + structured item parsing, product normalization, and Phase 2 receipt photo OCR. Includes a lightweight local offline fallback parser + manual entry when completely offline.
- **Trade-offs:** Firestore is NoSQL, requiring denormalized summaries/product-history documents for fast dashboard queries; AI voice parsing and OCR require internet and an API key (low personal/family cost, mitigated offline by local fallback/manual input).
- **Why selected:** Solves the two hardest technical requirements—offline-first supermarket reliability and real-time multi-user sync—natively with Firestore, works across Android and iOS for voice via audio recording + Gemini, and unifies voice parsing and Phase 2 receipt OCR under a single AI stack.

### Approach 2 (Rejected): Next.js (PWA) + Supabase (Postgres + Auth + Realtime) + Custom Offline Queue + Gemini
- **Summary:** PostgreSQL for rich SQL analytics on the dashboard, Supabase Realtime for shared lists, custom IndexedDB/Dexie offline sync queue, and Gemini for voice/OCR.
- **Trade-offs:** Cleaner ad-hoc SQL queries for analytics, but Supabase lacks native client-side offline-first persistence/sync, requiring custom queue and conflict-resolution engineering that increases complexity and risk in weak-signal supermarkets.

### Approach 3 (Rejected): React + Vite (PWA) + Firebase + Browser Web Speech API Only (No AI in v1)
- **Summary:** Same Firebase offline/realtime foundation, but relies solely on browser `SpeechRecognition` + local regex parsing for voice.
- **Trade-offs:** Zero AI API cost in v1, but poor reliability on iOS Safari PWAs and natural PT-BR speech with brands/units, and Phase 2 receipt OCR would still require adding an AI backend later.

---

## 5. Product & Architecture Design

### 5.1 What the User Decided
- **Platform:** Mobile-first web PWA.
- **Persistence & Accounts:** Cloud-synced accounts with offline-first local persistence.
- **Core Shopping Flow:**
  1. User taps **"Criar lista / Nova compra"** -> enters the active item-addition screen.
  2. Items can be added **manually** or via a **voice button** that enables speech capture and adds items **directly** into the live list.
  3. Live table updates in real time with each item, price, and running total, auto-saving every change.
- **Sharing:** Multi-user shared household from Day 1 (shared active lists and shared historical dashboard).
- **Dashboard:**
  - Spending by shopping day/date.
  - Most expensive items bought.
  - Most relevant / frequently bought items.
  - Price evolution over time for the same product across months.
- **Phase 2 (Lower Priority):** Photograph the supermarket receipt (*nota fiscal*) at the end of a trip; OCR extracts items and total to reconcile against the shopping list.
- **Tech Stack:** Approach 1 (Next.js PWA + Firebase Auth/Firestore + Gemini).

### 5.2 Proposed Calls (Agent Decisions — Subject to User Verification)
The following design calls fill in details not explicitly specified by the user:

1. **Authentication:** Firebase Auth with Google Sign-In and Email/Password for fast mobile onboarding.
2. **Household Sharing Model:**
   - First-time sign-in automatically creates a default household for the user.
   - Any member can generate/share a short invite code or invite link so family members join the same household and immediately share all active lists and historical analytics.
3. **Optional Supermarket Name:** When creating a new shopping list, the user may optionally enter or pick a recent supermarket name (e.g., *Atacadão*, *Carrefour*). This enriches the dashboard and price-evolution history without blocking quick start (defaults to optional / editable anytime).
4. **Voice Capture & Direct-Add UX:**
   - The active list screen has a prominent bottom bar with **[+ Manual]** and **[🎙️ Falar]** (voice toggle/button).
   - When voice is activated, the app records spoken phrases (push-to-talk or tap-to-start/stop utterance) via `MediaRecorder` and sends the short audio clip to `POST /api/voice/parse`.
   - Gemini transcribes PT-BR audio and extracts structured item data:
     - `name` (display name, e.g., *"Leite condensado Moça 395g"*)
     - `canonicalKey` & `canonicalName` (normalized product identifier, e.g., `leite-condensado` / *"Leite condensado"*, matched against the household's existing product names when possible; for distinct package sizes like 1kg vs. 5kg rice, either include package size in `canonicalKey` or normalize to base unit so price charts stay apples-to-apples)
     - `brand` (optional)
     - `quantity` (numeric, default `1`)
     - `unit` (`un`, `kg`, `g`, `l`, `ml`, `pct`)
     - `unitPrice`, `totalPrice`, and `normalizedUnitPrice` (`R$/kg` for `kg`/`g`, `R$/L` for `l`/`ml`, or `R$/un` for countable items — e.g., *"meio quilo de queijo mussarela 22 reais"* stores `quantity: 0.5, unit: "kg", totalPrice: 22.00, normalizedUnitPrice: 44.00`)
   - The parsed item is written **immediately** to Firestore (local cache + cloud sync) and appears in the live table.
   - A transient snackbar/toast appears with the added item and a one-tap **Desfazer (Undo)** action; tapping any row in the table opens an inline/sheet editor to fix name (with autocomplete from existing household products to prevent duplicate keys), quantity, price, or delete. No separate bulk product-merge admin screen in v1.
   - **Offline voice fallback:** If `navigator.onLine` is false or the API request fails, the app falls back to browser Web Speech API (when available) + a lightweight local PT-BR regex parser, or prompts quick manual entry—never blocking the user.
5. **Firestore Data Model & Analytics Lifecycle (Multi-tenant by Household):**
   - `users/{uid}`: `{ displayName, email, photoURL, activeHouseholdId, householdIds[] }`
   - `households/{householdId}`: `{ name, memberIds[], inviteCode, createdAt, updatedAt }`
   - `households/{householdId}/trips/{tripId}`:
     - `{ supermarketName?, status: "active" | "completed", startedAt, completedAt?, totalAmount, itemCount, createdBy, updatedAt, receiptReconciliation? }`
   - `households/{householdId}/trips/{tripId}/items/{itemId}`:
     - `{ name, canonicalKey, canonicalName, brand?, quantity, unit, unitPrice, normalizedUnitPrice, normalizedUnit, totalPrice, inputMethod: "voice" | "manual", rawTranscript?, createdBy, createdAt, updatedAt }`
   - `households/{householdId}/products/{canonicalKey}`:
     - `{ canonicalName, normalizedUnit, lastUnitPrice, minUnitPrice, maxUnitPrice, totalQuantityBought, totalSpent, purchaseCount, lastPurchasedAt, lastSupermarket? }`
   - `households/{householdId}/products/{canonicalKey}/priceHistory/{entryId}`:
     - `{ tripId, date, supermarketName?, brand?, unitPrice, normalizedUnitPrice, normalizedUnit, quantity, totalPrice, itemName }`
   - **Aggregation lifecycle:** `products` and `priceHistory` (which power the Analytics Dashboard) are updated **when a trip is marked `completed`** (and recomputed for affected products if a completed trip is later edited or reconciled). This prevents offline race conditions and undo churn during active shopping without requiring backend Cloud Functions. If an active trip remains open from a previous day, the home screen shows a quick prompt to resume or finalize it.
   - **Brand granularity:** Storing `brand?` on `priceHistory` allows the Price Evolution chart to default to a unified product trend line while showing the brand in tooltips and supporting optional brand filtering.
6. **Phased Delivery & Implementation Scope:**
   - **Phase 1 (Core MVP — Covered by the first implementation plan):**
     - Auth + Household creation & invite join.
     - PWA installability, offline caching (Firestore `persistentLocalCache` + service worker for app shell).
     - Active Shopping List: create list, live table + running total, voice direct-add (`/api/voice/parse` + offline fallback), manual add/edit/delete, undo, real-time sync between household members, finish trip.
     - Analytics Dashboard: spending by shopping day/date, top most expensive items, top most frequent/relevant items, product price evolution chart over time (using `normalizedUnitPrice` with brand details in tooltips).
     - Schema hook `receiptReconciliation?` reserved on `trips` so Phase 2 integrates without migrations.
   - **Phase 2 (Receipt OCR Reconciliation — Separate follow-up plan after Phase 1):**
     - On a completed (or finishing) trip, option to take/upload a photo of the *nota fiscal*.
     - `POST /api/receipt/ocr` uses Gemini Vision to extract supermarket name, date, line items (name, qty, unit price, total), and receipt total. **Receipt photos are processed ephemerally and discarded** (only the structured reconciliation result is saved in Firestore, avoiding Firebase Storage setup/costs unless receipt archiving is requested later).
     - Reconciliation screen compares extracted receipt items & total against the trip's list items & total, highlighting matched items, price/quantity differences, missing/extra items, and total delta, with the option to apply corrections to the trip and its price history.

---

## 6. What's Left to the Builder

- Visual design system, Tailwind CSS styling, icons, PWA manifest icons, and responsive layout polish.
- Charting library choice for the dashboard (e.g., Recharts or Chart.js).
- Exact `MediaRecorder` MIME-type negotiation across iOS Safari (`audio/mp4`) and Android Chrome (`audio/webm`).
- Gemini model selection (e.g., `gemini-2.5-flash` for low-latency audio/vision), structured output schema validation (Zod), and prompt tuning for PT-BR grocery speech and Brazilian *notas fiscais*.
- Local offline PT-BR regex parser heuristics.
- Firestore Security Rules authoring (must follow strict household membership checks) and composite indexes.
- Unit/integration test suite and deployment setup (Vercel or Firebase App Hosting).
