"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Section 11: lightweight scroll-in reveal for landing-page sections - fades
 * and slides an element up into place the first time it enters the
 * viewport. Built on IntersectionObserver (every modern browser, zero
 * dependencies) rather than adding an animation library - this project has
 * been deliberately anti-speculative about new dependencies all along (see
 * Section 16's caching-strategy decision). Fires once per element and
 * unobserves itself immediately after, so scrolling back up and down never
 * re-triggers it - tasteful, not distracting.
 *
 * `delayMs` staggers a group of siblings (e.g. a feature grid) without each
 * one needing its own IntersectionObserver timing logic.
 */
export default function Reveal({
  children,
  className = "",
  delayMs = 0,
}: {
  children: React.ReactNode;
  className?: string;
  delayMs?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;

    // Subscribing to an external system (the viewport) and calling setState
    // from its callback, not synchronously in the effect body - the case
    // the set-state-in-effect lint rule is fine with.
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setIsVisible(true);
          observer.unobserve(node);
        }
      },
      { threshold: 0.15 },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      style={{ transitionDelay: isVisible ? `${delayMs}ms` : "0ms" }}
      className={`transition-all duration-700 ease-out ${
        isVisible ? "translate-y-0 opacity-100" : "translate-y-6 opacity-0"
      } ${className}`}
    >
      {children}
    </div>
  );
}
