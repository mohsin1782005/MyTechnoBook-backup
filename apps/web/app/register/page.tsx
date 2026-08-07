"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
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
} from "lucide-react";
import { getAllCurrencies, type CurrencyOption } from "@/lib/currency";

const API_URL = process.env.NEXT_PUBLIC_API_URL;

type Field = "businessName" | "subdomain" | "ownerName" | "email" | "password" | "confirmPassword";

/** Business name -> a safe subdomain suggestion the user can still edit. */
function slugify(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "")
    .slice(0, 40);
}

export default function RegisterPage() {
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
  const [registered, setRegistered] = useState<{ businessName: string } | null>(null);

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

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (!validate()) return;

    setIsSubmitting(true);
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
        }),
      });
      const data = await res.json().catch(() => null);

      if (!res.ok) {
        const message: string = data?.message ?? "Could not complete registration.";
        // Surface the two conflicts the API can return against the field they belong to.
        if (/subdomain/i.test(message)) setErrors((p) => ({ ...p, subdomain: message }));
        else if (/email/i.test(message)) setErrors((p) => ({ ...p, email: message }));
        else setFormError(message);
        return;
      }

      setRegistered({ businessName: form.businessName.trim() });
    } catch {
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

  if (registered) {
    return (
      <div className="flex flex-1 items-center justify-center bg-light-grey px-4 py-10">
        <div className="card w-full max-w-md p-8 text-center">
          <div className="mb-4 flex justify-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-success-bg">
              <CheckCircle2 className="h-7 w-7 text-success" />
            </div>
          </div>
          <h1 className="text-2xl font-semibold text-navy">Registration received</h1>
          <p className="mt-2 text-sm text-muted-text">
            <span className="font-medium text-dark-text">{registered.businessName}</span> has been
            submitted and is awaiting approval.
          </p>
          <div className="banner-warning mt-5 text-left">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>
              You won&apos;t be able to sign in until an administrator approves the account.
              You&apos;ll be emailed once it&apos;s active.
            </span>
          </div>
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
      <div className="card w-full max-w-lg p-8">
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-navy">
            <Store className="h-6 w-6 text-white" />
          </div>
          <h1 className="text-2xl font-semibold text-navy">Register your business</h1>
          <p className="mt-1 text-sm text-muted-text">
            Create a YourPOS account. Accounts are activated after approval.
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
