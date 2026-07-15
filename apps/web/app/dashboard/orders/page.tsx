"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, FileSpreadsheet, Eye, EyeOff, FileText } from "lucide-react";
import { Navbar } from "@/components/shared/Navbar";
import { Sidebar } from "@/components/shared/Sidebar";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { mockOrders } from "@/lib/mock-data/orders";

export default function OrdersHistoryPage() {
  const router = useRouter();

  // Filters State
  const [fromDate, setFromDate] = useState(() => {
    // Defaults to today
    const today = new Date();
    return today.toISOString().split("T")[0];
  });
  const [toDate, setToDate] = useState(() => {
    const today = new Date();
    return today.toISOString().split("T")[0];
  });
  const [paymentFilter, setPaymentFilter] = useState<string>("ALL");

  // Track expanded order row details by Order ID
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);

  const toggleRow = (orderId: string) => {
    setExpandedOrderId((prev) => (prev === orderId ? null : orderId));
  };

  // Filter orders by date range and payment method
  const filteredOrders = mockOrders.filter((order) => {
    // Convert order timestamp to local date string (YYYY-MM-DD)
    const orderDateStr = order.dateTime.split("T")[0];

    const matchesDate = orderDateStr >= fromDate && orderDateStr <= toDate;
    const matchesPayment =
      paymentFilter === "ALL" || order.paymentMethod === paymentFilter;

    return matchesDate && matchesPayment;
  });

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
          {/* Header Row */}
          <div className="flex items-center space-x-3 select-none">
            <button
              onClick={() => router.push("/dashboard")}
              className="p-2 bg-white rounded-lg hover:bg-gray-155 border border-gray-200 transition-colors cursor-pointer"
              title="Return to Dashboard"
            >
              <ArrowLeft className="h-5 w-5 text-dark-text" />
            </button>
            <div>
              <h1 className="text-2xl font-extrabold text-navy tracking-tight">Orders History</h1>
              <p className="text-xs text-muted-text">Browse and audit previous store orders</p>
            </div>
          </div>

          {/* Filters Panel */}
          <div className="bg-white p-5 rounded-2xl border border-teal-accent/10 shadow-sm grid grid-cols-1 sm:grid-cols-3 gap-4 select-none">
            {/* From Date Picker */}
            <div className="space-y-1">
              <label className="text-xs font-bold text-dark-text block">From Date</label>
              <div className="relative">
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="w-full p-2.5 bg-light-grey rounded-lg border border-gray-200 text-sm font-medium focus:outline-none focus:border-teal-accent"
                />
              </div>
            </div>

            {/* To Date Picker */}
            <div className="space-y-1">
              <label className="text-xs font-bold text-dark-text block">To Date</label>
              <div className="relative">
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="w-full p-2.5 bg-light-grey rounded-lg border border-gray-200 text-sm font-medium focus:outline-none focus:border-teal-accent"
                />
              </div>
            </div>

            {/* Payment Method Selector */}
            <div className="space-y-1">
              <label className="text-xs font-bold text-dark-text block">Payment Method</label>
              <select
                value={paymentFilter}
                onChange={(e) => setPaymentFilter(e.target.value)}
                className="w-full p-2.5 bg-light-grey rounded-lg border border-gray-200 text-sm font-medium focus:outline-none focus:border-teal-accent"
              >
                <option value="ALL">All Methods</option>
                <option value="CASH">Cash</option>
                <option value="CARD">Card</option>
                <option value="BANK ACCOUNT">Bank Account</option>
              </select>
            </div>
          </div>

          {/* Orders History Table */}
          <div className="bg-white rounded-2xl border border-teal-accent/10 shadow-sm overflow-hidden select-none">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-light-grey text-navy text-xs font-extrabold uppercase tracking-wider border-b border-gray-200">
                    <th className="px-6 py-4">Order ID</th>
                    <th className="px-6 py-4">Date & Time</th>
                    <th className="px-6 py-4">Cashier</th>
                    <th className="px-6 py-4 text-center">Items Count</th>
                    <th className="px-6 py-4 text-center">Payment Method</th>
                    <th className="px-6 py-4 text-right">Total Amount</th>
                    <th className="px-6 py-4 text-center">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 text-sm">
                  {filteredOrders.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="text-center py-12 text-muted-text font-semibold">
                        <div className="flex flex-col items-center justify-center space-y-2">
                          <FileText className="h-10 w-10 text-teal-accent/30 stroke-[1.5]" />
                          <span>No orders found for this period</span>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    filteredOrders.map((order, idx) => {
                      const isExpanded = expandedOrderId === order.id;
                      const isEven = idx % 2 === 0;

                      return (
                        <React.Fragment key={order.id}>
                          <tr
                            className={`transition-colors hover:bg-teal-accent/5 ${
                              isEven ? "bg-white" : "bg-light-grey"
                            }`}
                          >
                            <td className="px-6 py-4 font-bold text-dark-text">{order.id}</td>
                            <td className="px-6 py-4 font-medium text-dark-text">
                              {new Date(order.dateTime).toLocaleString()}
                            </td>
                            <td className="px-6 py-4 font-medium text-dark-text">{order.cashierName}</td>
                            <td className="px-6 py-4 text-center font-bold text-dark-text">
                              {order.itemsCount}
                            </td>
                            <td className="px-6 py-4 text-center font-bold">
                              <StatusBadge
                                status={
                                  order.paymentMethod === "CASH"
                                    ? "ACTIVE"
                                    : order.paymentMethod === "CARD"
                                    ? "PENDING"
                                    : "ACTIVE"
                                }
                              />
                            </td>
                            <td className="px-6 py-4 text-right font-extrabold text-navy">
                              ${order.totalAmount.toFixed(2)}
                            </td>
                            <td className="px-6 py-4 text-center">
                              <button
                                onClick={() => toggleRow(order.id)}
                                className="inline-flex items-center space-x-1 px-3 py-1.5 bg-white hover:bg-teal-accent hover:text-white border border-teal-accent/20 text-teal-accent font-bold text-xs rounded-lg transition-colors cursor-pointer"
                              >
                                {isExpanded ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                                <span>{isExpanded ? "Hide" : "Details"}</span>
                              </button>
                            </td>
                          </tr>

                          {/* Expanded Order Items Row */}
                          {isExpanded && (
                            <tr className="bg-light-grey/40">
                              <td colSpan={7} className="px-8 py-4 border-t border-b border-dashed border-gray-200">
                                <div className="space-y-3 font-mono text-xs max-w-2xl bg-white border border-gray-150 rounded-xl p-4 shadow-sm">
                                  <div className="font-extrabold text-navy border-b border-dashed border-gray-250 pb-2 uppercase tracking-wide">
                                    Invoice Breakdown ({order.id})
                                  </div>
                                  <div className="space-y-2">
                                    {order.items.map((item) => (
                                      <div
                                        key={item.productId}
                                        className="flex justify-between items-center text-dark-text"
                                      >
                                        <div className="flex-1 pr-4">
                                          <div className="font-bold">{item.productName}</div>
                                          <div className="text-muted-text mt-0.5">
                                            {item.quantity} x ${item.unitPrice.toFixed(2)}
                                          </div>
                                        </div>
                                        <span className="font-bold">
                                          ${item.subtotal.toFixed(2)}
                                        </span>
                                      </div>
                                    ))}
                                  </div>
                                  <div className="flex justify-between border-t border-dashed border-gray-250 pt-2 font-extrabold text-navy text-sm">
                                    <span>TOTAL</span>
                                    <span>${order.totalAmount.toFixed(2)}</span>
                                  </div>
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Export Footnote */}
          <div className="text-center py-4 border-t border-gray-250 select-none">
            <span className="text-xs font-semibold text-muted-text flex items-center justify-center space-x-1">
              <FileSpreadsheet className="h-4 w-4 text-muted-text" />
              <span>Contact admin to export reports</span>
            </span>
          </div>
          </main>
        </div>
      </div>
    </div>
  );
}
