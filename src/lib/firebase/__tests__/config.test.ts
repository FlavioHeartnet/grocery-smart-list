import { afterEach, describe, expect, it } from "vitest";
import { getFirebaseConfigFromEnv } from "../config";
import { configureFirebaseClient, isFirebaseConfigured } from "../client";

const ORIGINAL_ENV = { ...process.env };

describe("Firebase config env loading", () => {
  afterEach(() => {
    process.env = { ...ORIGINAL_ENV };
    configureFirebaseClient(null);
  });

  it("reads prefix-free FIREBASE_* variables", () => {
    process.env.FIREBASE_API_KEY = "test-api-key";
    process.env.FIREBASE_PROJECT_ID = "grocery-smart-list";
    process.env.FIREBASE_AUTH_DOMAIN = "grocery-smart-list.firebaseapp.com";
    delete process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
    delete process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;

    const config = getFirebaseConfigFromEnv();
    expect(config).toEqual({
      apiKey: "test-api-key",
      projectId: "grocery-smart-list",
      authDomain: "grocery-smart-list.firebaseapp.com",
    });
    expect(isFirebaseConfigured()).toBe(true);
  });

  it("falls back to NEXT_PUBLIC_FIREBASE_* when prefix-free vars are absent", () => {
    delete process.env.FIREBASE_API_KEY;
    delete process.env.FIREBASE_PROJECT_ID;
    process.env.NEXT_PUBLIC_FIREBASE_API_KEY = "legacy-key";
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID = "legacy-proj";

    const config = getFirebaseConfigFromEnv();
    expect(config).toEqual({
      apiKey: "legacy-key",
      projectId: "legacy-proj",
    });
  });

  it("uses runtime config injected from Server Component", () => {
    delete process.env.FIREBASE_API_KEY;
    delete process.env.FIREBASE_PROJECT_ID;
    delete process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
    delete process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;

    expect(isFirebaseConfigured()).toBe(false);
    configureFirebaseClient({
      apiKey: "injected-key",
      projectId: "grocery-smart-list",
    });
    expect(isFirebaseConfigured()).toBe(true);
  });
});
