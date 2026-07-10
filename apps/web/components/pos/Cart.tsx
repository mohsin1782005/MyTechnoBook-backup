"use client";

import React from "react";
import { CartItem, CartItemType } from "./CartItem";
import { ShoppingCart } from "lucide-react";

interface CartProps {
  items: CartItemType[];
  onUpdateQuantity: (productId: string, newQty: number) => void;
  onRemoveItem: (productId: string) => void;
}

export function Cart({ items, onUpdateQuantity, onRemoveItem }: CartProps) {
  const subtotal = items.reduce((acc, item) => acc + item.product.unitPrice * item.quantity, 0);
  const tax = subtotal * 0.1; // 10% VAT
  const total = subtotal + tax;

  return (
    <div className="flex flex-col h-full bg-light-grey rounded-xl overflow-hidden border border-gray-200 shadow-inner">
      
      {/* Header */}
      <div className="bg-navy p-4 flex items-center space-x-2 text-white">
        <ShoppingCart className="h-5 w-5 text-teal-accent" />
        <span className="font-bold tracking-wide">Current Cart ({items.length})</span>
      </div>

      {/* Items List (Scrollable) */}
      <div className="flex-1 overflow-y-auto p-4 space-y-3 min-h-[300px]">
        {items.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center p-8 space-y-3 text-muted-text select-none">
            <ShoppingCart className="h-16 w-16 text-teal-accent/30 stroke-[1.5]" />
            <p className="font-semibold text-lg text-dark-text">No items in cart yet</p>
            <p className="text-sm max-w-[240px]">Search for products or scan a barcode on the left to start checking out.</p>
          </div>
        ) : (
          items.map((item) => (
            <CartItem
              key={item.product.id}
              item={item}
              onUpdateQuantity={onUpdateQuantity}
              onRemoveItem={onRemoveItem}
            />
          ))
        )}
      </div>

      {/* Pricing Summary */}
      <div className="bg-white border-t border-gray-200 p-6 space-y-4">
        <div className="space-y-2 select-none">
          <div className="flex justify-between text-sm text-muted-text">
            <span>Subtotal</span>
            <span className="font-semibold text-dark-text">${subtotal.toFixed(2)}</span>
          </div>
          <div className="flex justify-between text-sm text-muted-text">
            <span>Sales Tax (10%)</span>
            <span className="font-semibold text-dark-text">${tax.toFixed(2)}</span>
          </div>
        </div>

        <div className="border-t border-gray-100 pt-4 flex justify-between items-center select-none">
          <span className="text-base font-bold text-navy">Total Amount</span>
          <span className="text-3xl font-extrabold text-navy">
            ${total.toFixed(2)}
          </span>
        </div>
      </div>
      
    </div>
  );
}
