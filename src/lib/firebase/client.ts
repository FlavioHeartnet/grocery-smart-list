import { getApps, initializeApp, type FirebaseApp } from "firebase/app";
import { getAuth, type Auth } from "firebase/auth";
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from "firebase/firestore";

import {
  getFirebaseConfigFromEnv,
  type FirebaseClientConfig,
} from "./config";

let runtimeConfig: FirebaseClientConfig | null = null;
let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;
let cachedDb: Firestore | null = null;

/**
 * Injects Firebase Web SDK configuration resolved on the server (from prefix-free
 * `FIREBASE_*` env vars) into the browser runtime.
 */
export function configureFirebaseClient(
  config: FirebaseClientConfig | null
): void {
  runtimeConfig = config;
}

function resolveFirebaseConfig(): FirebaseClientConfig | null {
  return runtimeConfig ?? getFirebaseConfigFromEnv();
}

/**
 * Returns true when the minimum required Firebase config values are available.
 */
export function isFirebaseConfigured(): boolean {
  return Boolean(resolveFirebaseConfig());
}

/**
 * Lazily initializes and returns the singleton FirebaseApp, or null if not configured.
 */
export function getFirebaseApp(): FirebaseApp | null {
  const config = resolveFirebaseConfig();
  if (!config) {
    return null;
  }

  if (cachedApp) {
    return cachedApp;
  }

  const existingApps = getApps();
  if (existingApps.length > 0) {
    cachedApp = existingApps[0];
    return cachedApp;
  }

  cachedApp = initializeApp(config);

  return cachedApp;
}

/**
 * Returns the singleton Firebase Auth instance, or null if Firebase is not configured.
 */
export function getFirebaseAuth(): Auth | null {
  const app = getFirebaseApp();
  if (!app) {
    return null;
  }

  if (!cachedAuth) {
    cachedAuth = getAuth(app);
  }

  return cachedAuth;
}

/**
 * Returns the singleton Firestore instance configured with offline-first
 * multi-tab IndexedDB persistence in browser environments, falling back safely
 * to memory cache / getFirestore during SSR, tests, or if already initialized.
 */
export function getFirebaseDb(): Firestore | null {
  const app = getFirebaseApp();
  if (!app) {
    return null;
  }

  if (cachedDb) {
    return cachedDb;
  }

  if (typeof window !== "undefined") {
    try {
      cachedDb = initializeFirestore(app, {
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
      });
      return cachedDb;
    } catch {
      // Fallback if Firestore was already initialized (e.g. HMR) or IndexedDB is unavailable
      cachedDb = getFirestore(app);
      return cachedDb;
    }
  }

  cachedDb = getFirestore(app);
  return cachedDb;
}
