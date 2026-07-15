"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Package } from "lucide-react";
import { Navbar } from "@/components/shared/Navbar";
import { Sidebar } from "@/components/shared/Sidebar";
import { PinModal } from "@/components/stock/PinModal";
import { StockTable } from "@/components/stock/StockTable";
import { AdjustmentForm } from "@/components/stock/AdjustmentForm";
import { TransferForm } from "@/components/stock/TransferForm";
import { Product, mockProducts } from "@/lib/mock-data/products";

export default function StockPage() {
  const router = useRouter();
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [products, setProducts] = useState<Product[]>(mockProducts);

  const handlePinSuccess = () => {
    setIsAuthenticated(true);
  };

  const handleAdjustStock = (productId: string, quantityChange: number) => {
    setProducts((prevProducts) =>
      prevProducts.map((p) =>
        p.id === productId
          ? { ...p, quantity: Math.max(0, p.quantity + quantityChange) }
          : p
      )
    );
  };

  const handleTransferStock = (productId: string, quantityChange: number) => {
    // For transfer, we just deduct it from current stock representing outward shipment
    setProducts((prevProducts) =>
      prevProducts.map((p) =>
        p.id === productId
          ? { ...p, quantity: Math.max(0, p.quantity - quantityChange) }
          : p
      )
    );
  };

  if (!isAuthenticated) {
    return <PinModal onSuccess={handlePinSuccess} />;
  }

  return (
    <div className="flex flex-col min-h-screen bg-light-grey">
      
      {/* Top Navbar */}
      <Navbar
        businessName="YourPOS Retail"
        userName="John Doe"
        role="Manager"
        branchName="Downtown Main Branch"
      />

      <div className="flex flex-1 pt-16">
        {/* Left Sidebar */}
        <Sidebar role="Manager" />

        {/* Main Content Area */}
        <div className="flex-1 md:pl-64 w-full">
          <main className="p-8 space-y-8 max-w-[1400px] mx-auto w-full">
          
          {/* Header row */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 select-none">
            <div className="flex items-center space-x-3">
              <button
                onClick={() => router.push("/dashboard")}
                className="p-2 bg-white rounded-lg hover:bg-gray-100 border border-gray-200 transition-colors cursor-pointer"
                title="Return to Dashboard"
              >
                <ArrowLeft className="h-5 w-5 text-dark-text" />
              </button>
              <div>
                <h1 className="text-2xl font-extrabold text-navy tracking-tight flex items-center gap-2">
                  <Package className="h-6 w-6 text-teal-accent" />
                  Stock Management
                </h1>
                <p className="text-xs text-muted-text">Downtown Main Branch • Live inventory tracking</p>
              </div>
            </div>
          </div>

          {/* Main Stock Levels Table */}
          <StockTable products={products} />

          {/* Logistics Forms */}
          <div className="grid grid-cols-1 gap-6">
            <AdjustmentForm products={products} onAdjust={handleAdjustStock} />
            <TransferForm products={products} onTransfer={handleTransferStock} />
          </div>

          </main>
        </div>
      </div>

    </div>
  );
}
