"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { Eye, EyeOff, Lock, Mail, Store } from "lucide-react";
import { LoadingSpinner } from "@/components/shared/LoadingSpinner";

interface LoginFormInputs {
  email: string;
  password: string;
}

export default function LoginPage() {
  const router = useRouter();
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors },
  } = useForm<LoginFormInputs>();

  const onSubmit = async (data: LoginFormInputs) => {
    setLoading(true);
    setErrorMsg(null);

    // Simulate network latency
    await new Promise((resolve) => setTimeout(resolve, 1000));

    const email = data.email.toLowerCase().trim();

    if (email === "cashier@yourpos.com") {
      router.push("/pos");
    } else if (email === "manager@yourpos.com") {
      router.push("/dashboard");
    } else if (email === "admin@yourpos.com") {
      router.push("/admin");
    } else if (email === "superadmin@yourpos.com") {
      router.push("/super-admin");
    } else if (email === "pending@yourpos.com") {
      router.push("/pending");
    } else if (email === "suspended@yourpos.com") {
      router.push("/suspended");
    } else {
      setErrorMsg("Invalid email or password");
      setLoading(false);
    }
  };

  const prefill = (email: string) => {
    setValue("email", email);
    setValue("password", "password123");
    setErrorMsg(null);
  };

  return (
    <div className="flex-1 flex flex-col items-center justify-center p-6 bg-light-grey min-h-screen">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-xl border border-teal-accent/10 overflow-hidden">
        
        {/* Title/Branding Header */}
        <div className="p-8 text-center bg-navy text-white">
          <div className="inline-flex p-3 rounded-full bg-teal-accent/20 border border-teal-accent/30 mb-3">
            <Store className="h-8 w-8 text-teal-accent" />
          </div>
          <h1 className="text-3xl font-extrabold tracking-wider">YourPOS</h1>
          <p className="text-sm text-gray-300 mt-2">Sign in to your register dashboard</p>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit(onSubmit)} className="p-8 space-y-6">
          
          {/* Email input field */}
          <div className="space-y-1">
            <label className="text-sm font-semibold text-dark-text block">
              Email Address
            </label>
            <div className="relative">
              <span className="absolute inset-y-0 left-0 flex items-center pl-3">
                <Mail className="h-5 w-5 text-muted-text" />
              </span>
              <input
                type="email"
                placeholder="Enter your email"
                className={`w-full pl-10 pr-4 py-3 bg-light-grey rounded-lg border focus:outline-none transition-all duration-200 ${
                  errors.email || errorMsg
                    ? "border-error-red focus:border-error-red focus:ring-1 focus:ring-error-red"
                    : "border-gray-200 focus:border-teal-accent focus:ring-1 focus:ring-teal-accent"
                }`}
                {...register("email", { required: true })}
              />
            </div>
            {errors.email && (
              <span className="text-xs text-error-red font-medium">Email is required</span>
            )}
          </div>

          {/* Password input field */}
          <div className="space-y-1">
            <label className="text-sm font-semibold text-dark-text block">
              Password
            </label>
            <div className="relative">
              <span className="absolute inset-y-0 left-0 flex items-center pl-3">
                <Lock className="h-5 w-5 text-muted-text" />
              </span>
              <input
                type={showPassword ? "text" : "password"}
                placeholder="Enter your password"
                className={`w-full pl-10 pr-10 py-3 bg-light-grey rounded-lg border focus:outline-none transition-all duration-200 ${
                  errors.password || errorMsg
                    ? "border-error-red focus:border-error-red focus:ring-1 focus:ring-error-red"
                    : "border-gray-200 focus:border-teal-accent focus:ring-1 focus:ring-teal-accent"
                }`}
                {...register("password", { required: true })}
              />
              <button
                type="button"
                className="absolute inset-y-0 right-0 flex items-center pr-3 text-muted-text hover:text-dark-text"
                onClick={() => setShowPassword(!showPassword)}
              >
                {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
              </button>
            </div>
            {errors.password && (
              <span className="text-xs text-error-red font-medium">Password is required</span>
            )}
          </div>

          {/* Error message area */}
          {errorMsg && (
            <div className="p-3 bg-error-red-bg border border-error-red/20 text-error-red text-sm font-medium rounded-lg text-center">
              {errorMsg}
            </div>
          )}

          {/* Login button */}
          <button
            type="submit"
            disabled={loading}
            className={`w-full py-3 px-4 bg-teal-accent hover:bg-teal-accent/90 text-white font-semibold rounded-lg shadow-md transition-all duration-200 flex justify-center items-center ${
              loading ? "opacity-50 cursor-not-allowed" : "cursor-pointer"
            }`}
          >
            {loading ? <LoadingSpinner size="sm" light /> : "Sign In"}
          </button>

          {/* Forgot password link */}
          <div className="text-center">
            <button
              type="button"
              onClick={() => router.push("/forgot-password")}
              className="text-xs font-semibold text-teal-accent hover:underline hover:text-teal-accent/80 transition-colors"
            >
              Forgot your password?
            </button>
          </div>
        </form>

        {/* Demo Fast Logins Panel */}
        <div className="p-6 bg-light-grey border-t border-gray-200">
          <div className="text-xs font-bold text-navy uppercase tracking-wider mb-3 text-center">
            Demo Quick Access
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <button
              onClick={() => prefill("cashier@yourpos.com")}
              className="px-3 py-2 bg-white rounded border border-gray-200 hover:border-teal-accent font-semibold transition-colors"
            >
              Cashier POS
            </button>
            <button
              onClick={() => prefill("manager@yourpos.com")}
              className="px-3 py-2 bg-white rounded border border-gray-200 hover:border-teal-accent font-semibold transition-colors"
            >
              Manager Dashboard
            </button>
            <button
              onClick={() => prefill("admin@yourpos.com")}
              className="px-3 py-2 bg-white rounded border border-gray-200 hover:border-teal-accent font-semibold transition-colors"
            >
              Business Admin
            </button>
            <button
              onClick={() => prefill("superadmin@yourpos.com")}
              className="px-3 py-2 bg-white rounded border border-gray-200 hover:border-teal-accent font-semibold transition-colors"
            >
              Super Admin
            </button>
            <button
              onClick={() => prefill("pending@yourpos.com")}
              className="px-3 py-2 bg-white rounded border border-gray-200 hover:border-teal-accent font-semibold transition-colors text-warning-amber"
            >
              Pending User
            </button>
            <button
              onClick={() => prefill("suspended@yourpos.com")}
              className="px-3 py-2 bg-white rounded border border-gray-200 hover:border-teal-accent font-semibold transition-colors text-error-red"
            >
              Suspended User
            </button>
          </div>
        </div>

      </div>
    </div>
  );
}
