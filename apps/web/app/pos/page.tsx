"use client";

import React, { useState } from "react";
import { Navbar } from "@/components/shared/Navbar";
import { ProductSearch } from "@/components/pos/ProductSearch";
import { Cart } from "@/components/pos/Cart";
import { CartItemType } from "@/components/pos/CartItem";
import { PaymentButtons, PaymentMethodType } from "@/components/pos/PaymentButtons";
import { Receipt } from "@/components/pos/Receipt";
import { Modal } from "@/components/shared/Modal";
import { Product } from "@/lib/mock-data/products";

export default function PosPage() {
  const [cartItems, setCartItems] = useState<CartItemType[]>([]);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodType | null>(null);
  const [loading, setLoading] = useState(false);
  const [showReceipt, setShowReceipt] = useState(false);
  const [receiptDetails, setReceiptDetails] = useState<{
    orderId: string;
    dateTime: string;
  } | null>(null);

  // Add product to cart
  const handleAddProduct = (product: Product) => {
    setCartItems((prevItems) => {
      const existing = prevItems.find((item) => item.product.id === product.id);
      if (existing) {
        // Enforce stock level limit
        if (existing.quantity >= product.quantity) {
          // Alert user or play failure tone in a real system (we just block it here)
          alert(`Cannot add more. Only ${product.quantity} items available in stock.`);
          return prevItems;
        }
        return prevItems.map((item) =>
          item.product.id === product.id
            ? { ...item, quantity: item.quantity + 1 }
            : item
        );
      }
      return [...prevItems, { product, quantity: 1 }];
    });
  };

  // Update product quantity in cart
  const handleUpdateQuantity = (productId: string, newQty: number) => {
    if (newQty <= 0) {
      handleRemoveItem(productId);
      return;
    }

    setCartItems((prevItems) =>
      prevItems.map((item) => {
        if (item.product.id === productId) {
          // Enforce stock limit
          if (newQty > item.product.quantity) {
            alert(`Cannot update quantity. Only ${item.product.quantity} items in stock.`);
            return item;
          }
          return { ...item, quantity: newQty };
        }
        return item;
      })
    );
  };

  // Remove product from cart
  const handleRemoveItem = (productId: string) => {
    setCartItems((prevItems) => prevItems.filter((item) => item.product.id !== productId));
  };

  // Handle Payment Method Selection
  const handleSelectPaymentMethod = (method: PaymentMethodType) => {
    setPaymentMethod(method);
  };

  // Complete checkout process
  const handleCompleteSale = async () => {
    if (cartItems.length === 0 || !paymentMethod) return;

    setLoading(true);

    // Simulate database and payment network response delay
    await new Promise((resolve) => setTimeout(resolve, 1500));

    const generatedOrderId = "ORD-" + Math.floor(100000 + Math.random() * 900000);
    const orderTime = new Date().toISOString();

    setReceiptDetails({
      orderId: generatedOrderId,
      dateTime: orderTime,
    });

    setLoading(false);
    setShowReceipt(true);
  };

  // Reset checkout interface for a new sale
  const handleNewSale = () => {
    setCartItems([]);
    setPaymentMethod(null);
    setShowReceipt(false);
    setReceiptDetails(null);
  };

  return (
    <div className="flex-1 flex flex-col min-h-screen bg-light-grey">
      
      {/* Top Navbar */}
      <Navbar
        businessName="YourPOS Retail"
        userName="Sarah Connor"
        role="Cashier"
        branchName="Downtown Main Branch"
      />

      {/* Main Grid Layout (Left 40% / Right 60%) */}
      <main className="flex-1 max-w-[1600px] w-full mx-auto px-6 pt-24 pb-6 grid grid-cols-1 lg:grid-cols-10 gap-6">
        
        {/* Left Column: Product Scanning/Searching (40% width) */}
        <section className="lg:col-span-4 flex flex-col space-y-6 bg-white p-6 rounded-2xl border border-teal-accent/10 shadow-sm h-full animate-slide-up">
          <div className="space-y-1">
            <h2 className="text-xl font-extrabold text-navy tracking-tight">Barcode Scanner</h2>
            <p className="text-xs text-muted-text">Type search criteria or enter barcodes to scan items directly.</p>
          </div>
          
          <ProductSearch onAddProduct={handleAddProduct} />

          {/* Guidelines info card inside the left panel */}
          <div className="flex-1 flex flex-col justify-end">
            <div className="bg-warning-amber-bg border border-warning-amber/10 rounded-xl p-4 text-xs text-warning-amber-text space-y-2 select-none">
              <span className="font-extrabold block">Scanner Guidelines:</span>
              <ul className="list-disc pl-4 space-y-1">
                <li>Type product barcode (e.g. <code>6001069402261</code>) and hit Enter to auto-add.</li>
                <li>Verify stock limits before completing transaction.</li>
                <li>Print receipt immediately after payment succeeds.</li>
              </ul>
            </div>
          </div>
        </section>

        {/* Right Column: Checkout list & Payments (60% width) */}
        <section className="lg:col-span-6 flex flex-col space-y-6 animate-slide-up">
          
          {/* Cart items list */}
          <div className="flex-1">
            <Cart
              items={cartItems}
              onUpdateQuantity={handleUpdateQuantity}
              onRemoveItem={handleRemoveItem}
            />
          </div>

          {/* Payment controls */}
          <div className="bg-white p-6 rounded-2xl border border-teal-accent/10 shadow-sm space-y-4">
            <h3 className="text-base font-bold text-navy select-none">Select Payment Method</h3>
            <PaymentButtons
              selectedMethod={paymentMethod}
              onSelectMethod={handleSelectPaymentMethod}
              onCompleteSale={handleCompleteSale}
              isDisabled={cartItems.length === 0 || !paymentMethod}
              isLoading={loading}
            />
          </div>
        </section>

      </main>

      {/* Checkout Receipt Modal Popup */}
      <Modal isOpen={showReceipt} hideCloseButton title="Checkout Receipt">
        {receiptDetails && (
          <Receipt
            orderId={receiptDetails.orderId}
            dateTime={receiptDetails.dateTime}
            items={cartItems}
            paymentMethod={paymentMethod!}
            onNewSale={handleNewSale}
          />
        )}
      </Modal>

    </div>
  );
}
