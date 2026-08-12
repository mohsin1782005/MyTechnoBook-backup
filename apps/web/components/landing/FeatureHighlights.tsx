import { ShoppingCart, GitBranch, Calculator, Boxes, Users, ShieldCheck } from "lucide-react";
import Reveal from "@/components/landing/Reveal";

// Section 11: grounded in what's actually built (checked against the real
// backend/screens, not aspirational) - six categories rather than a wall of
// every one of the 32 built screens, since a landing page needs to be
// scannable, not exhaustive.
const FEATURES = [
  {
    icon: ShoppingCart,
    title: "Fast, cashier-friendly POS",
    description:
      "Large-touch checkout built for a busy counter, with barcode scanning, park/hold sales, keyboard shortcuts, and gift cards, loyalty, and credit all handled right at checkout.",
  },
  {
    icon: GitBranch,
    title: "Multi-branch & multi-till",
    description:
      "Stock transfers between branches, cross-branch stock lookup, and staff access scoped to the branch they actually work at.",
  },
  {
    icon: Calculator,
    title: "Real double-entry accounting",
    description:
      "A full Chart of Accounts, Journal Entries, and Trial Balance, with live Profit & Loss, Balance Sheet, and Cash Flow statements. No month-end closing step required.",
  },
  {
    icon: Boxes,
    title: "Complete inventory & purchasing",
    description:
      "Bulk CSV import, batch and serial tracking, units of measure, and a full purchase order lifecycle with a running supplier ledger.",
  },
  {
    icon: Users,
    title: "Customer relationships",
    description:
      "Credit accounts with limits, loyalty points, gift cards, and quotations that convert straight into a sale.",
  },
  {
    icon: ShieldCheck,
    title: "Built for a real team",
    description:
      "Role-based staff access, manager approval on sensitive actions like credit sales and refunds, and a full audit trail of who did what.",
  },
] as const;

/**
 * Section 11: no client-side interactivity of its own - stays a server
 * component (Reveal is imported/rendered as a child, which Next.js allows
 * freely) so this section costs nothing extra in client JS.
 */
export default function FeatureHighlights() {
  return (
    <section className="bg-white px-6 py-24">
      <div className="mx-auto max-w-6xl">
        <Reveal className="mx-auto max-w-2xl text-center">
          <h2 className="text-3xl font-bold text-navy sm:text-4xl">
            Everything a growing retail business needs
          </h2>
          <p className="mt-4 text-lg text-muted-text">
            Not a simple till, but a complete replacement for running multiple locations
            on paper or in spreadsheets.
          </p>
        </Reveal>

        <div className="mt-16 grid grid-cols-1 gap-8 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((feature, i) => (
            <Reveal key={feature.title} delayMs={(i % 3) * 100}>
              <div className="card group h-full p-6 transition-shadow duration-200 hover:shadow-md">
                <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-teal/10">
                  <feature.icon className="h-6 w-6 text-teal" />
                </div>
                <h3 className="mt-4 text-lg font-semibold text-navy transition-colors duration-200 group-hover:text-teal">
                  {feature.title}
                </h3>
                <p className="mt-2 text-sm text-muted-text">{feature.description}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
