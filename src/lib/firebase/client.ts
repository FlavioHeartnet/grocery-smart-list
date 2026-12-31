import { getApps, initializeApp, type FirebaseApp } from "firebase/app";
import { getAuth, type Auth } from "firebase/auth";
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from "firebase/firestore";

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;
let cachedDb: Firestore | null = null;

function readEnv(value: string | undefined): string {
  return value?.trim() ?? "";
}

/**
 * Returns true when the minimum required public Firebase config env vars are set.
 */
export function isFirebaseConfigured(): boolean {
  const apiKey = readEnv(process.env.NEXT_PUBLIC_FIREBASE_API_KEY);
  const projectId = readEnv(process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID);
  return Boolean(apiKey && projectId);
}

/**
 * Lazily initializes and returns the singleton FirebaseApp, or null if not configured.
 */
export function getFirebaseApp(): FirebaseApp | null {
  if (!isFirebaseConfigured()) {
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

  cachedApp = initializeApp({
    apiKey: readEnv(process.env.NEXT_PUBLIC_FIREBASE_API_KEY),
    authDomain: readEnv(process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN) || undefined,
    projectId: readEnv(process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID),
    storageBucket: readEnv(process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET) || undefined,
    messagingSenderId:
      readEnv(process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID) || undefined,
    appId: readEnv(process.env.NEXT_PUBLIC_FIREBASE_APP_ID) || undefined,
  });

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
