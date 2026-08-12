import LandingNav from "@/components/landing/LandingNav";
import Hero from "@/components/landing/Hero";
import FeatureHighlights from "@/components/landing/FeatureHighlights";
import RegistrationSection from "@/components/landing/RegistrationSection";
import Footer from "@/components/landing/Footer";
import SessionRedirect from "@/components/landing/SessionRedirect";

// Section 11: the marketing landing page. Server component - no
// interactivity of its own, just composes sections, several of which are
// themselves client components (Next.js allows this freely). Meaningfully
// richer than the rest of the app on purpose (this page's job is to
// attract and persuade; the app itself stays deliberately simple and
// functional) while reusing the exact same brand tokens throughout - see
// each section's own comments for specifics.
export default function Home() {
  return (
    <>
      <SessionRedirect />
      <LandingNav />
      <Hero />
      <FeatureHighlights />
      <RegistrationSection />
      <Footer />
    </>
  );
}
