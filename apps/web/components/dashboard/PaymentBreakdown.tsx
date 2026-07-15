"use client";

import React from "react";
import { Banknote, CreditCard, Landmark } from "lucide-react";

interface PaymentBreakdownProps {
  cashTotal: number;
  cardTotal: number;
  bankTotal: number;
}

export function PaymentBreakdown({ cashTotal, cardTotal, bankTotal }: PaymentBreakdownProps) {
  const total = cashTotal + cardTotal + bankTotal;
  const getPercentage = (value: number) => {
    if (total === 0) return 0;
    return (value / total) * 100;
  };

  const paymentTypes = [
    { name: "Cash Sales", value: cashTotal, icon: Banknote, color: "text-success-green bg-success-green-bg", barColor: "bg-success-green" },
    { name: "Card Sales", value: cardTotal, icon: CreditCard, color: "text-teal-accent bg-teal-accent/10", barColor: "bg-teal-accent" },
    { name: "Bank Account", value: bankTotal, icon: Landmark, color: "text-navy bg-navy/10", barColor: "bg-navy" },
  ];

  return (
    <div className="bg-white p-6 rounded-2xl border border-teal-accent/10 shadow-sm space-y-5 select-none">
      
      {/* Title */}
      <div className="border-b border-light-grey pb-3">
        <h3 className="text-lg font-extrabold text-navy tracking-tight">Payment Method Breakdown</h3>
        <p className="text-xs text-muted-text">Daily collection summaries by transaction types</p>
      </div>

      {/* Rows */}
      <div className="space-y-4">
        {paymentTypes.map((pt) => {
          const Icon = pt.icon;
          const percentage = getPercentage(pt.value);

          return (
            <div key={pt.name} className="space-y-2">
              <div className="flex items-center justify-between text-sm">
                <div className="flex items-center space-x-2.5">
                  <div className={`p-1.5 rounded-lg ${pt.color}`}>
                    <Icon className="h-4 w-4" />
                  </div>
                  <span className="font-bold text-dark-text">{pt.name}</span>
                </div>
                <span className="font-extrabold text-navy">
                  ${pt.value.toFixed(2)}{" "}
                  <span className="text-xs font-semibold text-muted-text pl-1">
                    ({percentage.toFixed(0)}%)
                  </span>
                </span>
              </div>
              
              {/* Progress indicator bar */}
              <div className="w-full h-2 bg-light-grey rounded-full overflow-hidden">
                <div
                  className={`h-full ${pt.barColor} rounded-full transition-all duration-500`}
                  style={{ width: `${percentage}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>

    </div>
  );
}
