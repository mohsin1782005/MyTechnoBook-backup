// Section 11 fix: a plain `href="#register"` anchor link pushes a new
// history entry (the URL becomes /#register). That leaves a broken
// intermediate state in browser history - navigating away (e.g. to /login)
// and then hitting Back lands back on that hash URL with no scroll actually
// happening, since nothing re-triggers a scroll on a Next.js client-side
// navigation back to an already-mounted route. scrollIntoView never touches
// the URL or history at all, so there's nothing for Back to unwind through.
export function scrollToSection(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
}
