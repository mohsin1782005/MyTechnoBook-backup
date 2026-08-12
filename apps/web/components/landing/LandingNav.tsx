"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import AppBrand from "@/components/AppBrand";
import { scrollToSection } from "@/lib/scrollToSection";

/**
 * Section 11: persistent top nav for the marketing landing page. Sticky
 * (not fixed) so it scrolls with the page until it reaches the top and then
 * stays there - simplest way to keep Sign In / Get Started always
 * reachable without any overlap logic. White background + hairline border,
 * matching every other screen's header treatment in the app (see
 * DashboardLayout/Sidebar) rather than inventing a separate dark
 * "marketing site" nav that would feel visually disconnected.
 *
 * Get Started uses scrollToSection (not a `#register` href) - see
 * lib/scrollToSection.ts for why a plain hash link causes a real
 * browser-history bug here.
 */
export default function LandingNav() {
  return (
    <nav className="sticky top-0 z-50 flex items-center justify-between border-b border-zinc-200 bg-white/90 px-6 py-3 backdrop-blur-sm">
      <button
        type="button"
        onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
        className="rounded-md transition-opacity duration-150 hover:opacity-70"
        aria-label="Scroll to top"
      >
        <AppBrand />
      </button>
      <div className="flex items-center gap-5">
        <Link
          href="/login"
          className="text-sm font-medium text-dark-text transition-colors duration-150 hover:text-teal"
        >
          Sign In
        </Link>
        <button type="button" onClick={() => scrollToSection("register")} className="btn-primary py-2 text-sm">
          Get Started
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>
    </nav>
  );
}
