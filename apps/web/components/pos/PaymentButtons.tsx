"use client";

import React from "react";
import { Banknote, CreditCard, Landmark } from "lucide-react";
import { LoadingSpinner } from "@/components/shared/LoadingSpinner";

export type PaymentMethodType = "CASH" | "CARD" | "BANK ACCOUNT";

interface PaymentButtonsProps {
  selectedMethod: PaymentMethodType | null;
  onSelectMethod: (method: PaymentMethodType) => void;
  onCompleteSale: () => void;
  isDisabled: boolean;
  isLoading: boolean;
}

export function PaymentButtons({
  selectedMethod,
  onSelectMethod,
  onCompleteSale,
  isDisabled,
  isLoading,
}: PaymentButtonsProps) {
  const methods = [
    { type: "CASH" as const, label: "CASH", icon: Banknote },
    { type: "CARD" as const, label: "CARD", icon: CreditCard },
    { type: "BANK ACCOUNT" as const, label: "BANK ACCOUNT", icon: Landmark },
  ];

  return (
    <div className="space-y-4 select-none">
      <div className="grid grid-cols-3 gap-3">
        {methods.map((m) => {
          const Icon = m.icon;
          const isActive = selectedMethod === m.type;

          return (
            <button
              key={m.type}
              type="button"
              onClick={() => onSelectMethod(m.type)}
              className={`flex flex-col items-center justify-center py-5 px-3 rounded-xl border-2 font-bold tracking-wide transition-all duration-200 ease-out cursor-pointer active:scale-[0.96] ${
                isActive
                  ? "border-teal-accent bg-teal-accent text-white shadow-md scale-[1.02]"
                  : "border-gray-200 bg-white text-dark-text hover:border-teal-accent/50 hover:bg-light-grey hover:scale-[1.01]"
              }`}
            >
              <Icon className={`h-7 w-7 mb-2 ${isActive ? "text-white" : "text-teal-accent"}`} />
              <span className="text-sm font-extrabold">{m.label}</span>
            </button>
          );
        })}
      </div>

      <button
        type="button"
        onClick={onCompleteSale}
        disabled={isDisabled || isLoading}
        className={`w-full py-4 px-6 text-white text-lg font-extrabold tracking-wide rounded-xl shadow-lg transition-all duration-200 ease-out flex items-center justify-center space-x-2 active:scale-[0.99] ${
          isDisabled || isLoading
            ? "bg-gray-300 border-gray-300 cursor-not-allowed opacity-60"
            : "bg-success-green border border-success-green hover:bg-success-green/95 hover:scale-[1.01] cursor-pointer hover:shadow-xl"
        }`}
      >
        {isLoading ? <LoadingSpinner size="sm" light /> : <span>Complete Sale</span>}
      </button>
    </div>
  );
}
