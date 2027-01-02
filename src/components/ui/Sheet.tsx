"use client";

import React, { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

interface SheetProps {
  titleId: string;
  title: React.ReactNode;
  description?: React.ReactNode;
  onClose: () => void;
  /** When false, Escape, the backdrop and the close button do nothing. */
  dismissible?: boolean;
  footer?: React.ReactNode;
  children: React.ReactNode;
}

/**
 * Bottom sheet shared by every dialog in the app. Mount it only while open: it
 * moves focus in, keeps Tab inside, locks page scroll, and gives focus back.
 */
export function Sheet({
  titleId,
  title,
  description,
  onClose,
  dismissible = true,
  footer,
  children,
}: SheetProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const latest = useRef({ onClose, dismissible });
  // Read while rendering: by effect time an autoFocus field already has focus.
  const [opener] = useState(() =>
    typeof document === "undefined"
      ? null
      : (document.activeElement as HTMLElement | null)
  );

  useEffect(() => {
    latest.current = { onClose, dismissible };
  });

  useEffect(() => {
    const panel = panelRef.current;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    // An autoFocus field inside the sheet wins over the panel itself.
    if (panel && !panel.contains(document.activeElement)) {
      panel.focus({ preventScroll: true });
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (latest.current.dismissible) latest.current.onClose();
        return;
      }
      if (event.key !== "Tab" || !panel) return;
      const focusable = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)];
      if (focusable.length === 0) {
        event.preventDefault();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || active === panel)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
      // Removing the panel drops focus on body. Anywhere else means the next
      // sheet already took it (or StrictMode is replaying this effect).
      const focusWasDropped =
        !document.activeElement || document.activeElement === document.body;
      if (focusWasDropped && opener?.isConnected) {
        opener.focus({ preventScroll: true });
      }
    };
  }, [opener]);

  return (
    <div
      className="sheet-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget && dismissible) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="sheet"
      >
        <div className="sheet-head">
          <div className="min-w-0">
            <h2 id={titleId} className="title-lg">
              {title}
            </h2>
            {description && <div className="sheet-desc">{description}</div>}
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={!dismissible}
            aria-label="Fechar"
            className="icon-btn -mr-2 -mt-1.5"
          >
            <X className="h-6 w-6" aria-hidden="true" />
          </button>
        </div>
        <div className="sheet-body">{children}</div>
        {footer && <div className="sheet-foot">{footer}</div>}
      </div>
    </div>
  );
}
