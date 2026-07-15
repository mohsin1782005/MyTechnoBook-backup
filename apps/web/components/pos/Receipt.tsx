"use client";

import React from "react";
import { Printer, RefreshCw, CheckCircle2 } from "lucide-react";
import { CartItemType } from "./CartItem";
import { PaymentMethodType } from "./PaymentButtons";

interface ReceiptProps {
  orderId: string;
  dateTime: string;
  items: CartItemType[];
  paymentMethod: PaymentMethodType;
  onNewSale: () => void;
}

export function Receipt({ orderId, dateTime, items, paymentMethod, onNewSale }: ReceiptProps) {
  const subtotal = items.reduce((acc, item) => acc + item.product.unitPrice * item.quantity, 0);
  const tax = subtotal * 0.1;
  const total = subtotal + tax;

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="flex flex-col space-y-6 select-none bg-white">
      
      {/* Checkmark Alert */}
      <div className="text-center space-y-2">
        <div className="inline-flex p-2 bg-success-green-bg text-success-green border border-success-green/20 rounded-full">
          <CheckCircle2 className="h-10 w-10" />
        </div>
        <h3 className="text-xl font-extrabold text-navy">Transaction Successful</h3>
        <p className="text-xs text-muted-text">Order has been processed and recorded.</p>
      </div>

      {/* Simulated Receipt Printer Slit and Paper */}
      <div className="relative overflow-hidden pt-3 pb-1 px-1">
        {/* Slit */}
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[95%] h-1.5 bg-navy/90 rounded-full z-15 shadow-inner" />
        
        {/* Receipt paper layout with print animation */}
        <div className="bg-light-grey/65 border border-gray-250 rounded-xl p-5 font-mono text-sm text-dark-text relative overflow-hidden animate-receipt-print shadow-lg border-t-0 rounded-t-none">
          
          {/* Decorative receipt zig-zag top edge (simulated by layout) */}
          <div className="text-center border-b border-dashed border-gray-300 pb-4">
            <h2 className="font-extrabold text-base tracking-widest text-navy">YourPOS RETAIL</h2>
            <p className="text-xs text-muted-text mt-1">Downtown Main Branch</p>
            <p className="text-xs text-muted-text">Tel: +1 (555) 019-2831</p>
          </div>

          <div className="py-4 space-y-1.5 border-b border-dashed border-gray-300 text-xs">
            <div className="flex justify-between">
              <span>ORDER ID:</span>
              <span className="font-bold">{orderId}</span>
            </div>
            <div className="flex justify-between">
              <span>DATE:</span>
              <span>{new Date(dateTime).toLocaleString()}</span>
            </div>
            <div className="flex justify-between">
              <span>CASHIER:</span>
              <span className="font-bold">Mohsin</span>
            </div>
            <div className="flex justify-between">
              <span>PAY METHOD:</span>
              <span className="font-bold">{paymentMethod}</span>
            </div>
          </div>

          {/* Receipt items list */}
          <div className="py-4 border-b border-dashed border-gray-300 space-y-3 max-h-48 overflow-y-auto">
            {items.map((item) => (
              <div key={item.product.id} className="flex justify-between items-start text-xs">
                <div className="flex-1 pr-4">
                  <div className="font-bold">{item.product.name}</div>
                  <div className="text-muted-text mt-0.5">
                    {item.quantity} x ${item.product.unitPrice.toFixed(2)}
                  </div>
                </div>
                <span className="font-bold">
                  ${(item.product.unitPrice * item.quantity).toFixed(2)}
                </span>
              </div>
            ))}
          </div>

          {/* Total details */}
          <div className="pt-4 space-y-2 text-xs">
            <div className="flex justify-between text-muted-text">
              <span>Subtotal</span>
              <span>${subtotal.toFixed(2)}</span>
            </div>
            <div className="flex justify-between text-muted-text">
              <span>Tax (10%)</span>
              <span>${tax.toFixed(2)}</span>
            </div>
            <div className="flex justify-between text-sm font-extrabold text-navy border-t border-dashed border-gray-300 pt-3">
              <span>TOTAL PAID</span>
              <span>${total.toFixed(2)}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Buttons */}
      <div className="grid grid-cols-2 gap-3 pt-2">
        <button
          onClick={handlePrint}
          className="flex items-center justify-center space-x-2 py-3 px-4 bg-navy hover:bg-navy/90 text-white font-bold text-sm rounded-lg border border-navy transition-all duration-200 cursor-pointer"
        >
          <Printer className="h-4 w-4" />
          <span>Print Receipt</span>
        </button>

        <button
          onClick={onNewSale}
          className="flex items-center justify-center space-x-2 py-3 px-4 bg-teal-accent hover:bg-teal-accent/90 text-white font-bold text-sm rounded-lg border border-teal-accent transition-all duration-200 cursor-pointer"
        >
          <RefreshCw className="h-4 w-4" />
          <span>New Sale</span>
        </button>
      </div>

    </div>
  );
}
