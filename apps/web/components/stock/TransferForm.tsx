"use client";

import React, { useState } from "react";
import { useForm } from "react-hook-form";
import { Send, CheckCircle2 } from "lucide-react";
import { Product } from "@/lib/mock-data/products";
import { mockBranches } from "@/lib/mock-data/branches";
import { LoadingSpinner } from "@/components/shared/LoadingSpinner";

interface TransferFormProps {
  products: Product[];
  onTransfer: (productId: string, quantity: number) => void;
}

interface TransferInputs {
  fromBranchId: string;
  toBranchId: string;
  productId: string;
  quantity: number;
}

export function TransferForm({ products, onTransfer }: TransferFormProps) {
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<TransferInputs>();

  const onSubmit = async (data: TransferInputs) => {
    if (data.fromBranchId === data.toBranchId) {
      alert("Source and destination branches must be different!");
      return;
    }

    setLoading(true);
    setSuccess(false);

    // Simulate database write
    await new Promise((resolve) => setTimeout(resolve, 1000));

    onTransfer(data.productId, Number(data.quantity));

    setLoading(false);
    setSuccess(true);
    reset();

    // Clear success message
    setTimeout(() => setSuccess(false), 3000);
  };

  return (
    <div className="bg-white p-6 rounded-2xl border border-teal-accent/10 shadow-sm space-y-4 select-none">
      
      {/* Section Title */}
      <h3 className="text-lg font-extrabold text-navy tracking-tight border-b border-light-grey pb-3">
        Transfer Stock Between Branches
      </h3>

      {/* Success Notification */}
      {success && (
        <div className="flex items-center space-x-2 p-3 bg-success-green-bg border border-success-green/20 text-success-green text-xs font-semibold rounded-lg">
          <CheckCircle2 className="h-4 w-4" />
          <span>Stock transfer request submitted successfully!</span>
        </div>
      )}

      {/* Input Form */}
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          
          {/* From Branch Dropdown */}
          <div className="space-y-1">
            <label className="text-xs font-bold text-dark-text block">
              From Branch
            </label>
            <select
              className={`w-full p-2.5 bg-light-grey rounded-lg border text-sm font-medium focus:outline-none transition-colors ${
                errors.fromBranchId ? "border-error-red" : "border-gray-200 focus:border-teal-accent"
              }`}
              {...register("fromBranchId", { required: true })}
            >
              <option value="">-- Select Source --</option>
              {mockBranches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
            {errors.fromBranchId && (
              <span className="text-[10px] text-error-red font-medium">Select source branch</span>
            )}
          </div>

          {/* To Branch Dropdown */}
          <div className="space-y-1">
            <label className="text-xs font-bold text-dark-text block">
              To Branch
            </label>
            <select
              className={`w-full p-2.5 bg-light-grey rounded-lg border text-sm font-medium focus:outline-none transition-colors ${
                errors.toBranchId ? "border-error-red" : "border-gray-200 focus:border-teal-accent"
              }`}
              {...register("toBranchId", { required: true })}
            >
              <option value="">-- Select Destination --</option>
              {mockBranches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
            {errors.toBranchId && (
              <span className="text-[10px] text-error-red font-medium">Select destination branch</span>
            )}
          </div>

          {/* Product Dropdown */}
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

          {/* Quantity Field */}
          <div className="space-y-1">
            <label className="text-xs font-bold text-dark-text block">
              Transfer Quantity
            </label>
            <input
              type="number"
              placeholder="e.g. 15"
              className={`w-full p-2.5 bg-light-grey rounded-lg border text-sm font-medium focus:outline-none transition-colors ${
                errors.quantity ? "border-error-red" : "border-gray-200 focus:border-teal-accent"
              }`}
              {...register("quantity", { required: true, min: 1 })}
            />
            {errors.quantity && (
              <span className="text-[10px] text-error-red font-medium">Enter quantity (&gt; 0)</span>
            )}
          </div>

        </div>

        {/* Submit Action */}
        <div className="flex justify-end pt-2">
          <button
            type="submit"
            disabled={loading}
            className="flex items-center space-x-2 py-2.5 px-6 bg-teal-accent hover:bg-teal-accent/90 disabled:opacity-50 text-white font-bold text-sm rounded-lg transition-colors cursor-pointer shadow"
          >
            {loading ? <LoadingSpinner size="sm" light /> : <Send className="h-4 w-4" />}
            <span>Initiate Transfer</span>
          </button>
        </div>

      </form>
    </div>
  );
}
