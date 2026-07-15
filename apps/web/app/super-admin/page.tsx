"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { 
  Building2, 
  Hourglass, 
  CheckCircle, 
  Search, 
  ShieldAlert, 
  Eye, 
  ThumbsUp, 
  ThumbsDown 
} from "lucide-react";
import { Navbar } from "@/components/shared/Navbar";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { mockBusinesses, Business } from "@/lib/mock-data/businesses";

export default function SuperAdminDashboardPage() {
  const router = useRouter();

  // State Management
  const [businesses, setBusinesses] = useState<Business[]>(mockBusinesses);
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [searchTerm, setSearchTerm] = useState("");

  // Compute stat totals dynamically from state
  const totalCount = businesses.length;
  const pendingCount = businesses.filter((b) => b.status === "PENDING").length;
  const activeCount = businesses.filter((b) => b.status === "ACTIVE").length;
  const suspendedCount = businesses.filter((b) => b.status === "SUSPENDED").length;

  // Filter listings
  const filteredBusinesses = businesses.filter((biz) => {
    const matchesSearch =
      biz.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      biz.subdomain.toLowerCase().includes(searchTerm.toLowerCase());

    const matchesStatus =
      statusFilter === "ALL" || biz.status === statusFilter;

    return matchesSearch && matchesStatus;
  });

  // Actions
  const handleApprove = (id: string) => {
    setBusinesses((prev) =>
      prev.map((b) => (b.id === id ? { ...b, status: "ACTIVE" } : b))
    );
  };

  const handleSuspend = (id: string) => {
    setBusinesses((prev) =>
      prev.map((b) => (b.id === id ? { ...b, status: "SUSPENDED" } : b))
    );
  };

  return (
    <div className="flex flex-col min-h-screen bg-light-grey">
      
      {/* Top Super Admin Navbar */}
      <Navbar
        userName="Muhammad Mohsin"
        role="Super-Admin"
      />

      {/* Main Content Area */}
      <main className="flex-1 max-w-[1600px] w-full mx-auto px-6 pt-24 pb-6 space-y-6">
        
        {/* Header section */}
        <div className="space-y-1 select-none">
          <h1 className="text-2xl font-extrabold text-navy tracking-tight flex items-center gap-2">
            <Building2 className="h-6 w-6 text-teal-accent" />
            Super Admin Control Centre
          </h1>
          <p className="text-xs text-muted-text">Approve, audit, and coordinate client business registrations</p>
        </div>

        {/* Stats Row */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 select-none">
          {/* Card 1: Total */}
          <div className="bg-white p-5 rounded-xl border border-teal-accent/10 shadow-sm flex items-center space-x-4">
            <div className="p-3 bg-navy/10 text-navy rounded-lg">
              <Building2 className="h-6 w-6" />
            </div>
            <div>
              <span className="text-[10px] font-bold text-muted-text uppercase tracking-wider block">Total Businesses</span>
              <span className="text-2xl font-extrabold text-navy leading-none">{totalCount}</span>
            </div>
          </div>

          {/* Card 2: Pending */}
          <div className="bg-white p-5 rounded-xl border border-teal-accent/10 shadow-sm flex items-center space-x-4">
            <div className="p-3 bg-warning-amber-bg text-warning-amber rounded-lg">
              <Hourglass className="h-6 w-6" />
            </div>
            <div>
              <span className="text-[10px] font-bold text-muted-text uppercase tracking-wider block">Pending Approval</span>
              <span className="text-2xl font-extrabold text-navy leading-none">{pendingCount}</span>
            </div>
          </div>

          {/* Card 3: Active */}
          <div className="bg-white p-5 rounded-xl border border-teal-accent/10 shadow-sm flex items-center space-x-4">
            <div className="p-3 bg-success-green-bg text-success-green rounded-lg">
              <CheckCircle className="h-6 w-6" />
            </div>
            <div>
              <span className="text-[10px] font-bold text-muted-text uppercase tracking-wider block">Active Clients</span>
              <span className="text-2xl font-extrabold text-navy leading-none">{activeCount}</span>
            </div>
          </div>

          {/* Card 4: Suspended */}
          <div className="bg-white p-5 rounded-xl border border-teal-accent/10 shadow-sm flex items-center space-x-4">
            <div className="p-3 bg-error-red-bg text-error-red rounded-lg">
              <ShieldAlert className="h-6 w-6" />
            </div>
            <div>
              <span className="text-[10px] font-bold text-muted-text uppercase tracking-wider block">Suspended Clients</span>
              <span className="text-2xl font-extrabold text-navy leading-none">{suspendedCount}</span>
            </div>
          </div>
        </div>

        {/* Filter Tabs and Search controls */}
        <div className="bg-white p-4 rounded-xl border border-teal-accent/10 shadow-sm flex flex-col sm:flex-row gap-4 sm:items-center justify-between select-none">
          {/* Tabs */}
          <div className="flex items-center space-x-1.5 overflow-x-auto border-b sm:border-0 pb-2 sm:pb-0">
            {["ALL", "PENDING", "ACTIVE", "SUSPENDED"].map((tab) => (
              <button
                key={tab}
                onClick={() => setStatusFilter(tab)}
                className={`px-4 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer shrink-0 ${
                  statusFilter === tab
                    ? "bg-teal-accent text-white shadow-sm"
                    : "text-dark-text hover:bg-light-grey"
                }`}
              >
                {tab}
              </button>
            ))}
          </div>

          {/* Search bar */}
          <div className="relative w-full sm:max-w-xs">
            <span className="absolute inset-y-0 left-0 flex items-center pl-3">
              <Search className="h-4 w-4 text-muted-text" />
            </span>
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search by name or subdomain..."
              className="w-full pl-9 pr-4 py-2 bg-light-grey rounded-lg border border-gray-250 text-xs font-semibold focus:outline-none focus:border-teal-accent"
            />
          </div>
        </div>

        {/* Businesses table listings */}
        <div className="bg-white rounded-2xl border border-teal-accent/10 shadow-sm overflow-hidden select-none">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-light-grey text-navy text-xs font-extrabold uppercase tracking-wider border-b border-gray-200">
                  <th className="px-6 py-4">Business Name</th>
                  <th className="px-6 py-4">Subdomain</th>
                  <th className="px-6 py-4">Registered Date</th>
                  <th className="px-6 py-4 text-center">Status</th>
                  <th className="px-6 py-4 text-center">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 text-sm">
                {filteredBusinesses.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="text-center py-12 text-muted-text font-semibold">
                      No matching businesses found in this tab view.
                    </td>
                  </tr>
                ) : (
                  filteredBusinesses.map((biz, idx) => (
                    <tr 
                      key={biz.id} 
                      className={`hover:bg-teal-accent/5 transition-colors ${
                        idx % 2 === 0 ? "bg-white" : "bg-light-grey"
                      }`}
                    >
                      <td className="px-6 py-4 font-bold text-dark-text">{biz.name}</td>
                      <td className="px-6 py-4 font-mono text-xs text-teal-accent font-semibold">
                        {biz.subdomain}.yourpos.com
                      </td>
                      <td className="px-6 py-4 font-medium text-dark-text">
                        {new Date(biz.registeredDate).toLocaleDateString()}
                      </td>
                      <td className="px-6 py-4 text-center">
                        <StatusBadge status={biz.status} />
                      </td>
                      <td className="px-6 py-4 text-center">
                        <div className="flex justify-center items-center space-x-2">
                          <button
                            onClick={() => router.push(`/super-admin/businesses/${biz.id}`)}
                            className="inline-flex items-center space-x-1 px-3 py-1.5 bg-white hover:bg-light-grey border border-gray-200 text-dark-text font-bold text-xs rounded-lg transition-colors cursor-pointer"
                            title="View Business Details"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            <span>View</span>
                          </button>
                          
                          {biz.status === "PENDING" && (
                            <button
                              onClick={() => handleApprove(biz.id)}
                              className="p-1.5 bg-success-green-bg text-success-green hover:bg-success-green hover:text-white border border-success-green/20 rounded-lg transition-all cursor-pointer"
                              title="Approve Business"
                            >
                              <ThumbsUp className="h-4 w-4" />
                            </button>
                          )}

                          {biz.status === "ACTIVE" && (
                            <button
                              onClick={() => handleSuspend(biz.id)}
                              className="p-1.5 bg-error-red-bg text-error-red hover:bg-error-red hover:text-white border border-error-red/20 rounded-lg transition-all cursor-pointer"
                              title="Suspend Business"
                            >
                              <ThumbsDown className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

      </main>

    </div>
  );
}
