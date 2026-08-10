"use client";

import { X } from "lucide-react";

/**
 * Corner toast notification - first one in the app, so it sets the pattern
 * for future use: fixed to a screen corner (bottom-right), non-blocking
 * (unlike Modal, doesn't dim the page or trap focus/backdrop-click), and
 * deliberately has no auto-dismiss timer built in. The first use case
 * (one-time staff credential display) must never disappear on its own -
 * a future caller that genuinely wants auto-dismiss should build that
 * itself rather than this component silently doing it for everyone.
 */
export default function Toast({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="fixed bottom-6 right-6 z-50 w-full max-w-sm">
      <div className="card overflow-hidden border border-teal/30 shadow-xl">
        <div className="flex items-center justify-between border-b border-zinc-100 bg-light-grey px-4 py-2.5">
          <h3 className="text-sm font-semibold text-navy">{title}</h3>
          <button
            onClick={onClose}
            aria-label="Close"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-text transition-colors duration-150 hover:bg-white hover:text-navy"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="p-4">{children}</div>
      </div>
    </div>
  );
}
