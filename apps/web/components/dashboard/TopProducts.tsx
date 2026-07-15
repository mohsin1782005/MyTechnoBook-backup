"use client";

import React from "react";
import { TrendingUp } from "lucide-react";

export interface TopProductItem {
  id: string;
  name: string;
  quantitySold: number;
  revenue: number;
}

interface TopProductsProps {
  topProducts: TopProductItem[];
}

export function TopProducts({ topProducts }: TopProductsProps) {
  return (
    <div className="bg-white rounded-2xl border border-teal-accent/10 shadow-sm overflow-hidden select-none flex flex-col h-full">
      
      {/* Header */}
      <div className="p-6 border-b border-light-grey bg-white flex items-center space-x-2">
        <TrendingUp className="h-5 w-5 text-teal-accent" />
        <div>
          <h3 className="text-lg font-extrabold text-navy tracking-tight">Top Selling Today</h3>
          <p className="text-xs text-muted-text">Best performing items by revenue generated</p>
        </div>
      </div>

      {/* Table */}
      <div className="flex-1 overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-light-grey text-navy text-xs font-extrabold uppercase tracking-wider border-b border-gray-200">
              <th className="px-6 py-4">Product Name</th>
              <th className="px-6 py-4 text-right">Units Sold</th>
              <th className="px-6 py-4 text-right">Revenue</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 text-sm">
            {topProducts.length === 0 ? (
              <tr>
                <td colSpan={3} className="text-center py-8 text-muted-text font-medium">
                  No sales recorded today yet.
                </td>
              </tr>
            ) : (
              topProducts.map((p, idx) => {
                const isEven = idx % 2 === 0;

                return (
                  <tr 
                    key={p.id} 
                    className={`hover:bg-teal-accent/5 transition-colors ${
                      isEven ? "bg-white" : "bg-light-grey"
                    }`}
                  >
                    <td className="px-6 py-4 font-bold text-dark-text">{p.name}</td>
                    <td className="px-6 py-4 text-right font-semibold text-dark-text">
                      {p.quantitySold}
                    </td>
                    <td className="px-6 py-4 text-right font-extrabold text-navy">
                      ${p.revenue.toFixed(2)}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

    </div>
  );
}
