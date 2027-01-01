import React from "react";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SPLASH_STORAGE_KEY, SplashScreen } from "@/components/pwa/SplashScreen";

describe("SplashScreen", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("renders the animated logo splash on first session load and dismisses after completing", () => {
    render(<SplashScreen />);

    const splash = screen.getByTestId("app-splash-screen");
    expect(splash).toBeInTheDocument();
    expect(splash).toHaveTextContent(/Lista Smart/i);
    expect(splash).toHaveTextContent(/Compras inteligentes por voz/i);

    // Advance past animation / safety timeout
    act(() => {
      vi.advanceTimersByTime(2700);
    });

    expect(screen.queryByTestId("app-splash-screen")).not.toBeInTheDocument();
    expect(window.sessionStorage.getItem(SPLASH_STORAGE_KEY)).toBe("1");
  });

  it("skips rendering when the splash was already shown in the current session", () => {
    window.sessionStorage.setItem(SPLASH_STORAGE_KEY, "1");

    render(<SplashScreen />);

    expect(screen.queryByTestId("app-splash-screen")).not.toBeInTheDocument();
  });
});
