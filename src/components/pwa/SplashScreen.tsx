"use client";

import React, { useEffect, useRef, useState } from "react";
import gsap from "gsap";

export const SPLASH_STORAGE_KEY = "grocery_splash_shown";

// Exact path lengths for the icon.svg cart strokes (computed for SSR/jsdom safety)
const HANDLE_PATH_LENGTH = 56;
const BASKET_PATH_LENGTH = 72;

export function SplashScreen() {
  const [visible, setVisible] = useState<boolean>(true);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const badgeRef = useRef<HTMLDivElement | null>(null);
  const ring1Ref = useRef<HTMLDivElement | null>(null);
  const ring2Ref = useRef<HTMLDivElement | null>(null);
  const shimmerRef = useRef<HTMLDivElement | null>(null);
  const cartGroupRef = useRef<SVGGElement | null>(null);
  const handlePathRef = useRef<SVGPathElement | null>(null);
  const basketPathRef = useRef<SVGPathElement | null>(null);
  const wheelLeftRef = useRef<SVGCircleElement | null>(null);
  const wheelRightRef = useRef<SVGCircleElement | null>(null);
  const titleRef = useRef<HTMLHeadingElement | null>(null);
  const taglineRef = useRef<HTMLParagraphElement | null>(null);
  const progressFillRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let alreadyShown = false;
    try {
      alreadyShown = window.sessionStorage.getItem(SPLASH_STORAGE_KEY) === "1";
    } catch {
      // Ignore storage access errors (private browsing, etc.)
    }

    if (alreadyShown) {
      setVisible(false);
      return;
    }

    const finishSplash = () => {
      try {
        window.sessionStorage.setItem(SPLASH_STORAGE_KEY, "1");
      } catch {
        // Ignore storage access errors
      }
      setVisible(false);
    };

    const prefersReducedMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    // Safety timer so the splash can never block the app if animations stall
    const safetyTimer = window.setTimeout(finishSplash, 2600);

    const ctx = gsap.context(() => {
      if (prefersReducedMotion) {
        gsap.to(rootRef.current, {
          opacity: 0,
          duration: 0.25,
          delay: 0.15,
          ease: "power2.out",
          onComplete: finishSplash,
        });
        return;
      }

      const handleLen =
        typeof handlePathRef.current?.getTotalLength === "function"
          ? handlePathRef.current.getTotalLength()
          : HANDLE_PATH_LENGTH;
      const basketLen =
        typeof basketPathRef.current?.getTotalLength === "function"
          ? basketPathRef.current.getTotalLength()
          : BASKET_PATH_LENGTH;

      // Initial states
      gsap.set(badgeRef.current, { scale: 0.65, opacity: 0 });
      gsap.set([ring1Ref.current, ring2Ref.current], {
        scale: 0.75,
        opacity: 0,
      });
      gsap.set(handlePathRef.current, {
        strokeDasharray: handleLen,
        strokeDashoffset: handleLen,
      });
      gsap.set(basketPathRef.current, {
        strokeDasharray: basketLen,
        strokeDashoffset: basketLen,
      });
      gsap.set([wheelLeftRef.current, wheelRightRef.current], {
        scale: 0,
        transformOrigin: "center center",
      });
      gsap.set(cartGroupRef.current, {
        x: -5,
        rotation: -4,
        transformOrigin: "50% 50%",
      });
      gsap.set(shimmerRef.current, { xPercent: -140, opacity: 0 });
      gsap.set(titleRef.current, { y: 14, opacity: 0 });
      gsap.set(taglineRef.current, { y: 10, opacity: 0 });
      gsap.set(progressFillRef.current, {
        scaleX: 0,
        transformOrigin: "left center",
      });

      const tl = gsap.timeline({
        onComplete: finishSplash,
      });

      // Beat 1: Squircle badge springs in + ambient voice-pulse rings expand
      tl.to(
        badgeRef.current,
        {
          scale: 1,
          opacity: 1,
          duration: 0.42,
          ease: "back.out(1.75)",
        },
        0.04
      )
        .to(
          ring1Ref.current,
          {
            scale: 1.55,
            opacity: 0.35,
            duration: 0.55,
            ease: "power2.out",
          },
          0.12
        )
        .to(
          ring1Ref.current,
          {
            scale: 1.9,
            opacity: 0,
            duration: 0.45,
            ease: "power2.in",
          },
          0.62
        )
        .to(
          ring2Ref.current,
          {
            scale: 1.45,
            opacity: 0.25,
            duration: 0.55,
            ease: "power2.out",
          },
          0.26
        )
        .to(
          ring2Ref.current,
          {
            scale: 1.8,
            opacity: 0,
            duration: 0.45,
            ease: "power2.in",
          },
          0.76
        )

        // Beat 2: Minimalist shopping cart draws itself smoothly
        .to(
          handlePathRef.current,
          {
            strokeDashoffset: 0,
            duration: 0.42,
            ease: "power2.out",
          },
          0.22
        )
        .to(
          basketPathRef.current,
          {
            strokeDashoffset: 0,
            duration: 0.44,
            ease: "power2.out",
          },
          0.34
        )

        // Beat 3: Wheels bounce in + cart settles forward with a specular sweep
        .to(
          [wheelLeftRef.current, wheelRightRef.current],
          {
            scale: 1,
            duration: 0.32,
            stagger: 0.08,
            ease: "back.out(2.4)",
          },
          0.56
        )
        .to(
          cartGroupRef.current,
          {
            x: 2,
            rotation: 1.5,
            duration: 0.24,
            ease: "power2.out",
          },
          0.62
        )
        .to(
          cartGroupRef.current,
          {
            x: 0,
            rotation: 0,
            duration: 0.26,
            ease: "elastic.out(1, 0.55)",
          },
          0.86
        )
        .to(
          shimmerRef.current,
          {
            opacity: 0.65,
            duration: 0.12,
            ease: "none",
          },
          0.76
        )
        .to(
          shimmerRef.current,
          {
            xPercent: 180,
            duration: 0.52,
            ease: "power2.inOut",
          },
          0.76
        )
        .to(
          shimmerRef.current,
          {
            opacity: 0,
            duration: 0.12,
          },
          1.16
        )

        // Beat 4: Brand typography + sleek progress bar
        .to(
          titleRef.current,
          {
            y: 0,
            opacity: 1,
            duration: 0.38,
            ease: "power3.out",
          },
          0.68
        )
        .to(
          taglineRef.current,
          {
            y: 0,
            opacity: 1,
            duration: 0.34,
            ease: "power2.out",
          },
          0.8
        )
        .to(
          progressFillRef.current,
          {
            scaleX: 1,
            duration: 1.25,
            ease: "power2.inOut",
          },
          0.12
        )

        // Beat 5: Crisp native-app reveal handoff
        .to(
          badgeRef.current,
          {
            scale: 1.07,
            duration: 0.32,
            ease: "power2.in",
          },
          1.38
        )
        .to(
          rootRef.current,
          {
            opacity: 0,
            duration: 0.34,
            ease: "power2.inOut",
          },
          1.38
        );
    }, rootRef);

    return () => {
      window.clearTimeout(safetyTimer);
      ctx.revert();
    };
  }, []);

  if (!visible) {
    return null;
  }

  return (
    <div
      ref={rootRef}
      role="status"
      aria-label="Carregando Lista Smart"
      data-testid="app-splash-screen"
      className="fixed inset-0 z-[100] flex flex-col items-center justify-center overflow-hidden bg-gradient-to-b from-emerald-600 via-emerald-700 to-emerald-900 px-6 text-white select-none"
    >
      {/* Subtle ambient glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute h-80 w-80 rounded-full bg-emerald-400/20 blur-3xl"
      />

      <div className="relative flex flex-col items-center">
        {/* Expanding voice/smart pulse rings */}
        <div className="relative flex items-center justify-center">
          <div
            ref={ring1Ref}
            aria-hidden="true"
            className="pointer-events-none absolute h-24 w-24 rounded-[26px] border-2 border-emerald-200/70"
          />
          <div
            ref={ring2Ref}
            aria-hidden="true"
            className="pointer-events-none absolute h-24 w-24 rounded-[26px] border border-white/60"
          />

          {/* Animated Logo Squircle (matching public/icons/icon.svg) */}
          <div
            ref={badgeRef}
            className="relative flex h-24 w-24 items-center justify-center overflow-hidden rounded-[24px] bg-emerald-600 shadow-2xl shadow-emerald-950/40 ring-1 ring-white/25"
          >
            {/* Diagonal specular sheen sweep */}
            <div
              ref={shimmerRef}
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 -left-1/2 w-1/2 -skew-x-12 bg-gradient-to-r from-transparent via-white/45 to-transparent"
            />

            <svg
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 64 64"
              fill="none"
              className="relative h-24 w-24"
              aria-hidden="true"
            >
              <g ref={cartGroupRef}>
                <path
                  ref={handlePathRef}
                  d="M14 18h5l5 24h22"
                  stroke="#fff"
                  strokeWidth="4.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  ref={basketPathRef}
                  d="M21 24h29l-4 12H23"
                  stroke="#fff"
                  strokeWidth="4.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <circle
                  ref={wheelLeftRef}
                  cx="27"
                  cy="49"
                  r="3.5"
                  fill="#fff"
                />
                <circle
                  ref={wheelRightRef}
                  cx="44"
                  cy="49"
                  r="3.5"
                  fill="#fff"
                />
              </g>
            </svg>
          </div>
        </div>

        {/* Brand Lockup */}
        <h1
          ref={titleRef}
          className="mt-6 text-3xl font-extrabold tracking-tight text-white drop-shadow-xs"
        >
          Lista Smart
        </h1>
        <p
          ref={taglineRef}
          className="mt-1.5 text-sm font-medium text-emerald-100/90"
        >
          Compras inteligentes por voz
        </p>

        {/* Minimal progress bar */}
        <div
          aria-hidden="true"
          className="mt-8 h-1 w-28 overflow-hidden rounded-full bg-white/20"
        >
          <div
            ref={progressFillRef}
            className="h-full w-full rounded-full bg-white/90"
          />
        </div>
      </div>
    </div>
  );
}
