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
    <div className="flex flex-col h-full bg-white rounded-2xl overflow-hidden border border-teal-accent/10 shadow-lg shadow-navy/5">
      
      {/* Header */}
      <div className="bg-navy px-6 py-5 flex items-center justify-between text-white relative overflow-hidden select-none">
        <div className="absolute top-0 left-0 right-0 h-[2px] bg-gradient-to-r from-teal-accent via-teal-400 to-teal-accent" />
        <div className="flex items-center space-x-2.5">
          <ShoppingCart className="h-5 w-5 text-teal-accent animate-pulse" />
          <span className="font-extrabold tracking-tight text-base">Checkout Register</span>
        </div>
        <span className="text-xs px-2.5 py-1 bg-white/10 rounded-full font-bold border border-white/5">
          {items.length} {items.length === 1 ? "Item" : "Items"}
        </span>
      </div>

      {/* Items List (Scrollable) */}
      <div className="flex-1 overflow-y-auto p-5 space-y-3.5 min-h-[340px] bg-light-grey/40">
        {items.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center p-8 space-y-3 text-muted-text select-none animate-fade-in">
            <div className="p-4 bg-teal-accent/10 rounded-full border border-teal-accent/10">
              <ShoppingCart className="h-12 w-12 text-teal-accent stroke-[1.5]" />
            </div>
            <p className="font-extrabold text-lg text-navy">No items in register</p>
            <p className="text-xs max-w-[240px] leading-relaxed">Select products from the quick category grid or enter/scan barcodes to begin checkout.</p>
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
      <div className="bg-gradient-to-t from-gray-50/50 to-white border-t border-gray-150 p-6 space-y-4 shadow-[0_-4px_12px_rgba(0,0,0,0.01)]">
        <div className="space-y-2.5 select-none">
          <div className="flex justify-between text-xs font-bold text-muted-text uppercase tracking-wider">
            <span>Subtotal</span>
            <span className="font-extrabold text-navy">${subtotal.toFixed(2)}</span>
          </div>
          <div className="flex justify-between text-xs font-bold text-muted-text uppercase tracking-wider">
            <span>Sales Tax (10%)</span>
            <span className="font-extrabold text-navy">${tax.toFixed(2)}</span>
          </div>
        </div>

        <div className="border-t border-gray-200/80 pt-4 flex justify-between items-center select-none">
          <span className="text-xs font-extrabold text-navy uppercase tracking-wider">Total Amount</span>
          <span className="text-3xl font-extrabold text-navy tracking-tight">
            ${total.toFixed(2)}
          </span>
        </div>
      </div>
      
    </div>
  );
}
