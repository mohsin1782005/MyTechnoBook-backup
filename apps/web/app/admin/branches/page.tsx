"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { 
  ArrowLeft, 
  ChevronDown, 
  ChevronUp, 
  Info, 
  Laptop 
} from "lucide-react";
import { Navbar } from "@/components/shared/Navbar";
import { Sidebar } from "@/components/shared/Sidebar";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { mockBranches } from "@/lib/mock-data/branches";

export default function BranchesAndTillsPage() {
  const router = useRouter();

  const branches = mockBranches;
  const [expandedBranchId, setExpandedBranchId] = useState<string | null>(null);

  const toggleBranch = (branchId: string) => {
    setExpandedBranchId((prev) => (prev === branchId ? null : branchId));
  };

  // Compute total branches and tills counts
  const totalBranches = branches.length;
  const totalTills = branches.reduce((sum, b) => sum + b.tills.length, 0);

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
          
          {/* Header Row */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 select-none">
            <div className="flex items-center space-x-3">
              <button
                onClick={() => router.push("/admin")}
                className="p-2 bg-white rounded-lg hover:bg-gray-100 border border-gray-200 transition-colors cursor-pointer"
                title="Return to Admin Dashboard"
              >
                <ArrowLeft className="h-5 w-5 text-dark-text" />
              </button>
              <div>
                <h1 className="text-2xl font-extrabold text-navy tracking-tight">Branches & Tills</h1>
                <p className="text-xs text-muted-text">Overview of physical register counters</p>
              </div>
            </div>

            {/* Total counts summary badge */}
            <div className="bg-navy text-white text-xs font-bold px-4 py-2 rounded-xl flex items-center space-x-3 shadow border border-teal-accent/20">
              <span>Total Store Locations: {totalBranches}</span>
              <span className="h-3 w-px bg-white/30" />
              <span>Active Registers: {totalTills}</span>
            </div>
          </div>

          {/* Branches Expandable Grid Card Listing */}
          <div className="space-y-4 select-none">
            {branches.map((branch) => {
              const isExpanded = expandedBranchId === branch.id;

              return (
                <div 
                  key={branch.id}
                  className="bg-white rounded-2xl border border-teal-accent/10 shadow-sm overflow-hidden transition-all duration-200"
                >
                  {/* Branch Row Header Info */}
                  <div 
                    onClick={() => toggleBranch(branch.id)}
                    className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 cursor-pointer hover:bg-light-grey/50 transition-colors"
                  >
                    <div className="space-y-1">
                      <h3 className="text-lg font-bold text-navy">{branch.name}</h3>
                      <p className="text-xs text-muted-text">{branch.location}</p>
                    </div>

                    <div className="flex items-center space-x-6">
                      <div className="text-right">
                        <span className="text-xs font-bold text-muted-text block uppercase">Registers</span>
                        <span className="text-base font-extrabold text-navy">{branch.tills.length} tills</span>
                      </div>
                      
                      <div className="p-1 rounded-full hover:bg-gray-200 text-teal-accent transition-colors">
                        {isExpanded ? <ChevronUp className="h-5 w-5" /> : <ChevronDown className="h-5 w-5" />}
                      </div>
                    </div>
                  </div>

                  {/* Expanded Branch Tills list */}
                  {isExpanded && (
                    <div className="p-6 bg-light-grey/40 border-t border-gray-100 divide-y divide-gray-150">
                      <div className="pb-3 text-xs font-extrabold text-navy uppercase tracking-wider">
                        Active Till Registers:
                      </div>
                      {branch.tills.length === 0 ? (
                        <div className="py-4 text-xs font-medium text-muted-text">
                          No registered tills in this branch.
                        </div>
                      ) : (
                        <div className="pt-3 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                          {branch.tills.map((till) => (
                            <div 
                              key={till.id}
                              className="bg-white p-4 rounded-xl border border-gray-200 flex items-center justify-between shadow-sm"
                            >
                              <div className="flex items-center space-x-3">
                                <div className="p-2 rounded-lg bg-teal-accent/10 text-teal-accent">
                                  <Laptop className="h-4 w-4" />
                                </div>
                                <span className="text-sm font-bold text-dark-text">{till.label}</span>
                              </div>
                              
                              <StatusBadge status={till.status} />
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Contact Support footnote block */}
          <div className="bg-light-grey border border-gray-200 p-4 rounded-xl flex items-center space-x-3 select-none">
            <Info className="h-5 w-5 text-teal-accent shrink-0" />
            <span className="text-xs font-semibold text-muted-text">
              To add new branches or tills, contact the system administrator. Admin cannot add these themselves — Mohsin does it for them.
            </span>
          </div>

          </main>
        </div>
      </div>

    </div>
  );
}
