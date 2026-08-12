import { RegistrationForm } from "@/app/register/page";
import Reveal from "@/components/landing/Reveal";

/**
 * Section 11: reuses the real RegistrationForm (extracted from
 * /register/page.tsx) rather than duplicating the trial-vs-full-access
 * form logic - the exact same component /register renders standalone.
 * `id="register"` is the scroll target for the nav's Get Started button
 * and the hero CTA. Deliberately doesn't wrap the form in its own
 * background/padding - RegistrationForm already supplies bg-light-grey and
 * spacing (it's built to be the sole content of a page), so this section
 * uses the same background and only adds the heading above it, rather than
 * doubling up padding around an already-complete block.
 */
export default function RegistrationSection() {
  return (
    <section id="register" className="bg-light-grey">
      <div className="mx-auto max-w-3xl px-6 pt-24 pb-4 text-center">
        <Reveal>
          <h2 className="text-3xl font-bold text-navy sm:text-4xl">Get started in minutes</h2>
          <p className="mt-4 text-lg text-muted-text">
            30 days free, full access, no credit card required — or request full access
            directly if you&apos;re ready to go live now.
          </p>
        </Reveal>
      </div>
      <Reveal>
        <RegistrationForm />
      </Reveal>
    </section>
  );
}
