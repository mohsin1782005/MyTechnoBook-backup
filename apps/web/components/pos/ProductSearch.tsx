"use client";

import React, { useState, useEffect, useRef } from "react";
import { Search, Barcode } from "lucide-react";
import { Product, mockProducts } from "@/lib/mock-data/products";

interface ProductSearchProps {
  onAddProduct: (product: Product) => void;
}

export function ProductSearch({ onAddProduct }: ProductSearchProps) {
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  // Auto-focus input on mount
  useEffect(() => {
    if (inputRef.current) {
      inputRef.current.focus();
    }
  }, []);

  // Filter products based on search query dynamically
  const suggestions = query.trim() === ""
    ? []
    : mockProducts.filter(
        (p) =>
          p.name.toLowerCase().includes(query.toLowerCase()) ||
          p.barcode.includes(query) ||
          p.sku.toLowerCase().includes(query.toLowerCase())
      );

  // Handle Enter key for exact barcode match scanning
  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && suggestions.length > 0) {
      // If there is an exact barcode match, select it
      const exactMatch = suggestions.find(
        (p) => p.barcode === query.trim() || p.sku.toLowerCase() === query.trim().toLowerCase()
      );
      if (exactMatch) {
        onAddProduct(exactMatch);
        setQuery("");
      } else {
        // Otherwise add the first suggestion
        onAddProduct(suggestions[0]);
        setQuery("");
      }
    }
  };

  const handleSelectProduct = (product: Product) => {
    onAddProduct(product);
    setQuery("");
    // Re-focus search bar
    if (inputRef.current) {
      inputRef.current.focus();
    }
  };

  return (
    <div className="relative w-full flex flex-col space-y-4">
      {/* Search Input Bar */}
      <div className="relative">
        <span className="absolute inset-y-0 left-0 flex items-center pl-4 text-muted-text">
          <Search className="h-6 w-6 text-teal-accent" />
        </span>
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Search product name or scan barcode..."
          className="w-full pl-12 pr-12 py-4 bg-white rounded-xl border-2 border-teal-accent/20 focus:border-teal-accent focus:ring-2 focus:ring-teal-accent/20 text-lg font-medium text-dark-text placeholder:text-muted-text transition-all duration-200 outline-none shadow-sm"
        />
        <span className="absolute inset-y-0 right-0 flex items-center pr-4 text-muted-text">
          <Barcode className="h-6 w-6" />
        </span>
      </div>

      {/* Search Results Dropdown */}
      {suggestions.length > 0 && (
        <div className="absolute top-16 left-0 right-0 max-h-80 overflow-y-auto bg-white border border-gray-200 rounded-xl shadow-2xl z-20 divide-y divide-gray-100 animate-scale-up origin-top">
          {suggestions.map((product) => {
            const isLowStock = product.quantity > 0 && product.quantity <= 10;
            const isOutOfStock = product.quantity === 0;

            return (
              <button
                key={product.id}
                onClick={() => handleSelectProduct(product)}
                disabled={isOutOfStock}
                className="w-full text-left px-5 py-4 hover:bg-light-grey flex items-center justify-between transition-all duration-150 ease-out hover:pl-7 group disabled:opacity-50 disabled:hover:bg-transparent cursor-pointer"
              >
                <div>
                  <div className="font-bold text-dark-text group-hover:text-teal-accent transition-colors text-base">
                    {product.name}
                  </div>
                  <div className="text-xs text-muted-text mt-1 flex items-center space-x-2">
                    <span>Barcode: {product.barcode}</span>
                    <span>•</span>
                    <span>SKU: {product.sku}</span>
                  </div>
                </div>
                <div className="flex items-center space-x-4">
                  <div className="text-right">
                    <div className="font-extrabold text-teal-accent text-lg">
                      ${product.unitPrice.toFixed(2)}
                    </div>
                    <div className={`text-xs font-semibold mt-0.5 ${
                      isOutOfStock ? "text-error-red" : isLowStock ? "text-warning-amber" : "text-success-green"
                    }`}>
                      {isOutOfStock ? "Out of Stock" : isLowStock ? `Low Stock (${product.quantity})` : `Stock: ${product.quantity}`}
                    </div>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
