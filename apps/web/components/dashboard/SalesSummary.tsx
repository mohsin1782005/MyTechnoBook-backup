"use client";

import React from "react";
import { DollarSign, ShoppingBag } from "lucide-react";

interface SalesSummaryProps {
  totalSalesToday: number;
  transactionsCount: number;
}

export function SalesSummary({ totalSalesToday, transactionsCount }: SalesSummaryProps) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 select-none">
      
      {/* Today's Sales Card */}
      <div className="bg-white p-6 rounded-2xl border border-teal-accent/10 border-t-[3px] border-t-success-green shadow-sm flex items-center space-x-5 relative overflow-hidden group hover:-translate-y-0.5 hover:shadow-md hover:border-teal-accent/20 transition-all duration-200 select-none">
        <div className="absolute right-0 bottom-0 translate-x-4 translate-y-4 opacity-5 group-hover:scale-110 transition-transform duration-300">
          <DollarSign className="h-32 w-32 text-navy" />
        </div>
        <div className="p-4 rounded-xl bg-success-green-bg text-success-green border border-success-green/10">
          <DollarSign className="h-8 w-8 animate-pulse" />
        </div>
        <div className="space-y-1">
          <span className="text-xs font-extrabold text-muted-text uppercase tracking-wider block">
            {"Today's Sales"}
          </span>
          <h2 className="text-3xl font-extrabold text-navy leading-none">
            ${totalSalesToday.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </h2>
        </div>
      </div>

      {/* Transactions Today Card */}
      <div className="bg-white p-6 rounded-2xl border border-teal-accent/10 border-t-[3px] border-t-teal-accent shadow-sm flex items-center space-x-5 relative overflow-hidden group hover:-translate-y-0.5 hover:shadow-md hover:border-teal-accent/20 transition-all duration-200 select-none">
        <div className="absolute right-0 bottom-0 translate-x-4 translate-y-4 opacity-5 group-hover:scale-110 transition-transform duration-300">
          <ShoppingBag className="h-32 w-32 text-navy" />
        </div>
        <div className="p-4 rounded-xl bg-teal-accent/10 text-teal-accent border border-teal-accent/10">
          <ShoppingBag className="h-8 w-8" />
        </div>
        <div className="space-y-1">
          <span className="text-xs font-extrabold text-muted-text uppercase tracking-wider block">
            Transactions Today
          </span>
          <h2 className="text-3xl font-extrabold text-navy leading-none">
            {transactionsCount}
          </h2>
        </div>
      </div>

    </div>
  );
}
