"use client";

import React, { useState, useEffect, useRef } from "react";
import { Search, Barcode, Grid, Tag } from "lucide-react";
import { Product, mockProducts } from "@/lib/mock-data/products";

interface ProductSearchProps {
  onAddProduct: (product: Product) => void;
}

const CATEGORIES = ["ALL", "Beverages", "Snacks", "Produce", "Bakery", "Dairy", "Household"];

export function ProductSearch({ onAddProduct }: ProductSearchProps) {
  const [query, setQuery] = useState("");
  const [activeCategory, setActiveCategory] = useState("ALL");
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

  // Filter products for the quick-select grid
  const gridProducts = activeCategory === "ALL"
    ? mockProducts
    : mockProducts.filter((p) => p.category === activeCategory);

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
    <div className="relative w-full flex flex-col space-y-5">
      {/* Search Input Bar */}
      <div className="relative group">
        <span className="absolute inset-y-0 left-0 flex items-center pl-4 text-muted-text group-focus-within:text-teal-accent transition-colors">
          <Search className="h-6 w-6" />
        </span>
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            if (e.target.value.trim() !== "") {
              setActiveCategory("ALL"); // Reset category when searching textually
            }
          }}
          onKeyDown={handleKeyDown}
          placeholder="Search product name or scan barcode..."
          className="w-full pl-12 pr-12 py-4 bg-white rounded-2xl border-2 border-teal-accent/10 focus:border-teal-accent focus:ring-4 focus:ring-teal-accent/10 text-lg font-medium text-dark-text placeholder:text-muted-text/80 transition-all duration-200 outline-none shadow-sm hover:border-teal-accent/20"
        />
        <span className="absolute inset-y-0 right-0 flex items-center pr-4 text-muted-text">
          <Barcode className="h-6 w-6" />
        </span>
      </div>

      {/* Modern Category Pills */}
      <div className="flex flex-col space-y-2">
        <div className="flex items-center space-x-1.5 text-navy font-bold text-xs uppercase tracking-wider select-none">
          <Tag className="h-3.5 w-3.5 text-teal-accent" />
          <span>Quick Categories</span>
        </div>
        <div className="flex space-x-2 overflow-x-auto pb-2 scrollbar-none select-none -mx-1 px-1">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => {
                setActiveCategory(cat);
                setQuery(""); // Clear textual search when active category changes
              }}
              className={`px-4 py-2 rounded-full text-xs font-bold whitespace-nowrap transition-all duration-150 active:scale-95 cursor-pointer border ${
                activeCategory === cat
                  ? "bg-teal-accent text-white shadow-md shadow-teal-accent/20 border-teal-accent"
                  : "bg-white text-muted-text border-gray-200 hover:border-teal-accent/30 hover:text-dark-text"
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {/* Grid view of items or search suggestions */}
      {query.trim() !== "" ? (
        /* Search Suggestions Dropdown list */
        suggestions.length > 0 && (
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
        )
      ) : (
        /* Grid of Quick Access Products */
        <div className="flex flex-col space-y-2 select-none">
          <div className="flex items-center space-x-1.5 text-navy font-bold text-xs uppercase tracking-wider">
            <Grid className="h-3.5 w-3.5 text-teal-accent" />
            <span>Product Grid</span>
          </div>
          <div className="grid grid-cols-2 gap-3 max-h-[360px] overflow-y-auto pr-1 pb-1">
            {gridProducts.map((product) => {
              const isLowStock = product.quantity > 0 && product.quantity <= 10;
              const isOutOfStock = product.quantity === 0;

              return (
                <button
                  key={product.id}
                  type="button"
                  onClick={() => handleSelectProduct(product)}
                  disabled={isOutOfStock}
                  className={`p-4 bg-white border border-gray-150 rounded-xl text-left transition-all duration-200 cursor-pointer flex flex-col justify-between h-28 hover:shadow-md hover:border-teal-accent/30 hover:scale-[1.02] active:scale-95 ${
                    isOutOfStock ? "opacity-50 border-gray-200 bg-gray-50/50 cursor-not-allowed" : ""
                  }`}
                >
                  <div className="space-y-1">
                    <span className="font-extrabold text-sm text-dark-text block line-clamp-2 leading-tight">
                      {product.name}
                    </span>
                    <span className="text-[10px] text-muted-text font-mono block">
                      {product.sku}
                    </span>
                  </div>
                  
                  <div className="flex justify-between items-end mt-2">
                    <span className="font-extrabold text-teal-accent text-base">
                      ${product.unitPrice.toFixed(2)}
                    </span>
                    
                    <span className={`text-[10px] font-bold ${
                      isOutOfStock ? "text-error-red" : isLowStock ? "text-warning-amber" : "text-success-green"
                    }`}>
                      {isOutOfStock ? "Out of stock" : isLowStock ? `Low (${product.quantity})` : `Qty: ${product.quantity}`}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
