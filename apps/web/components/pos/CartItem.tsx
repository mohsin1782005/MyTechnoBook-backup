"use client";

import React from "react";
import { Plus, Minus, Trash2 } from "lucide-react";
import { Product } from "@/lib/mock-data/products";

export interface CartItemType {
  product: Product;
  quantity: number;
}

interface CartItemProps {
  item: CartItemType;
  onUpdateQuantity: (productId: string, newQty: number) => void;
  onRemoveItem: (productId: string) => void;
}

export function CartItem({ item, onUpdateQuantity, onRemoveItem }: CartItemProps) {
  const { product, quantity } = item;
  const lineTotal = product.unitPrice * quantity;

  return (
    <div className="flex items-center justify-between p-4 bg-white border border-gray-100 rounded-xl shadow-sm hover:border-teal-accent/20 transition-all select-none">
      {/* Product Information */}
      <div className="flex-1 min-w-0 pr-4">
        <h4 className="font-bold text-dark-text text-base truncate">{product.name}</h4>
        <div className="flex items-center space-x-3 mt-1 text-xs text-muted-text">
          <span>SKU: {product.sku}</span>
          <span>•</span>
          <span>Unit: ${product.unitPrice.toFixed(2)}</span>
        </div>
      </div>

      {/* Quantity controls and calculations */}
      <div className="flex items-center space-x-6">
        
        {/* Quantity buttons */}
        <div className="flex items-center border border-gray-200 rounded-lg overflow-hidden bg-light-grey">
          <button
            onClick={() => onUpdateQuantity(product.id, quantity - 1)}
            className="p-2.5 hover:bg-gray-200 text-dark-text transition-colors outline-none focus:outline-none"
            aria-label="Decrease quantity"
          >
            <Minus className="h-4 w-4" />
          </button>
          
          <span className="w-10 text-center font-extrabold text-dark-text text-base">
            {quantity}
          </span>
          
          <button
            onClick={() => onUpdateQuantity(product.id, quantity + 1)}
            disabled={quantity >= product.quantity}
            className="p-2.5 hover:bg-gray-200 text-dark-text disabled:opacity-30 transition-colors outline-none focus:outline-none"
            aria-label="Increase quantity"
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>

        {/* Line Total */}
        <div className="w-20 text-right font-extrabold text-navy text-lg">
          ${lineTotal.toFixed(2)}
        </div>

        {/* Remove button */}
        <button
          onClick={() => onRemoveItem(product.id)}
          className="p-2 text-muted-text hover:text-error-red hover:bg-error-red-bg rounded-lg transition-colors outline-none focus:outline-none"
          title="Remove item"
        >
          <Trash2 className="h-5 w-5" />
        </button>

      </div>
    </div>
  );
}
