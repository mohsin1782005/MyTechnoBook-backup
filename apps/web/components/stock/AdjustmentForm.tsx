"use client";

import React, { useState } from "react";
import { useForm } from "react-hook-form";
import { RefreshCw, CheckCircle2 } from "lucide-react";
import { Product } from "@/lib/mock-data/products";
import { LoadingSpinner } from "@/components/shared/LoadingSpinner";

interface AdjustmentFormProps {
  products: Product[];
  onAdjust: (productId: string, quantityChange: number) => void;
}

interface AdjustmentInputs {
  productId: string;
  quantityChange: number;
  reason: "Purchase" | "Return" | "Correction";
}

export function AdjustmentForm({ products, onAdjust }: AdjustmentFormProps) {
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<AdjustmentInputs>();

  const onSubmit = async (data: AdjustmentInputs) => {
    setLoading(true);
    setSuccess(false);

    // Simulate database write
    await new Promise((resolve) => setTimeout(resolve, 1000));

    // Convert quantityChange to a number
    const change = Number(data.quantityChange);
    onAdjust(data.productId, change);

    setLoading(false);
    setSuccess(true);
    reset();

    // Clear success message after 3 seconds
    setTimeout(() => setSuccess(false), 3000);
  };

  return (
    <div className="bg-white p-6 rounded-2xl border border-teal-accent/10 shadow-sm space-y-4 select-none">
      
      {/* Section Title */}
      <h3 className="text-lg font-extrabold text-navy tracking-tight border-b border-light-grey pb-3">
        Adjust Stock (Manual)
      </h3>

      {/* Success Notification */}
      {success && (
        <div className="flex items-center space-x-2 p-3 bg-success-green-bg border border-success-green/20 text-success-green text-xs font-semibold rounded-lg">
          <CheckCircle2 className="h-4 w-4" />
          <span>Stock level adjusted successfully!</span>
        </div>
      )}

      {/* Input Form */}
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          
          {/* Select Product Dropdown */}
          <div className="space-y-1">
            <label className="text-xs font-bold text-dark-text block">
              Select Product
            </label>
            <select
              className={`w-full p-2.5 bg-light-grey rounded-lg border text-sm font-medium focus:outline-none transition-colors ${
                errors.productId ? "border-error-red" : "border-gray-200 focus:border-teal-accent"
              }`}
              {...register("productId", { required: true })}
            >
              <option value="">-- Choose Product --</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.sku})
                </option>
              ))}
            </select>
            {errors.productId && (
              <span className="text-[10px] text-error-red font-medium">Select a product</span>
            )}
          </div>

          {/* Quantity Change field (+ or -) */}
          <div className="space-y-1">
            <label className="text-xs font-bold text-dark-text block">
              Quantity (+ or -)
            </label>
            <input
              type="number"
              placeholder="e.g. +10 or -5"
              className={`w-full p-2.5 bg-light-grey rounded-lg border text-sm font-medium focus:outline-none transition-colors ${
                errors.quantityChange ? "border-error-red" : "border-gray-200 focus:border-teal-accent"
              }`}
              {...register("quantityChange", { required: true, validate: (val) => Number(val) !== 0 })}
            />
            {errors.quantityChange && (
              <span className="text-[10px] text-error-red font-medium">Enter a non-zero adjustment</span>
            )}
          </div>

          {/* Reason Dropdown */}
          <div className="space-y-1">
            <label className="text-xs font-bold text-dark-text block">
              Adjustment Reason
            </label>
            <select
              className={`w-full p-2.5 bg-light-grey rounded-lg border text-sm font-medium focus:outline-none transition-colors ${
                errors.reason ? "border-error-red" : "border-gray-200 focus:border-teal-accent"
              }`}
              {...register("reason", { required: true })}
            >
              <option value="">-- Choose Reason --</option>
              <option value="Purchase">Stock Purchase (+)</option>
              <option value="Return">Customer Return (+)</option>
              <option value="Correction">Inventory Correction (+/-)</option>
            </select>
            {errors.reason && (
              <span className="text-[10px] text-error-red font-medium">Choose a reason</span>
            )}
          </div>

        </div>

        {/* Submit action */}
        <div className="flex justify-end pt-2">
          <button
            type="submit"
            disabled={loading}
            className="flex items-center space-x-2 py-2.5 px-6 bg-teal-accent hover:bg-teal-accent/90 disabled:opacity-50 text-white font-bold text-sm rounded-lg transition-colors cursor-pointer shadow"
          >
            {loading ? <LoadingSpinner size="sm" light /> : <RefreshCw className="h-4 w-4" />}
            <span>Adjust Stock</span>
          </button>
        </div>

      </form>
    </div>
  );
}
