"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  getRedirectResult,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut as firebaseSignOut,
  updateProfile,
  type User as FirebaseUser,
} from "firebase/auth";
import {
  configureFirebaseClient,
  getFirebaseAuth,
  isFirebaseConfigured,
} from "@/lib/firebase/client";
import type { FirebaseClientConfig } from "@/lib/firebase/config";
import { firestoreRepository } from "@/lib/repository/firestoreRepository";
import { localRepository } from "@/lib/repository/localRepository";
import type { GroceryRepository } from "@/lib/repository/types";
import type { Household, ProductSummary, ShoppingTrip } from "@/types/grocery";

export interface AppUser {
  uid: string;
  displayName: string;
  email: string;
  photoURL?: string;
}

export const DEFAULT_LOCAL_USER: AppUser = {
  uid: "local-user",
  displayName: "Você",
  email: "local@grocery-smart-list.app",
};

export interface AppContextValue {
  user: AppUser | null;
  household: Household | null;
  userHouseholds: Household[];
  trips: ShoppingTrip[];
  products: ProductSummary[];
  repository: GroceryRepository;
  isOnline: boolean;
  isDemoMode: boolean;
  isLoading: boolean;
  authError: string | null;
  syncError: string | null;
  signInWithGoogle: () => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  signUpWithEmail: (
    email: string,
    password: string,
    displayName?: string
  ) => Promise<void>;
  signOut: () => Promise<void>;
  enterDemoMode: () => Promise<void>;
  switchHousehold: (nextHousehold: Household) => void;
  clearAuthError: () => void;
  clearSyncError: () => void;
}

const AppContext = createContext<AppContextValue | undefined>(undefined);

function mapFirebaseUser(fbUser: FirebaseUser): AppUser {
  const email = fbUser.email ?? "";
  const fallbackName = email ? email.split("@")[0] : "Usuário";
  return {
    uid: fbUser.uid,
    displayName: fbUser.displayName?.trim() || fallbackName,
    email,
    ...(fbUser.photoURL ? { photoURL: fbUser.photoURL } : {}),
  };
}

function formatSyncError(error: unknown): string {
  const code =
    typeof error === "object" && error !== null && "code" in error
      ? String((error as { code?: unknown }).code)
      : "";

  switch (code) {
    case "permission-denied":
      return "Sem permissão para sincronizar os dados. Verifique seu acesso ao grupo ou as regras do Firestore.";
    case "unavailable":
      return "Serviço temporariamente indisponível. Os dados serão sincronizados quando a conexão voltar.";
    case "unauthenticated":
      return "Sua sessão expirou. Faça login novamente para sincronizar.";
    default:
      return "Erro ao sincronizar com a nuvem. Tente recarregar a página.";
  }
}

function formatAuthError(error: unknown): string {
  const code =
    typeof error === "object" && error !== null && "code" in error
      ? String((error as { code?: unknown }).code)
      : "";

  switch (code) {
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return "E-mail ou senha incorretos.";
    case "auth/email-already-in-use":
      return "Este e-mail já está em uso. Tente entrar.";
    case "auth/weak-password":
      return "A senha precisa ter pelo menos 6 caracteres.";
    case "auth/invalid-email":
      return "Informe um e-mail válido.";
    case "auth/popup-closed-by-user":
      return "Login com Google cancelado.";
    case "auth/network-request-failed":
      return "Sem conexão com a internet para autenticar.";
    default:
      if (error instanceof Error && error.message) {
        return error.message;
      }
      return "Não foi possível autenticar. Tente novamente.";
  }
}

const AUTH_REDIRECT_PENDING_KEY = "grocery_auth_redirect_pending";

export interface AppProviderProps {
  children: React.ReactNode;
  repositoryOverride?: GroceryRepository;
  firebaseConfig?: FirebaseClientConfig | null;
}

