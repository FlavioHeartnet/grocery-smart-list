export interface FirebaseClientConfig {
  apiKey: string;
  authDomain?: string;
  projectId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId?: string;
}

function readEnv(value: string | undefined): string {
  return value?.trim() ?? "";
}

/**
 * Reads Firebase Web SDK configuration from environment variables.
 * Supports prefix-free `FIREBASE_*` vars (read server-side in layout.tsx)
 * and falls back to `NEXT_PUBLIC_FIREBASE_*` if present.
 */
export function getFirebaseConfigFromEnv(): FirebaseClientConfig | null {
  const apiKey =
    readEnv(process.env.FIREBASE_API_KEY) ||
    readEnv(process.env.NEXT_PUBLIC_FIREBASE_API_KEY);
  const projectId =
    readEnv(process.env.FIREBASE_PROJECT_ID) ||
    readEnv(process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID);

  if (!apiKey || !projectId) {
    return null;
  }

  const authDomain =
    readEnv(process.env.FIREBASE_AUTH_DOMAIN) ||
    readEnv(process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN) ||
    undefined;
  const storageBucket =
    readEnv(process.env.FIREBASE_STORAGE_BUCKET) ||
    readEnv(process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET) ||
    undefined;
  const messagingSenderId =
    readEnv(process.env.FIREBASE_MESSAGING_SENDER_ID) ||
    readEnv(process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID) ||
    undefined;
  const appId =
    readEnv(process.env.FIREBASE_APP_ID) ||
    readEnv(process.env.NEXT_PUBLIC_FIREBASE_APP_ID) ||
    undefined;

  return {
    apiKey,
    projectId,
    ...(authDomain ? { authDomain } : {}),
    ...(storageBucket ? { storageBucket } : {}),
    ...(messagingSenderId ? { messagingSenderId } : {}),
    ...(appId ? { appId } : {}),
  };
}
