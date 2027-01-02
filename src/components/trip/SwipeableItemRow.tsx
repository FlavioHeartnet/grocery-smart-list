"use client";

import React, { useRef, useState } from "react";
import { Trash2 } from "lucide-react";

const DELETE_ACTION_WIDTH = 88;
const OPEN_THRESHOLD = 44;
const LOCK_DISTANCE = 10;

export interface SwipeableItemRowProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onDelete: () => void;
  onTap: () => void;
  itemName: string;
  children: React.ReactNode;
}

/**
 * Mobile-friendly swipe-left row that reveals a red "Excluir" action button
 * without interfering with vertical page scrolling or accidental tap-to-edit.
 */
export function SwipeableItemRow({
  isOpen,
  onOpenChange,
  onDelete,
  onTap,
  itemName,
  children,
}: SwipeableItemRowProps) {
  const [dragOffset, setDragOffset] = useState<number | null>(null);
  const dragOffsetRef = useRef<number | null>(null);
  const startXRef = useRef<number>(0);
  const startYRef = useRef<number>(0);
  const startOffsetRef = useRef<number>(0);
  const directionLockRef = useRef<"none" | "horizontal" | "vertical">("none");
  const didDragRef = useRef<boolean>(false);
  const isPointerDownRef = useRef<boolean>(false);

  const currentOffset =
    dragOffset !== null ? dragOffset : isOpen ? -DELETE_ACTION_WIDTH : 0;

  const beginGesture = (clientX: number, clientY: number) => {
    startXRef.current = clientX;
    startYRef.current = clientY;
    startOffsetRef.current = isOpen ? -DELETE_ACTION_WIDTH : 0;
    dragOffsetRef.current = null;
    directionLockRef.current = "none";
    didDragRef.current = false;
  };

  const moveGesture = (clientX: number, clientY: number) => {
    const dx = clientX - startXRef.current;
    const dy = clientY - startYRef.current;

    if (directionLockRef.current === "none") {
      if (Math.abs(dx) < LOCK_DISTANCE && Math.abs(dy) < LOCK_DISTANCE) {
        return;
      }
      if (Math.abs(dx) > Math.abs(dy) * 1.15) {
        directionLockRef.current = "horizontal";
      } else {
        directionLockRef.current = "vertical";
        return;
      }
    }

    if (directionLockRef.current !== "horizontal") {
      return;
    }

    didDragRef.current = true;
    const rawNext = startOffsetRef.current + dx;
    const clamped = Math.max(-DELETE_ACTION_WIDTH, Math.min(0, rawNext));
    dragOffsetRef.current = clamped;
    setDragOffset(clamped);
  };

  const endGesture = () => {
    if (directionLockRef.current === "horizontal") {
      const finalOffset =
        dragOffsetRef.current !== null
          ? dragOffsetRef.current
          : startOffsetRef.current;
      const shouldOpen = finalOffset <= -OPEN_THRESHOLD;
      onOpenChange(shouldOpen);
    }
    dragOffsetRef.current = null;
    setDragOffset(null);
    directionLockRef.current = "none";
    isPointerDownRef.current = false;
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    const touch = e.touches[0];
    if (!touch) return;
    beginGesture(touch.clientX, touch.clientY);
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const touch = e.touches[0];
    if (!touch) return;
    moveGesture(touch.clientX, touch.clientY);
  };

  const handleTouchEnd = () => {
    endGesture();
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    isPointerDownRef.current = true;
    beginGesture(e.clientX, e.clientY);
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isPointerDownRef.current) return;
    moveGesture(e.clientX, e.clientY);
  };

  const handleMouseUp = () => {
    if (!isPointerDownRef.current) return;
    endGesture();
  };

  const handleContentClick = () => {
    if (didDragRef.current) {
      didDragRef.current = false;
      return;
    }
    if (isOpen) {
      onOpenChange(false);
      return;
    }
    onTap();
  };

  const isDragging = dragOffset !== null;
  const isRevealed = isOpen || currentOffset < 0;

  return (
    <div
      className={`relative overflow-hidden ${
        isRevealed ? "bg-rose-600" : "bg-white"
      }`}
    >
      {/* Revealed Delete Action behind the row */}
      <div
        className={`absolute inset-y-0 right-0 flex items-stretch ${
          isRevealed
            ? "opacity-100"
            : "opacity-0 pointer-events-none transition-opacity duration-150"
        }`}
        style={{ width: `${DELETE_ACTION_WIDTH}px` }}
      >
        <button
          type="button"
          tabIndex={isOpen ? 0 : -1}
          aria-hidden={!isOpen}
          onClick={() => {
            onOpenChange(false);
            onDelete();
          }}
          aria-label={`Excluir ${itemName}`}
          className="flex h-full w-full flex-col items-center justify-center gap-1 bg-rose-600 px-2 text-sm font-bold text-white active:bg-rose-800 focus-visible:-outline-offset-4 focus-visible:outline-white"
        >
          <Trash2 className="h-5 w-5" aria-hidden="true" />
          <span>Excluir</span>
        </button>
      </div>

      {/* Foreground Swipeable Content */}
      <div
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onClick={handleContentClick}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            handleContentClick();
          }
        }}
        style={{
          transform: `translate3d(${currentOffset}px, 0, 0)`,
          transition: isDragging
            ? "none"
            : "transform 180ms cubic-bezier(0.22, 1, 0.36, 1)",
          touchAction: "pan-y",
        }}
        className="relative z-10 w-full cursor-pointer select-none bg-white focus-visible:-outline-offset-4"
      >
        {children}
      </div>
    </div>
  );
}
