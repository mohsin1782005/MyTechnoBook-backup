"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import Script from "next/script";
import {
  Store,
  Building2,
  Globe,
  User,
  Mail,
  Lock,
  AlertCircle,
  CheckCircle2,
  Loader2,
  ArrowLeft,
  Coins,
  Eye,
  EyeOff,
  Rocket,
  ShieldCheck,
} from "lucide-react";
import { getAllCurrencies, type CurrencyOption } from "@/lib/currency";

const API_URL = process.env.NEXT_PUBLIC_API_URL;
const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;

// MED-06: minimal shape for the Turnstile global the script attaches to
// `window` - no official @types package for this, so declared locally.
declare global {
  interface Window {
    turnstile?: {
      render: (
        container: HTMLElement,
        options: {
          sitekey: string;
          callback: (token: string) => void;
          "error-callback"?: () => void;
          "expired-callback"?: () => void;
        },
      ) => string;
      reset: (widgetId?: string) => void;
    };
  }
}

type Field = "businessName" | "subdomain" | "ownerName" | "email" | "password" | "confirmPassword";
// Section 6.1: the registration form's fields are unchanged - what's new is
// this extra step between "form filled in" and "account actually created".
type Step = "form" | "choice" | "done";
type SignupType = "TRIAL" | "FULL_ACCESS";

/** Business name -> a safe subdomain suggestion the user can still edit. */
function slugify(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "")
    .slice(0, 40);
}

export default function RegisterPage() {
  return <RegistrationForm />;
}

