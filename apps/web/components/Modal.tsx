"use client";

import { useEffect } from "react";
import { X } from "lucide-react";

const SIZE_CLASSES = {
  md: "max-w-md",
  // Section 1.8: the post-sale receipt popup needs more room than a plain
  // confirm dialog (line items, totals) and can grow tall with several
  // items - "xl" adds that width plus an internal scroll cap so it can
  // never overflow the viewport. Additive: every existing caller omits
  // `size` and keeps the original max-w-md, unchanged.
  xl: "max-w-2xl max-h-[85vh]",
  // Section 7: the POS popup conversions (Order History, Quotations, Cross-Branch
  // Lookup, Gift Cards, Customers) embed a whole former full-page screen, which
  // needs real room to breathe - roughly 70-80% of the viewport, capped and
  // internally scrollable so it never grows past the screen on a long list.
  popover: "max-w-[78vw] max-h-[85vh] w-[78vw]",
} as const;

/**
 * Shared modal. First modal in the app, so it sets the pattern the design system
 * asks for: always closable via the X, a cancel action, backdrop click, or Escape.
 */
export default function Modal({
  title,
  onClose,
  children,
  size = "md",
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  size?: keyof typeof SIZE_CLASSES;
}) {
  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [onClose]);

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-navy/40 px-4 backdrop-blur-sm"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`card flex w-full flex-col overflow-hidden shadow-xl ${SIZE_CLASSES[size]}`}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-zinc-100 bg-light-grey px-5 py-3">
          <h2 className="text-lg font-semibold text-navy">{title}</h2>
          <button
            onClick={onClose}
            aria-label="Close"
            className="flex h-8 w-8 items-center justify-center rounded-md text-muted-text transition-colors duration-150 hover:bg-white hover:text-navy"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="overflow-y-auto p-5">{children}</div>
      </div>
    </div>
  );
}
