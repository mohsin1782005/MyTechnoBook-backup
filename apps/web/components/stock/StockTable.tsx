"use client";

import React, { useState } from "react";
import { Search, AlertTriangle, Filter } from "lucide-react";
import { Product } from "@/lib/mock-data/products";
import { StatusBadge } from "@/components/shared/StatusBadge";

interface StockTableProps {
  products: Product[];
}

export function StockTable({ products }: StockTableProps) {
  const [searchTerm, setSearchTerm] = useState("");
  const [showLowStockOnly, setShowLowStockOnly] = useState(false);

  // Compute number of low stock/out of stock products (quantity <= 10)
  const lowStockProducts = products.filter((p) => p.quantity <= 10);
  const lowStockCount = lowStockProducts.length;

  // Filter products based on search query and low stock filter
  const filteredProducts = products.filter((product) => {
    const matchesSearch =
      product.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      product.sku.toLowerCase().includes(searchTerm.toLowerCase()) ||
      product.barcode.includes(searchTerm);

    const matchesLowStock = !showLowStockOnly || product.quantity <= 10;

    return matchesSearch && matchesLowStock;
  });

  const getStockStatus = (qty: number) => {
    if (qty === 0) return "OUT_OF_STOCK";
    if (qty <= 10) return "LOW_STOCK";
    return "IN_STOCK";
  };

  return (
    <div className="space-y-4 select-none">
      {/* Low Stock Warning Banner */}
      {lowStockCount > 0 && (
        <div
          onClick={() => setShowLowStockOnly(!showLowStockOnly)}
          className={`flex items-center justify-between p-4 rounded-xl border cursor-pointer transition-all duration-200 ${
            showLowStockOnly
              ? "bg-warning-amber text-white border-warning-amber shadow-md"
              : "bg-warning-amber-bg text-warning-amber-text border-warning-amber/20 hover:bg-warning-amber-bg/85"
          }`}
        >
          <div className="flex items-center space-x-3">
            <AlertTriangle className="h-5 w-5" />
            <span className="text-sm font-bold">
              {lowStockCount} products are running low on stock or out of stock!
            </span>
          </div>
          <span className="text-xs font-extrabold underline tracking-wider uppercase">
            {showLowStockOnly ? "Show All Products" : "Filter Low Stock Only"}
          </span>
        </div>
      )}

      {/* Search and Filters Controls */}
      <div className="flex flex-col sm:flex-row gap-4 justify-between items-center bg-white p-4 rounded-xl border border-teal-accent/10 shadow-sm">
        <div className="relative w-full sm:max-w-md">
          <span className="absolute inset-y-0 left-0 flex items-center pl-3">
            <Search className="h-5 w-5 text-muted-text" />
          </span>
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search stock by name, SKU or barcode..."
            className="w-full pl-10 pr-4 py-2.5 bg-light-grey rounded-lg border border-gray-200 focus:outline-none focus:border-teal-accent focus:ring-1 focus:ring-teal-accent text-sm font-medium text-dark-text placeholder:text-muted-text"
          />
        </div>

        <button
          onClick={() => setShowLowStockOnly(!showLowStockOnly)}
          className={`flex items-center space-x-2 px-4 py-2.5 rounded-lg border text-sm font-bold transition-all ${
            showLowStockOnly
              ? "bg-teal-accent text-white border-teal-accent"
              : "bg-white text-dark-text border-gray-200 hover:bg-light-grey"
          }`}
        >
          <Filter className="h-4 w-4" />
          <span>Low Stock Filter</span>
        </button>
      </div>

      {/* Stock Levels Table */}
      <div className="bg-white rounded-xl border border-teal-accent/10 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-navy text-white text-xs font-bold tracking-wider uppercase border-b border-teal-accent/10">
                <th className="px-6 py-4">Product Name</th>
                <th className="px-6 py-4">SKU</th>
                <th className="px-6 py-4">Barcode</th>
                <th className="px-6 py-4">Category</th>
                <th className="px-6 py-4 text-right">Current Stock</th>
                <th className="px-6 py-4 text-center">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 text-sm">
              {filteredProducts.length === 0 ? (
                <tr>
                  <td colSpan={6} className="text-center py-10 text-muted-text font-medium">
                    No products match the selected criteria.
                  </td>
                </tr>
              ) : (
                filteredProducts.map((product, idx) => {
                  const status = getStockStatus(product.quantity);
                  const isEven = idx % 2 === 0;

                  return (
                    <tr 
                      key={product.id} 
                      className={`transition-colors hover:bg-teal-accent/5 ${
                        isEven ? "bg-white" : "bg-light-grey"
                      }`}
                    >
                      <td className="px-6 py-4 font-bold text-dark-text">{product.name}</td>
                      <td className="px-6 py-4 font-mono text-xs text-muted-text">{product.sku}</td>
                      <td className="px-6 py-4 font-mono text-xs text-muted-text">{product.barcode}</td>
                      <td className="px-6 py-4 font-medium text-dark-text">{product.category}</td>
                      <td className="px-6 py-4 text-right font-extrabold text-navy">
                        {product.quantity}
                      </td>
                      <td className="px-6 py-4 text-center">
                        <StatusBadge
                          status={
                            status === "IN_STOCK"
                              ? "ACTIVE"
                              : status === "LOW_STOCK"
                              ? "PENDING"
                              : "SUSPENDED"
                          }
                        />
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

    </div>
  );
}