// Section 11: pulled out so the landing page's registration section can
// render the exact same form/logic inline instead of duplicating it or
// linking away - the trial-vs-full-access choice, validation, Turnstile
// handling, and error surfacing all stay in this one place. No props, no
// session dependency - identical whether it's reached via /register
// directly or embedded partway down the landing page.
export function RegistrationForm() {
  const [form, setForm] = useState<Record<Field, string>>({
    businessName: "",
    subdomain: "",
    ownerName: "",
    email: "",
    password: "",
    confirmPassword: "",
  });
  // The subdomain auto-follows the business name until the user edits it themselves.
  const [subdomainTouched, setSubdomainTouched] = useState(false);
  const [currency, setCurrency] = useState("USD");
  // Populated after mount only - Intl.supportedValuesOf('currency') can differ between
  // Node's ICU data (server render) and the browser's, so calling it during render
  // risks a hydration mismatch. Same reasoning as useSession's client-only state.
  const [currencies, setCurrencies] = useState<CurrencyOption[]>([]);

  useEffect(() => {
    (async () => {
      setCurrencies(getAllCurrencies());
    })();
  }, []);
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [step, setStep] = useState<Step>("form");
  const [registered, setRegistered] = useState<{ businessName: string; signupType: SignupType } | null>(
    null,
  );

  // MED-06: Cloudflare Turnstile CAPTCHA. captchaToken is null until the widget
  // calls back with a solved token; captchaError surfaces separately from the
  // rest of the form's field errors since it isn't tied to one input.
  const [turnstileScriptLoaded, setTurnstileScriptLoaded] = useState(false);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [captchaError, setCaptchaError] = useState<string | null>(null);
  const turnstileContainerRef = useRef<HTMLDivElement>(null);
  const turnstileWidgetIdRef = useRef<string | undefined>(undefined);

  // Bug fix: this used to depend only on [turnstileScriptLoaded], which
  // fires once, ever. But the choice screen (Section 6.1) fully unmounts
  // this form's JSX - including the container div below - and
  // handleChoice's error path returns here with a brand-new, empty
  // container. Without `step` in the dependency array, the widget never
  // re-renders into it: the old widget id goes stale (Turnstile logs
  // "Cannot find Widget" when resetCaptcha tries to reset it), and
  // captchaToken can never be set again - permanently stuck on "Please
  // complete the verification below." Re-running this whenever `step`
  // returns to "form" renders a fresh widget into the fresh container.
  useEffect(() => {
    if (step !== "form") return;
    if (!turnstileScriptLoaded || !TURNSTILE_SITE_KEY || !turnstileContainerRef.current) return;
    if (!window.turnstile) return;
    turnstileWidgetIdRef.current = window.turnstile.render(turnstileContainerRef.current, {
      sitekey: TURNSTILE_SITE_KEY,
      callback: (token) => {
        setCaptchaToken(token);
        setCaptchaError(null);
      },
      "error-callback": () => setCaptchaToken(null),
      "expired-callback": () => setCaptchaToken(null),
    });
  }, [turnstileScriptLoaded, step]);

  function set(field: Field, value: string) {
    setForm((prev) => {
      const next = { ...prev, [field]: value };
      if (field === "businessName" && !subdomainTouched) {
        next.subdomain = slugify(value);
      }
      return next;
    });
    setErrors((prev) => ({ ...prev, [field]: undefined }));
  }

  function validate() {
    const next: Partial<Record<Field, string>> = {};
    if (!form.businessName.trim()) next.businessName = "Business name is required.";
    if (!form.subdomain.trim()) {
      next.subdomain = "Subdomain is required.";
    } else if (!/^[a-z0-9-]+$/.test(form.subdomain)) {
      next.subdomain = "Use lowercase letters, numbers and hyphens only.";
    }
    if (!form.ownerName.trim()) next.ownerName = "Your name is required.";
    if (!form.email.trim()) {
      next.email = "Email is required.";
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) {
      next.email = "Enter a valid email address.";
    }
    if (!form.password) {
      next.password = "Password is required.";
    } else if (form.password.length < 8) {
      next.password = "Use at least 8 characters.";
    }
    if (form.confirmPassword !== form.password) {
      next.confirmPassword = "Passwords do not match.";
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  function resetCaptcha() {
    // Turnstile tokens are single-use - after any failed submit, the token
    // must be cleared so the next attempt can't silently resubmit a spent
    // one. Every caller of this immediately calls setStep("form") right
    // after, which fully remounts the container div - the effect above
    // renders a genuinely fresh widget into it, so there's no stale widget
    // id left here to explicitly .reset() (that used to target an
    // already-orphaned widget from the unmounted container and log a
    // harmless-but-confusing "Cannot find Widget" warning).
    setCaptchaToken(null);
  }

  // Section 6.1: no longer creates the account directly - just validates and
  // moves to the trial-vs-full-access choice screen. The account isn't
  // actually created until handleChoice fires below.
  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setCaptchaError(null);
    if (!validate()) return;
    if (TURNSTILE_SITE_KEY && !captchaToken) {
      setCaptchaError("Please complete the verification below.");
      return;
    }
    setStep("choice");
  }

  async function handleChoice(signupType: SignupType) {
    setIsSubmitting(true);
    setFormError(null);
    try {
      const res = await fetch(`${API_URL}/auth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessName: form.businessName.trim(),
          subdomain: form.subdomain.trim(),
          ownerName: form.ownerName.trim(),
          email: form.email.trim(),
          password: form.password,
          currency,
          signupType,
          ...(captchaToken && { captchaToken }),
        }),
      });
      const data = await res.json().catch(() => null);

      if (!res.ok) {
        const message: string = data?.message ?? "Could not complete registration.";
        resetCaptcha();
        // Back to the form so the field-level errors below have somewhere to attach to.
        setStep("form");
        // Surface the two conflicts the API can return against the field they belong to.
        if (/subdomain/i.test(message)) setErrors((p) => ({ ...p, subdomain: message }));
        else if (/email/i.test(message)) setErrors((p) => ({ ...p, email: message }));
        else setFormError(message);
        return;
      }

      setRegistered({ businessName: form.businessName.trim(), signupType });
      setStep("done");
    } catch {
      resetCaptcha();
      setStep("form");
      // MED-02: don't leak infra detail (port number) in production.
      setFormError(
        process.env.NODE_ENV === "production"
          ? "Service unavailable, please try again."
          : "Could not reach the server. Is the API running on port 3000?",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  if (step === "choice") {
    return (
      <div className="flex flex-1 items-center justify-center bg-light-grey px-4 py-10">
        <div className="card w-full max-w-lg p-8">
          <div className="mb-6 text-center">
            <h1 className="text-2xl font-semibold text-navy">How would you like to get started?</h1>
            <p className="mt-1 text-sm text-muted-text">
              <span className="font-medium text-dark-text">{form.businessName.trim()}</span>. Pick
              one, you can change your mind later.
            </p>
          </div>

          {formError && (
            <p className="banner-error mb-4">
              <AlertCircle className="h-4 w-4 shrink-0" />
              {formError}
            </p>
          )}

          <div className="flex flex-col gap-3">
            <button
              type="button"
              onClick={() => handleChoice("TRIAL")}
              disabled={isSubmitting}
              className="flex flex-col items-start gap-1 rounded-lg border-2 border-teal bg-teal/5 p-4 text-left transition-colors duration-150 hover:bg-teal/10 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <span className="flex items-center gap-2 text-base font-semibold text-navy">
                <Rocket className="h-4 w-4 text-teal" />
                Start 30-day free trial
                <span className="badge-success !py-0.5 text-xs">Recommended</span>
              </span>
              <span className="text-sm text-muted-text">
                Instant access, no waiting, no approval. Explore the full system right away.
              </span>
            </button>

            <button
              type="button"
              onClick={() => handleChoice("FULL_ACCESS")}
              disabled={isSubmitting}
              className="flex flex-col items-start gap-1 rounded-lg border border-zinc-200 p-4 text-left transition-colors duration-150 hover:bg-light-grey disabled:cursor-not-allowed disabled:opacity-50"
            >
              <span className="flex items-center gap-2 text-base font-semibold text-navy">
                <ShieldCheck className="h-4 w-4 text-muted-text" />
                Request full access
              </span>
              <span className="text-sm text-muted-text">
                For businesses ready to go live now. An administrator reviews and approves your
                account before it&apos;s active.
              </span>
            </button>
          </div>

          {isSubmitting && (
            <p className="mt-4 flex items-center justify-center gap-2 text-sm text-muted-text">
              <Loader2 className="h-4 w-4 animate-spin" />
              Setting up your account...
            </p>
          )}

          <button
            type="button"
            onClick={() => setStep("form")}
            disabled={isSubmitting}
            className="mt-5 flex w-full items-center justify-center gap-1.5 text-sm text-muted-text transition-colors duration-150 hover:text-teal disabled:cursor-not-allowed disabled:opacity-50"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to edit details
          </button>
        </div>
      </div>
    );
  }

  if (step === "done" && registered) {
    const isTrial = registered.signupType === "TRIAL";
    return (
      <div className="flex flex-1 items-center justify-center bg-light-grey px-4 py-10">
        <div className="card w-full max-w-md p-8 text-center">
          <div className="mb-4 flex justify-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-success-bg">
              <CheckCircle2 className="h-7 w-7 text-success" />
            </div>
          </div>
          {isTrial ? (
            <>
              <h1 className="text-2xl font-semibold text-navy">Your trial has started!</h1>
              <p className="mt-2 text-sm text-muted-text">
                <span className="font-medium text-dark-text">{registered.businessName}</span> is
                ready to go. You have full access for the next 30 days.
              </p>
              <div className="banner-success mt-5 text-left">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>Sign in with the password you just created to get going.</span>
              </div>
            </>
          ) : (
            <>
              <h1 className="text-2xl font-semibold text-navy">Registration received</h1>
              <p className="mt-2 text-sm text-muted-text">
                <span className="font-medium text-dark-text">{registered.businessName}</span> has
                been submitted and is awaiting approval.
              </p>
              <div className="banner-warning mt-5 text-left">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>
                  You won&apos;t be able to sign in until an administrator approves the account.
                  You&apos;ll be emailed once it&apos;s active.
                </span>
              </div>
            </>
          )}
          <Link href="/login" className="btn-primary mt-6 w-full">
            <ArrowLeft className="h-4 w-4" />
            Back to sign in
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-1 items-center justify-center bg-light-grey px-4 py-10">
      {TURNSTILE_SITE_KEY && (
        <Script
          src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
          strategy="afterInteractive"
          onLoad={() => setTurnstileScriptLoaded(true)}
        />
      )}
      <div className="card w-full max-w-lg p-8">
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-navy">
            <Store className="h-6 w-6 text-white" />
          </div>
          <h1 className="text-2xl font-semibold text-navy">Register your business</h1>
          <p className="mt-1 text-sm text-muted-text">
            Create a YourPOS account. Start your free trial instantly, or request full
            access to have it reviewed first.
          </p>
        </div>

        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
          <Field
            id="businessName"
            label="Business name"
            icon={<Building2 className="h-4 w-4" />}
            placeholder="Acme Hardware"
            value={form.businessName}
            error={errors.businessName}
            onChange={(v) => set("businessName", v)}
          />

          <div className="flex flex-col gap-1">
            <label htmlFor="subdomain" className="text-sm font-medium text-dark-text">
              Subdomain
            </label>
            <div className="relative">
              <Globe className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-text" />
              <input
                id="subdomain"
                value={form.subdomain}
                onChange={(e) => {
                  setSubdomainTouched(true);
                  set("subdomain", e.target.value.toLowerCase());
                }}
                className="input w-full pl-9 pr-28"
                placeholder="acmehardware"
              />
              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-text">
                .yourpos.com
              </span>
            </div>
            {errors.subdomain ? (
              <FieldError>{errors.subdomain}</FieldError>
            ) : (
              <p className="text-xs text-muted-text">
                Lowercase letters, numbers and hyphens. Auto-filled from your business name.
              </p>
            )}
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="currency" className="text-sm font-medium text-dark-text">
              Currency
            </label>
            <div className="relative">
              <Coins className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-text" />
              <select
                id="currency"
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                disabled={currencies.length === 0}
                className="input w-full pl-9 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {currencies.length === 0 ? (
                  <option value="USD">Loading currencies...</option>
                ) : (
                  currencies.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.code} — {c.name}
                    </option>
                  ))
                )}
              </select>
            </div>
            <p className="text-xs text-muted-text">
              Every amount in your business will be shown in this currency.
            </p>
          </div>

          <Field
            id="ownerName"
            label="Your name"
            icon={<User className="h-4 w-4" />}
            placeholder="Jane Doe"
            value={form.ownerName}
            error={errors.ownerName}
            onChange={(v) => set("ownerName", v)}
          />

          <Field
            id="email"
            label="Email"
            type="email"
            autoComplete="email"
            icon={<Mail className="h-4 w-4" />}
            placeholder="you@business.com"
            value={form.email}
            error={errors.email}
            onChange={(v) => set("email", v)}
          />

          <div className="grid grid-cols-2 gap-4">
            <Field
              id="password"
              label="Password"
              type="password"
              autoComplete="new-password"
              icon={<Lock className="h-4 w-4" />}
              placeholder="••••••••"
              value={form.password}
              error={errors.password}
              onChange={(v) => set("password", v)}
            />
            <Field
              id="confirmPassword"
              label="Confirm password"
              type="password"
              autoComplete="new-password"
              icon={<Lock className="h-4 w-4" />}
              placeholder="••••••••"
              value={form.confirmPassword}
              error={errors.confirmPassword}
              onChange={(v) => set("confirmPassword", v)}
            />
          </div>

          {TURNSTILE_SITE_KEY && (
            <div className="flex flex-col gap-1">
              <div ref={turnstileContainerRef} />
              {captchaError && <FieldError>{captchaError}</FieldError>}
            </div>
          )}

          {formError && (
            <p className="banner-error">
              <AlertCircle className="h-4 w-4 shrink-0" />
              {formError}
            </p>
          )}

          <button type="submit" disabled={isSubmitting} className="btn-primary mt-2">
            {isSubmitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Creating account...
              </>
            ) : (
              "Create account"
            )}
          </button>

          <p className="text-center text-sm text-muted-text">
            Already have an account?{" "}
            <Link
              href="/login"
              className="font-medium text-teal transition-colors duration-150 hover:text-teal-dark"
            >
              Sign in
            </Link>
          </p>
        </form>
      </div>
    </div>
  );
}

function Field({
  id,
  label,
  icon,
  value,
  error,
  onChange,
  type = "text",
  placeholder,
  autoComplete,
}: {
  id: string;
  label: string;
  icon: React.ReactNode;
  value: string;
  error?: string;
  onChange: (value: string) => void;
  type?: string;
  placeholder?: string;
  autoComplete?: string;
}) {
  // Quick win: show/hide toggle on password fields so a mistyped password
  // isn't only discoverable after a failed submit.
  const [visible, setVisible] = useState(false);
  const isPassword = type === "password";
  const inputType = isPassword && visible ? "text" : type;

  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium text-dark-text">
        {label}
      </label>
      <div className="relative">
        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-text">
          {icon}
        </span>
        <input
          id={id}
          type={inputType}
          autoComplete={autoComplete}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className={`input w-full pl-9 ${isPassword ? "pr-10" : ""} ${error ? "border-error focus:border-error focus:ring-error/30" : ""}`}
        />
        {isPassword && (
          <button
            type="button"
            onClick={() => setVisible((v) => !v)}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-text transition-colors duration-150 hover:text-dark-text"
            aria-label={visible ? "Hide password" : "Show password"}
            tabIndex={-1}
          >
            {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        )}
      </div>
      {error && <FieldError>{error}</FieldError>}
    </div>
  );
}

function FieldError({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex items-center gap-1 text-xs text-error">
      <AlertCircle className="h-3 w-3 shrink-0" />
      {children}
    </p>
  );
}
