"use client";

import { ArrowRight, Rocket, ReceiptText, TrendingUp } from "lucide-react";
import Reveal from "@/components/landing/Reveal";
import { scrollToSection } from "@/lib/scrollToSection";

/**
 * Section 11: the landing page's hero. Solid navy base (exact brand token,
 * not an invented dark shade) with soft blurred glow shapes in teal and
 * chart-teal for depth, rather than a loud two-tone gradient that would
 * fight with the headline's readability. This is the one section of the
 * whole app allowed to feel "richer" than the functional POS/admin
 * screens - everything else on the landing page settles back into the
 * app's normal white/light-grey rhythm.
 *
 * Two-column layout: text on the left, hero card on the right, both
 * vertically centered against each other (items-center on the grid row) so
 * neither side reads as top-aligned/floating relative to the other.
 *
 * The whole content block is also vertically centered within the viewport
 * below the sticky nav (min-h-[calc(100vh-4rem)] + flex items-center,
 * 4rem approximating the nav's own height) rather than relying on fixed
 * top/bottom padding alone - that kept pushing the CTA row toward the
 * bottom edge on typical viewport heights instead of leaving equal
 * breathing room above and below.
 */
export default function Hero() {
  return (
    <section className="relative overflow-hidden bg-navy">
      <div className="pointer-events-none absolute -top-24 -right-24 h-96 w-96 rounded-full bg-chart-teal/30 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-32 -left-24 h-96 w-96 rounded-full bg-teal/20 blur-3xl" />

      <div className="relative mx-auto flex min-h-[calc(100vh-4rem)] max-w-6xl items-center px-6 py-16">
        <div className="grid w-full grid-cols-1 items-center gap-12 lg:grid-cols-2">
          <Reveal>
            <span className="inline-flex items-center gap-2 rounded-full border border-teal/40 bg-teal/10 px-4 py-1.5 text-sm font-medium text-teal">
              <Rocket className="h-3.5 w-3.5" />
              30-Day Free Trial, No Approval Needed
            </span>

            <h1 className="mt-6 text-4xl font-bold leading-tight text-white sm:text-5xl lg:text-6xl">
              Run your whole retail business from one system.
            </h1>

            <p className="mt-6 max-w-xl text-lg text-white/80">
              YourPOS replaces your point-of-sale, inventory, purchasing, and full
              double-entry accounting with one connected system, built for multi-branch
              retail instead of bolted together from separate tools.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={() => scrollToSection("register")}
                className="btn-primary px-6 py-3 text-base shadow-lg shadow-teal/20"
              >
                Start your free trial
                <ArrowRight className="h-5 w-5" />
              </button>
              <span className="text-sm text-white/60">
                Instant access, no credit card required
              </span>
            </div>
          </Reveal>

          <Reveal delayMs={150}>
            <MockDashboardCard />
          </Reveal>
        </div>
      </div>
    </section>
  );
}

/**
 * Deliberately not a real product screenshot - a simplified, clearly
 * stylized illustration built from the same tokens/components as the real
 * app, so it reads as "this is software" without implying more visual
 * polish or specific finished screens than intentionally shown.
 *
 * Floats gently (animate-float, see globals.css) with a layered shadow +
 * a soft glow behind it, so it reads as hovering above the page rather
 * than sitting flat like a static screenshot.
 */
function MockDashboardCard() {
  const bars = [40, 65, 50, 80, 60, 90, 70];

  return (
    <div className="relative mx-auto w-full max-w-md">
      <div className="pointer-events-none absolute inset-6 rounded-xl bg-teal/30 blur-2xl" />
      <div className="animate-float relative rounded-xl border border-white/10 bg-white shadow-[0_30px_60px_-15px_rgba(0,0,0,0.5)]">
        <div className="flex items-center gap-1.5 rounded-t-xl border-b border-zinc-100 bg-light-grey px-4 py-2.5">
          <span className="h-2.5 w-2.5 rounded-full bg-error" />
          <span className="h-2.5 w-2.5 rounded-full bg-warning" />
          <span className="h-2.5 w-2.5 rounded-full bg-success" />
        </div>
        <div className="p-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-md bg-navy">
                <ReceiptText className="h-4 w-4 text-white" />
              </div>
              <div className="h-3 w-20 rounded bg-navy/70" />
            </div>
            <div className="flex items-center gap-1 rounded-md bg-teal px-2.5 py-1.5 text-xs font-medium text-white">
              <TrendingUp className="h-3.5 w-3.5" />
              +18%
            </div>
          </div>

          <div className="mt-5 grid grid-cols-3 gap-3">
            {["Today", "Branches", "In stock"].map((label) => (
              <div key={label} className="rounded-lg bg-light-grey p-3">
                <div className="text-[10px] font-medium uppercase tracking-wide text-muted-text">
                  {label}
                </div>
                <div className="mt-2 h-4 w-12 rounded bg-navy/80" />
              </div>
            ))}
          </div>

          <div className="mt-5 flex h-24 items-end gap-2">
            {bars.map((height, i) => (
              <div
                key={i}
                style={{ height: `${height}%` }}
                className={`flex-1 rounded-t-sm ${i % 2 === 0 ? "bg-teal" : "bg-chart-teal"}`}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
