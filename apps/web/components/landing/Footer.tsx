"use client";

import AppBrand from "@/components/AppBrand";

/**
 * Section 11: no domain/branding is finalized yet, and real contact
 * details don't exist yet either. Rather than leave this blank, the values
 * below follow well-known "this isn't real" conventions - a 555 phone
 * number, and a street name that's literally the word "Placeholder" - so
 * the page's full shape is reviewable without anyone mistaking these for
 * real details later. Swap the values when they exist; nothing about the
 * structure needs to change. Light background (not navy) specifically so
 * AppBrand's fixed navy text stays legible - it isn't built with a
 * light-on-dark variant.
 */
export default function Footer() {
  return (
    <footer className="border-t border-zinc-200 bg-light-grey px-6 py-10">
      <div className="mx-auto flex max-w-6xl flex-col items-center gap-4 text-center sm:flex-row sm:items-center sm:justify-between sm:text-left">
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
          className="rounded-md transition-opacity duration-150 hover:opacity-70"
          aria-label="Scroll to top"
        >
          <AppBrand />
        </button>
        <div className="flex flex-col gap-1 text-sm text-muted-text sm:items-end">
          <span>
            <a
              href="mailto:contact@yourpos.com"
              className="transition-colors duration-150 hover:text-teal"
            >
              contact@yourpos.com
            </a>{" "}
            · +1 (555) 010-1234
          </span>
          <span>123 Placeholder Ave, Suite 100</span>
        </div>
      </div>
      <p className="mx-auto mt-6 max-w-6xl text-center text-xs text-muted-text sm:text-left">
        &copy; {new Date().getFullYear()} YourPOS. All rights reserved.
      </p>
    </footer>
  );
}
