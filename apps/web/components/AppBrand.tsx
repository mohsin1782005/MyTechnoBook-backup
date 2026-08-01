import { Store } from "lucide-react";

/**
 * Small consistent brand mark for every authenticated screen's header - a single
 * point of change for when the app's real name/logo is finalized, instead of
 * "YourPOS" hardcoded across 20+ files. Deliberately tiny: it sits at the far right
 * of the header, after that screen's own actions, so it never competes with the
 * screen's own icon/title on the left.
 */
export default function AppBrand() {
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 text-sm font-semibold text-navy">
      <span className="flex h-6 w-6 items-center justify-center rounded-md bg-navy">
        <Store className="h-3.5 w-3.5 text-white" />
      </span>
      YourPOS
    </span>
  );
}