export function AppProvider({
  children,
  repositoryOverride,
  firebaseConfig,
}: AppProviderProps) {
  if (firebaseConfig !== undefined) {
    configureFirebaseClient(firebaseConfig);
  }

  const firebaseReady = isFirebaseConfigured();

  const [user, setUser] = useState<AppUser | null>(() =>
    firebaseReady ? null : DEFAULT_LOCAL_USER
  );
  const [isDemoMode, setIsDemoMode] = useState<boolean>(() => !firebaseReady);
  const [isAuthReady, setIsAuthReady] = useState<boolean>(() => !firebaseReady);
  const [authError, setAuthError] = useState<string | null>(null);
  const [syncErrors, setSyncErrors] = useState<Record<string, string>>({});
  const signingUpRef = useRef<boolean>(false);

  const setSourceSyncError = useCallback((source: string, message: string | null) => {
    setSyncErrors((prev) => {
      if (message === null) {
        if (!(source in prev)) {
          return prev;
        }
        const next = { ...prev };
        delete next[source];
        return next;
      }
      if (prev[source] === message) {
        return prev;
      }
      return { ...prev, [source]: message };
    });
  }, []);

  const syncError = useMemo(() => {
    const first = Object.values(syncErrors)[0];
    return first ?? null;
  }, [syncErrors]);

  const [household, setHousehold] = useState<Household | null>(null);
  const [userHouseholds, setUserHouseholds] = useState<Household[]>([]);
  const [activeHouseholdId, setActiveHouseholdId] = useState<string | null>(
    null
  );
  const [isHouseholdLoading, setIsHouseholdLoading] = useState<boolean>(
    () => !firebaseReady
  );
  const [trips, setTrips] = useState<ShoppingTrip[]>([]);
  const [products, setProducts] = useState<ProductSummary[]>([]);

  const [isOnline, setIsOnline] = useState<boolean>(true);

  const repository = useMemo<GroceryRepository>(() => {
    if (repositoryOverride) {
      return repositoryOverride;
    }
    return isDemoMode ? localRepository : firestoreRepository;
  }, [isDemoMode, repositoryOverride]);

  // Monitor browser online/offline state
  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }
    setIsOnline(typeof navigator !== "undefined" ? navigator.onLine : true);

    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  // Subscribe to Firebase Auth when configured and not explicitly in demo mode
  useEffect(() => {
    if (!firebaseReady || isDemoMode) {
      setIsAuthReady(true);
      return;
    }

    const auth = getFirebaseAuth();
    if (!auth) {
      setIsAuthReady(true);
      return;
    }

    let cancelled = false;
    getRedirectResult(auth)
      .then((result) => {
        if (cancelled) return;
        let hadPendingRedirect = false;
        try {
          hadPendingRedirect =
            window.sessionStorage.getItem(AUTH_REDIRECT_PENDING_KEY) === "1";
          window.sessionStorage.removeItem(AUTH_REDIRECT_PENDING_KEY);
        } catch {
          // ignore storage errors
        }
        if (result?.user) {
          setUser(mapFirebaseUser(result.user));
        } else if (hadPendingRedirect && !auth.currentUser) {
          setAuthError(
            "O navegador bloqueou a conclusão do login com Google após o redirecionamento. Tente novamente ou entre com e-mail e senha."
          );
        }
      })
      .catch((error) => {
        if (!cancelled) {
          try {
            window.sessionStorage.removeItem(AUTH_REDIRECT_PENDING_KEY);
          } catch {
            // ignore storage errors
          }
          setAuthError(formatAuthError(error));
        }
      });

    const unsubscribe = onAuthStateChanged(auth, (fbUser) => {
      if (signingUpRef.current) {
        return;
      }
      if (fbUser) {
        setUser(mapFirebaseUser(fbUser));
      } else {
        setUser(null);
        setHousehold(null);
        setActiveHouseholdId(null);
        setTrips([]);
        setProducts([]);
      }
      setIsAuthReady(true);
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [firebaseReady, isDemoMode]);

  // Ensure the active user has a household whenever user or repository changes
  useEffect(() => {
    if (!user) {
      setHousehold(null);
      setActiveHouseholdId(null);
      setUserHouseholds([]);
      setTrips([]);
      setProducts([]);
      setSyncErrors({});
      setIsHouseholdLoading(false);
      return;
    }

    let cancelled = false;
    setIsHouseholdLoading(true);

    repository
      .ensureUserHousehold(user)
      .then((ensured) => {
        if (cancelled) return;
        setHousehold(ensured);
        setActiveHouseholdId(ensured.id);
        setSourceSyncError("init", null);
        setIsHouseholdLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        console.error("Failed to ensure user household:", err);
        setSourceSyncError("init", formatSyncError(err));
        setIsHouseholdLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [user, repository, setSourceSyncError]);

  // Load all households the user belongs to so they can switch back and forth
  useEffect(() => {
    if (!user || !activeHouseholdId) {
      return;
    }

    let cancelled = false;
    repository
      .listUserHouseholds(user.uid)
      .then((list) => {
        if (cancelled) return;
        setUserHouseholds(list);
      })
      .catch((err) => {
        if (cancelled) return;
        console.error("Failed to list user households:", err);
      });

    return () => {
      cancelled = true;
    };
  }, [user, activeHouseholdId, repository]);

  // Subscribe to household, trips, and products for the active householdId
  useEffect(() => {
    if (!activeHouseholdId) {
      return;
    }

    const unsubHousehold = repository.subscribeHousehold(
      activeHouseholdId,
      (nextHousehold) => {
        setSourceSyncError("household", null);
        if (nextHousehold) {
          setHousehold(nextHousehold);
          setUserHouseholds((prev) =>
            prev.some((item) => item.id === nextHousehold.id)
              ? prev.map((item) =>
                  item.id === nextHousehold.id ? nextHousehold : item
                )
              : [...prev, nextHousehold]
          );
        }
      },
      (err) => setSourceSyncError("household", formatSyncError(err))
    );

    const unsubTrips = repository.subscribeTrips(
      activeHouseholdId,
      (nextTrips) => {
        setSourceSyncError("trips", null);
        setTrips(nextTrips);
      },
      (err) => setSourceSyncError("trips", formatSyncError(err))
    );

    const unsubProducts = repository.subscribeProducts(
      activeHouseholdId,
      (nextProducts) => {
        setSourceSyncError("products", null);
        setProducts(nextProducts);
      },
      (err) => setSourceSyncError("products", formatSyncError(err))
    );

    return () => {
      unsubHousehold();
      unsubTrips();
      unsubProducts();
    };
  }, [activeHouseholdId, repository, setSourceSyncError]);

  const clearAuthError = useCallback(() => {
    setAuthError(null);
  }, []);

  const clearSyncError = useCallback(() => {
    setSyncErrors({});
  }, []);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    const auth = getFirebaseAuth();
    if (!auth) {
      setAuthError("Firebase não está configurado neste ambiente.");
      return;
    }
    try {
      setIsDemoMode(false);
      const provider = new GoogleAuthProvider();
      try {
        await signInWithPopup(auth, provider);
      } catch (popupError) {
        const code =
          typeof popupError === "object" &&
          popupError !== null &&
          "code" in popupError
            ? String((popupError as { code?: unknown }).code)
            : "";
        if (
          code === "auth/popup-blocked" ||
          code === "auth/operation-not-supported-in-this-environment"
        ) {
          try {
            window.sessionStorage.setItem(AUTH_REDIRECT_PENDING_KEY, "1");
          } catch {
            // ignore storage errors
          }
          await signInWithRedirect(auth, provider);
          return;
        }
        throw popupError;
      }
    } catch (error) {
      setAuthError(formatAuthError(error));
      throw error;
    }
  }, []);

  const signInWithEmail = useCallback(
    async (email: string, password: string) => {
      setAuthError(null);
      const auth = getFirebaseAuth();
      if (!auth) {
        setAuthError("Firebase não está configurado neste ambiente.");
        return;
      }
      try {
        setIsDemoMode(false);
        await signInWithEmailAndPassword(auth, email.trim(), password);
      } catch (error) {
        setAuthError(formatAuthError(error));
        throw error;
      }
    },
    []
  );

  const signUpWithEmail = useCallback(
    async (email: string, password: string, displayName?: string) => {
      setAuthError(null);
      const auth = getFirebaseAuth();
      if (!auth) {
        setAuthError("Firebase não está configurado neste ambiente.");
        return;
      }
      signingUpRef.current = true;
      try {
        setIsDemoMode(false);
        const credential = await createUserWithEmailAndPassword(
          auth,
          email.trim(),
          password
        );
        const trimmedName = displayName?.trim();
        if (trimmedName) {
          await updateProfile(credential.user, { displayName: trimmedName });
        }
        const mapped = mapFirebaseUser(credential.user);
        setUser(trimmedName ? { ...mapped, displayName: trimmedName } : mapped);
        setIsAuthReady(true);
      } catch (error) {
        setAuthError(formatAuthError(error));
        throw error;
      } finally {
        signingUpRef.current = false;
      }
    },
    []
  );

  const signOut = useCallback(async () => {
    setAuthError(null);
    setSyncErrors({});
    if (!isDemoMode && firebaseReady) {
      const auth = getFirebaseAuth();
      if (auth) {
        await firebaseSignOut(auth);
      }
    }
    setIsDemoMode(false);
    setUser(null);
    setHousehold(null);
    setUserHouseholds([]);
    setActiveHouseholdId(null);
    setTrips([]);
    setProducts([]);
  }, [firebaseReady, isDemoMode]);

  const enterDemoMode = useCallback(async () => {
    setAuthError(null);
    setSyncErrors({});
    setIsDemoMode(true);
    setUser(DEFAULT_LOCAL_USER);
  }, []);

  const switchHousehold = useCallback((nextHousehold: Household) => {
    setSyncErrors({});
    setTrips([]);
    setProducts([]);
    setHousehold(nextHousehold);
    setUserHouseholds((prev) =>
      prev.some((item) => item.id === nextHousehold.id)
        ? prev.map((item) =>
            item.id === nextHousehold.id ? nextHousehold : item
          )
        : [...prev, nextHousehold]
    );
    setActiveHouseholdId(nextHousehold.id);
  }, []);

  const isLoading = !isAuthReady || (Boolean(user) && isHouseholdLoading && !household);

  const value = useMemo<AppContextValue>(
    () => ({
      user,
      household,
      userHouseholds,
      trips,
      products,
      repository,
      isOnline,
      isDemoMode,
      isLoading,
      authError,
      syncError,
      signInWithGoogle,
      signInWithEmail,
      signUpWithEmail,
      signOut,
      enterDemoMode,
      switchHousehold,
      clearAuthError,
      clearSyncError,
    }),
    [
      user,
      household,
      userHouseholds,
      trips,
      products,
      repository,
      isOnline,
      isDemoMode,
      isLoading,
      authError,
      syncError,
      signInWithGoogle,
      signInWithEmail,
      signUpWithEmail,
      signOut,
      enterDemoMode,
      switchHousehold,
      clearAuthError,
      clearSyncError,
    ]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error("useApp deve ser usado dentro de um AppProvider.");
  }
  return ctx;
}
