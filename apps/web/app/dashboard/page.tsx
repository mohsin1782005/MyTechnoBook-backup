"use client";

import React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { LayoutDashboard, AlertTriangle, ArrowRight } from "lucide-react";
import { Navbar } from "@/components/shared/Navbar";
import { Sidebar } from "@/components/shared/Sidebar";
import { SalesSummary } from "@/components/dashboard/SalesSummary";
import { PaymentBreakdown } from "@/components/dashboard/PaymentBreakdown";
import { TopProducts, TopProductItem } from "@/components/dashboard/TopProducts";
import { SalesChart } from "@/components/dashboard/SalesChart";
import { mockOrders } from "@/lib/mock-data/orders";
import { mockProducts } from "@/lib/mock-data/products";

export default function ManagerDashboardPage() {
  const router = useRouter();
  
  // Compute Dashboard state variables dynamically from mock data
  let totalSales = 0;
  let cashTotal = 0;
  let cardTotal = 0;
  let bankTotal = 0;

  const productSalesMap: Record<string, { name: string; qty: number; rev: number }> = {};

  mockOrders.forEach((order) => {
    totalSales += order.totalAmount;

    if (order.paymentMethod === "CASH") cashTotal += order.totalAmount;
    if (order.paymentMethod === "CARD") cardTotal += order.totalAmount;
    if (order.paymentMethod === "BANK ACCOUNT") bankTotal += order.totalAmount;

    // Accumulate product sales
    order.items.forEach((item) => {
      if (!productSalesMap[item.productId]) {
        productSalesMap[item.productId] = {
          name: item.productName,
          qty: 0,
          rev: 0,
        };
      }
      productSalesMap[item.productId].qty += item.quantity;
      productSalesMap[item.productId].rev += item.subtotal;
    });
  });

  const txCount = mockOrders.length;

  // Sort and slice top 5 products
  const topProducts: TopProductItem[] = Object.entries(productSalesMap)
    .map(([id, data]) => ({
      id,
      name: data.name,
      quantitySold: data.qty,
      revenue: data.rev,
    }))
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 5);

  // Filter low stock products (qty <= 10)
  const lowStockAlerts = mockProducts.filter((p) => p.quantity <= 10);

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
          
          {/* Header section */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 select-none">
            <div>
              <h1 className="text-2xl font-extrabold text-navy tracking-tight flex items-center gap-2">
                <LayoutDashboard className="h-6 w-6 text-teal-accent" />
                Manager Dashboard
              </h1>
              <p className="text-xs text-muted-text">Downtown Main Branch • Daily performance overview</p>
            </div>
            
            <Link
              href="/dashboard/orders"
              className="inline-flex items-center space-x-1 text-sm font-bold text-teal-accent hover:text-teal-accent/80 hover:underline"
            >
              <span>View Orders History</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>

          {/* Today's Metrics (Total Sales & Transaction Count) */}
          <SalesSummary totalSalesToday={totalSales} transactionsCount={txCount} />

          {/* Sales Trend SVG Chart */}
          <SalesChart />

          {/* Graphical Split layout */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <PaymentBreakdown
              cashTotal={cashTotal}
              cardTotal={cardTotal}
              bankTotal={bankTotal}
            />
            <TopProducts topProducts={topProducts} />
          </div>

          {/* Low Stock Alerts Section */}
          <div className="bg-white p-6 rounded-2xl border border-teal-accent/10 shadow-sm space-y-4 select-none">
            <div className="border-b border-light-grey pb-3 flex items-center space-x-2">
              <AlertTriangle className="h-5 w-5 text-warning-amber" />
              <div>
                <h3 className="text-lg font-extrabold text-navy tracking-tight">Low Stock Alerts</h3>
                <p className="text-xs text-muted-text">Products requiring immediate restocking</p>
              </div>
            </div>

            {lowStockAlerts.length === 0 ? (
              <div className="text-sm font-medium text-success-green bg-success-green-bg p-4 rounded-xl border border-success-green/20 text-center">
                All products are fully in stock!
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {lowStockAlerts.map((product) => (
                  <div
                    key={product.id}
                    className="flex justify-between items-center p-4 bg-light-grey border border-gray-150 rounded-xl hover:border-teal-accent/20 transition-all"
                  >
                    <div>
                      <span className="font-bold text-dark-text text-sm block">{product.name}</span>
                      <span className="text-[10px] text-muted-text mt-0.5 block font-mono">
                        SKU: {product.sku} | Qty: {product.quantity}
                      </span>
                    </div>
                    <button
                      onClick={() => router.push("/stock")}
                      className="px-3.5 py-1.5 bg-white hover:bg-teal-accent hover:text-white border border-teal-accent/20 text-teal-accent font-bold text-xs rounded-lg shadow-sm transition-all"
                    >
                      Restock
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Date range reports footnote */}
          <div className="text-center py-4 border-t border-gray-250 select-none">
            <span className="text-xs font-semibold text-muted-text">
              Showing data for today. Go to{" "}
              <Link href="/dashboard/orders" className="text-teal-accent font-bold hover:underline">
                Orders History
              </Link>{" "}
              for date range reports.
            </span>
          </div>

          </main>
        </div>
      </div>

    </div>
  );
}
