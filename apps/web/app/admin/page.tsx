import React from "react";
import Link from "next/link";
import { 
  Building, 
  DollarSign, 
  TrendingUp, 
  Users, 
  ShoppingBag, 
  ArrowRight,
  GitMerge
} from "lucide-react";
import { Navbar } from "@/components/shared/Navbar";
import { Sidebar } from "@/components/shared/Sidebar";
import { mockOrders } from "@/lib/mock-data/orders";
import { SalesChart } from "@/components/dashboard/SalesChart";

export default function AdminDashboardPage() {
  // 1. Process sales totals and payment breakdowns across all branches
  let totalRevenue = 0;
  let cashTotal = 0;
  let cardTotal = 0;
  let bankTotal = 0;

  mockOrders.forEach((order) => {
    totalRevenue += order.totalAmount;
    if (order.paymentMethod === "CASH") cashTotal += order.totalAmount;
    if (order.paymentMethod === "CARD") cardTotal += order.totalAmount;
    if (order.paymentMethod === "BANK ACCOUNT") bankTotal += order.totalAmount;
  });

  // 2. Mock branch sales details (simulate since orders don't map to branch IDs explicitly in schema)
  const branchSummaries = [
    {
      id: "1",
      name: "Downtown Main Branch",
      todaySales: 27.10,
      transactions: 3,
      topProduct: "Bread 700g",
    },
    {
      id: "2",
      name: "Waterfront Branch",
      todaySales: 23.78,
      transactions: 2,
      topProduct: "Full Cream Milk 2L",
    },
    {
      id: "3",
      name: "Northside Mall Outlet",
      todaySales: 0.00,
      transactions: 0,
      topProduct: "N/A",
    }
  ];

  // Find best performing branch
  let bestBranch = "";
  let bestRevenue = 0;
  branchSummaries.forEach((s) => {
    if (s.todaySales > bestRevenue) {
      bestRevenue = s.todaySales;
      bestBranch = s.name;
    }
  });

  return (
    <div className="flex flex-col min-h-screen bg-light-grey">
      
      {/* Top Navbar */}
      <Navbar
        businessName="YourPOS Retail"
        userName="Muhammad Mohsin"
        role="Admin"
      />

      <div className="flex flex-1 pt-16">
        {/* Left Sidebar */}
        <Sidebar role="Admin" />

        {/* Main Content Area */}
        <div className="flex-1 md:pl-64 w-full">
          <main className="p-8 space-y-8 max-w-[1400px] mx-auto w-full">
          
          {/* Header row */}
          <div className="flex justify-between items-center select-none">
            <div>
              <h1 className="text-2xl font-extrabold text-navy tracking-tight flex items-center gap-2">
                <Building className="h-6 w-6 text-teal-accent" />
                Business Admin Dashboard
              </h1>
              <p className="text-xs text-muted-text">Enterprise Overview • Management and logistics controls</p>
            </div>
          </div>

          {/* Metrics Row (Total revenue and top branch) */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 select-none">
            
            {/* Total Revenue card */}
            <div className="bg-white p-6 rounded-2xl border border-teal-accent/10 border-t-[3px] border-t-success-green shadow-sm flex items-center space-x-5 relative overflow-hidden group hover:-translate-y-0.5 hover:shadow-md hover:border-teal-accent/20 transition-all duration-200">
              <div className="absolute right-0 bottom-0 translate-x-4 translate-y-4 opacity-5 group-hover:scale-110 transition-transform duration-300">
                <DollarSign className="h-32 w-32 text-navy" />
              </div>
              <div className="p-4 rounded-xl bg-success-green-bg text-success-green border border-success-green/10">
                <DollarSign className="h-8 w-8 animate-pulse" />
              </div>
              <div className="space-y-1">
                <span className="text-xs font-extrabold text-muted-text uppercase tracking-wider block">
                  Total Revenue Today
                </span>
                <h2 className="text-3xl font-extrabold text-navy leading-none">
                  ${totalRevenue.toFixed(2)}
                </h2>
              </div>
            </div>

            {/* Best performing branch */}
            <div className="bg-white p-6 rounded-2xl border border-teal-accent/10 border-t-[3px] border-t-teal-accent shadow-sm flex items-center space-x-5 relative overflow-hidden group hover:-translate-y-0.5 hover:shadow-md hover:border-teal-accent/20 transition-all duration-200">
              <div className="absolute right-0 bottom-0 translate-x-4 translate-y-4 opacity-5 group-hover:scale-110 transition-transform duration-300">
                <TrendingUp className="h-32 w-32 text-navy" />
              </div>
              <div className="p-4 rounded-xl bg-teal-accent/10 text-teal-accent border border-teal-accent/10">
                <TrendingUp className="h-8 w-8" />
              </div>
              <div className="space-y-1">
                <span className="text-xs font-extrabold text-muted-text uppercase tracking-wider block">
                  Top Branch Today
                </span>
                <h2 className="text-xl font-extrabold text-navy leading-tight">
                  {bestBranch || "No Sales Yet"}
                </h2>
                {bestRevenue > 0 && (
                  <span className="text-xs font-semibold text-teal-accent block">
                    Sales: ${bestRevenue.toFixed(2)}
                  </span>
                )}
              </div>
            </div>

          </div>

          {/* Business Trend SVG Chart */}
          <SalesChart />

          {/* Branch Table and Payment Breakdown Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-10 gap-6 select-none">
            
            {/* All branches summary table (col-span-6) */}
            <div className="lg:col-span-6 bg-white rounded-2xl border border-teal-accent/10 shadow-sm overflow-hidden flex flex-col justify-between">
              <div>
                <div className="p-6 border-b border-light-grey">
                  <h3 className="text-lg font-extrabold text-navy tracking-tight">Branches Performance</h3>
                  <p className="text-xs text-muted-text">Real-time collections overview by store branches</p>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-light-grey text-navy text-xs font-extrabold uppercase tracking-wider border-b border-gray-200">
                        <th className="px-6 py-4">Branch Name</th>
                        <th className="px-6 py-4 text-right">Sales Today</th>
                        <th className="px-6 py-4 text-center">Tx Count</th>
                        <th className="px-6 py-4">Top Product</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 text-sm">
                      {branchSummaries.map((b, idx) => (
                        <tr 
                          key={b.id} 
                          className={`hover:bg-teal-accent/5 transition-colors ${
                            idx % 2 === 0 ? "bg-white" : "bg-light-grey"
                          }`}
                        >
                          <td className="px-6 py-4 font-bold text-dark-text">{b.name}</td>
                          <td className="px-6 py-4 text-right font-extrabold text-navy">
                            ${b.todaySales.toFixed(2)}
                          </td>
                          <td className="px-6 py-4 text-center font-bold text-dark-text">{b.transactions}</td>
                          <td className="px-6 py-4 font-medium text-muted-text">{b.topProduct}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            {/* Payment breakdown across all branches (col-span-4) */}
            <div className="lg:col-span-4 bg-white p-6 rounded-2xl border border-teal-accent/10 shadow-sm space-y-4">
              <div className="border-b border-light-grey pb-3">
                <h3 className="text-lg font-extrabold text-navy tracking-tight">Enterprise Collections</h3>
                <p className="text-xs text-muted-text">Aggregated payment channel statistics</p>
              </div>
              <div className="space-y-4">
                {[
                  { name: "Cash Total", value: cashTotal, pct: totalRevenue > 0 ? (cashTotal / totalRevenue) * 100 : 0 },
                  { name: "Card Total", value: cardTotal, pct: totalRevenue > 0 ? (cardTotal / totalRevenue) * 100 : 0 },
                  { name: "Bank Account", value: bankTotal, pct: totalRevenue > 0 ? (bankTotal / totalRevenue) * 100 : 0 }
                ].map((item) => (
                  <div key={item.name} className="space-y-2">
                    <div className="flex justify-between text-sm">
                      <span className="font-bold text-dark-text">{item.name}</span>
                      <span className="font-extrabold text-navy">
                        ${item.value.toFixed(2)}{" "}
                        <span className="text-xs font-semibold text-muted-text pl-1">
                          ({item.pct.toFixed(0)}%)
                        </span>
                      </span>
                    </div>
                    <div className="w-full h-2 bg-light-grey rounded-full overflow-hidden">
                      <div
                        className="h-full bg-teal-accent rounded-full"
                        style={{ width: `${item.pct}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

          </div>

          {/* Quick Links Section */}
          <div className="bg-white p-6 rounded-2xl border border-teal-accent/10 shadow-sm space-y-4 select-none">
            <h3 className="text-base font-bold text-navy">Quick Access Shortcuts</h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <Link
                href="/admin/staff"
                className="flex items-center justify-between p-4 bg-light-grey hover:bg-teal-accent hover:text-white rounded-xl border border-gray-150 transition-all duration-200 group"
              >
                <div className="flex items-center space-x-3">
                  <Users className="h-5 w-5 text-teal-accent group-hover:text-white" />
                  <span className="font-bold text-sm">Manage Staff Members</span>
                </div>
                <ArrowRight className="h-4 w-4 text-muted-text group-hover:text-white" />
              </Link>

              <Link
                href="/admin/products"
                className="flex items-center justify-between p-4 bg-light-grey hover:bg-teal-accent hover:text-white rounded-xl border border-gray-150 transition-all duration-200 group"
              >
                <div className="flex items-center space-x-3">
                  <ShoppingBag className="h-5 w-5 text-teal-accent group-hover:text-white" />
                  <span className="font-bold text-sm">View Product Catalog</span>
                </div>
                <ArrowRight className="h-4 w-4 text-muted-text group-hover:text-white" />
              </Link>

              <Link
                href="/admin/branches"
                className="flex items-center justify-between p-4 bg-light-grey hover:bg-teal-accent hover:text-white rounded-xl border border-gray-150 transition-all duration-200 group"
              >
                <div className="flex items-center space-x-3">
                  <GitMerge className="h-5 w-5 text-teal-accent group-hover:text-white" />
                  <span className="font-bold text-sm">Manage Branches & Tills</span>
                </div>
                <ArrowRight className="h-4 w-4 text-muted-text group-hover:text-white" />
              </Link>
            </div>
          </div>

          </main>
        </div>
      </div>

    </div>
  );
}
