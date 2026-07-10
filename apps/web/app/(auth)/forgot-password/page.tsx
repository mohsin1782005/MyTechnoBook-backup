"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { ArrowLeft, CheckCircle, Mail, Store } from "lucide-react";
import { LoadingSpinner } from "@/components/shared/LoadingSpinner";

interface ForgotPasswordInputs {
  email: string;
}

export default function ForgotPasswordPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<ForgotPasswordInputs>();

  const onSubmit = async (_data: ForgotPasswordInputs) => {
    setLoading(true);

    // Simulate sending email reset link
    await new Promise((resolve) => setTimeout(resolve, 1500));

    setLoading(false);
    setSubmitted(true);
  };

  return (
    <div className="flex-1 flex flex-col items-center justify-center p-6 bg-light-grey min-h-screen">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-xl border border-teal-accent/10 overflow-hidden">
        
        {/* Top Navbar Header */}
        <div className="p-8 text-center bg-navy text-white relative">
          <button
            onClick={() => router.push("/login")}
            className="absolute left-6 top-8 text-gray-300 hover:text-white transition-colors duration-200 flex items-center space-x-1 text-sm font-semibold"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back</span>
          </button>
          <div className="inline-flex p-3 rounded-full bg-teal-accent/20 border border-teal-accent/30 mb-3">
            <Store className="h-8 w-8 text-teal-accent" />
          </div>
          <h1 className="text-2xl font-extrabold tracking-wider">Reset Your Password</h1>
          <p className="text-sm text-gray-300 mt-2">Enter your email and we will send you a reset link</p>
        </div>

        {/* Form Body or Success Message */}
        <div className="p-8">
          {submitted ? (
            <div className="space-y-6 text-center">
              <div className="inline-flex p-3 bg-success-green-bg border border-success-green/20 rounded-full text-success-green">
                <CheckCircle className="h-8 w-8" />
              </div>
              <div className="space-y-2">
                <h3 className="text-lg font-bold text-dark-text">Check your inbox</h3>
                <p className="text-sm text-muted-text">
                  We have sent a password reset link to your email address. Please follow the instructions to set a new password.
                </p>
              </div>
              
              <div className="pt-2">
                <button
                  onClick={() => router.push("/login")}
                  className="w-full py-3 px-4 bg-navy hover:bg-navy/90 text-white font-semibold rounded-lg shadow-md transition-all duration-200"
                >
                  Return to Sign In
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
              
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
                      errors.email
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

              {/* Submit button */}
              <button
                type="submit"
                disabled={loading}
                className={`w-full py-3 px-4 bg-teal-accent hover:bg-teal-accent/90 text-white font-semibold rounded-lg shadow-md transition-all duration-200 flex justify-center items-center ${
                  loading ? "opacity-50 cursor-not-allowed" : "cursor-pointer"
                }`}
              >
                {loading ? <LoadingSpinner size="sm" light /> : "Send Reset Link"}
              </button>

            </form>
          )}
        </div>

      </div>
    </div>
  );
}
