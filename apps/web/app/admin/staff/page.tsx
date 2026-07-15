"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { 
  ArrowLeft, 
  Users, 
  UserPlus, 
  UserX, 
  UserCheck, 
  ShieldAlert 
} from "lucide-react";
import { Navbar } from "@/components/shared/Navbar";
import { Sidebar } from "@/components/shared/Sidebar";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { Modal } from "@/components/shared/Modal";
import { mockStaff, StaffMember } from "@/lib/mock-data/staff";
import { mockBranches } from "@/lib/mock-data/branches";
import { LoadingSpinner } from "@/components/shared/LoadingSpinner";

interface AddStaffInputs {
  name: string;
  email: string;
  role: "Manager" | "Cashier";
  branchAssigned: string;
}

function generateStaffId() {
  return "staff-" + Math.floor(1000 + Math.random() * 9000);
}

export default function StaffManagementPage() {
  const router = useRouter();

  // Component states
  const [staffList, setStaffList] = useState<StaffMember[]>(mockStaff);
  const [roleFilter, setRoleFilter] = useState<string>("ALL");
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [selectedStaff, setSelectedStaff] = useState<StaffMember | null>(null);
  const [actionLoading, setActionLoading] = useState(false);

  // Form hook for add member
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<AddStaffInputs>();

  const onAddStaff = async (data: AddStaffInputs) => {
    setActionLoading(true);
    // Simulate API delay
    await new Promise((resolve) => setTimeout(resolve, 1000));

    const newStaff: StaffMember = {
      id: generateStaffId(),
      name: data.name,
      email: data.email,
      role: data.role,
      branchAssigned: data.branchAssigned,
      status: "ACTIVE",
    };

    setStaffList((prev) => [...prev, newStaff]);
    setActionLoading(false);
    setIsAddOpen(false);
    reset();
  };

  const handleDeactivateClick = (staff: StaffMember) => {
    setSelectedStaff(staff);
    setIsConfirmOpen(true);
  };

  const handleConfirmDeactivate = async () => {
    if (!selectedStaff) return;
    setActionLoading(true);

    await new Promise((resolve) => setTimeout(resolve, 800));

    setStaffList((prev) =>
      prev.map((s) =>
        s.id === selectedStaff.id
          ? { ...s, status: s.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE" }
          : s
      )
    );

    setActionLoading(false);
    setIsConfirmOpen(false);
    setSelectedStaff(null);
  };

  // Filter staff list
  const filteredStaff = staffList.filter((s) => {
    if (roleFilter === "ALL") return true;
    if (roleFilter === "MANAGERS") return s.role === "Manager";
    if (roleFilter === "CASHIERS") return s.role === "Cashier";
    return true;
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
                <h1 className="text-2xl font-extrabold text-navy tracking-tight">Staff Management</h1>
                <p className="text-xs text-muted-text">Manage accounts, permissions, and roles</p>
              </div>
            </div>

            <button
              onClick={() => setIsAddOpen(true)}
              className="inline-flex items-center space-x-2 py-2.5 px-4 bg-teal-accent hover:bg-teal-accent/90 text-white font-bold text-sm rounded-lg shadow-sm transition-all duration-200 cursor-pointer"
            >
              <UserPlus className="h-4 w-4" />
              <span>Add Staff Member</span>
            </button>
          </div>

          {/* Filtering and Controls Bar */}
          <div className="bg-white p-4 rounded-xl border border-teal-accent/10 shadow-sm flex items-center justify-between select-none">
            <div className="flex items-center space-x-3">
              <label className="text-xs font-bold text-dark-text uppercase tracking-wider">
                Filter Role:
              </label>
              <select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
                className="p-2 bg-light-grey border border-gray-200 rounded-lg text-xs font-semibold focus:outline-none focus:border-teal-accent text-dark-text"
              >
                <option value="ALL">All Roles</option>
                <option value="MANAGERS">Managers Only</option>
                <option value="CASHIERS">Cashiers Only</option>
              </select>
            </div>
            
            <div className="text-xs text-muted-text font-medium">
              Showing {filteredStaff.length} profiles
            </div>
          </div>

          {/* Staff Accounts Table */}
          <div className="bg-white rounded-2xl border border-teal-accent/10 shadow-sm overflow-hidden select-none">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-light-grey text-navy text-xs font-extrabold uppercase tracking-wider border-b border-gray-200">
                    <th className="px-6 py-4">Full Name</th>
                    <th className="px-6 py-4">Email Address</th>
                    <th className="px-6 py-4">Role</th>
                    <th className="px-6 py-4">Branch Assigned</th>
                    <th className="px-6 py-4 text-center">Status</th>
                    <th className="px-6 py-4 text-center">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 text-sm">
                  {filteredStaff.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="text-center py-12 text-muted-text font-semibold">
                        <div className="flex flex-col items-center justify-center space-y-2">
                          <Users className="h-10 w-10 text-teal-accent/30 stroke-[1.5]" />
                          <span>No staff accounts yet. Click Add Staff Member to create the first one.</span>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    filteredStaff.map((staff, idx) => (
                      <tr 
                        key={staff.id} 
                        className={`hover:bg-teal-accent/5 transition-colors ${
                          idx % 2 === 0 ? "bg-white" : "bg-light-grey"
                        }`}
                      >
                        <td className="px-6 py-4 font-bold text-dark-text">{staff.name}</td>
                        <td className="px-6 py-4 font-semibold text-muted-text">{staff.email}</td>
                        <td className="px-6 py-4 font-medium text-dark-text">
                          <span className={`px-2.5 py-0.5 rounded text-xs font-semibold ${
                            staff.role === "Manager" ? "bg-navy/10 text-navy" : "bg-teal-accent/10 text-teal-accent"
                          }`}>
                            {staff.role}
                          </span>
                        </td>
                        <td className="px-6 py-4 font-medium text-dark-text">{staff.branchAssigned}</td>
                        <td className="px-6 py-4 text-center">
                          <StatusBadge status={staff.status} />
                        </td>
                        <td className="px-6 py-4 text-center">
                          <div className="flex justify-center items-center space-x-2">
                            <button
                              onClick={() => handleDeactivateClick(staff)}
                              className={`inline-flex items-center space-x-1 px-3 py-1.5 rounded-lg font-bold text-xs border transition-colors cursor-pointer ${
                                staff.status === "ACTIVE"
                                  ? "bg-error-red-bg border-error-red/20 text-error-red hover:bg-error-red hover:text-white"
                                  : "bg-success-green-bg border-success-green/20 text-success-green hover:bg-success-green hover:text-white"
                              }`}
                            >
                              {staff.status === "ACTIVE" ? <UserX className="h-3.5 w-3.5" /> : <UserCheck className="h-3.5 w-3.5" />}
                              <span>{staff.status === "ACTIVE" ? "Deactivate" : "Activate"}</span>
                            </button>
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
      </div>

      {/* Add Staff Modal */}
      <Modal isOpen={isAddOpen} onClose={() => setIsAddOpen(false)} title="Add Staff Member">
        <form onSubmit={handleSubmit(onAddStaff)} className="space-y-4 font-sans text-sm select-none">
          <div className="space-y-1">
            <label className="text-xs font-bold text-dark-text block">Full Name</label>
            <input
              type="text"
              placeholder="e.g. John Doe"
              className={`w-full p-2.5 bg-light-grey rounded-lg border text-sm font-semibold focus:outline-none ${
                errors.name ? "border-error-red" : "border-gray-200 focus:border-teal-accent"
              }`}
              {...register("name", { required: true })}
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs font-bold text-dark-text block">Email Address</label>
            <input
              type="email"
              placeholder="e.g. john@yourpos.com"
              className={`w-full p-2.5 bg-light-grey rounded-lg border text-sm font-semibold focus:outline-none ${
                errors.email ? "border-error-red" : "border-gray-200 focus:border-teal-accent"
              }`}
              {...register("email", { required: true })}
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1">
              <label className="text-xs font-bold text-dark-text block">Role</label>
              <select
                className="w-full p-2.5 bg-light-grey rounded-lg border text-sm font-semibold focus:outline-none border-gray-200 focus:border-teal-accent"
                {...register("role")}
              >
                <option value="Cashier">Cashier</option>
                <option value="Manager">Manager</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-bold text-dark-text block">Branch</label>
              <select
                className="w-full p-2.5 bg-light-grey rounded-lg border text-sm font-semibold focus:outline-none border-gray-200 focus:border-teal-accent"
                {...register("branchAssigned")}
              >
                {mockBranches.map((b) => (
                  <option key={b.id} value={b.name}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-bold text-dark-text block">Temporary Password</label>
            <input
              type="text"
              disabled
              value="TempPassword123"
              className="w-full p-2.5 bg-light-grey/80 text-muted-text rounded-lg border border-gray-200 text-sm font-mono cursor-not-allowed select-all"
            />
          </div>

          <div className="flex justify-end space-x-3 pt-4 border-t border-light-grey">
            <button
              type="button"
              onClick={() => setIsAddOpen(false)}
              className="py-2.5 px-5 bg-white border border-gray-200 text-dark-text font-bold text-xs rounded-lg transition-colors cursor-pointer hover:bg-light-grey"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={actionLoading}
              className="flex items-center space-x-1.5 py-2.5 px-5 bg-teal-accent hover:bg-teal-accent/90 text-white font-bold text-xs rounded-lg shadow-sm transition-colors cursor-pointer"
            >
              {actionLoading ? <LoadingSpinner size="sm" light /> : <UserPlus className="h-4 w-4" />}
              <span>Create Account</span>
            </button>
          </div>
        </form>
      </Modal>

      {/* Deactivate/Activate Confirmation Modal */}
      <Modal isOpen={isConfirmOpen} onClose={() => setIsConfirmOpen(false)} title="Confirm Status Change">
        <div className="space-y-5 text-center font-sans text-sm select-none">
          <div className="inline-flex p-3 bg-error-red-bg text-error-red border border-error-red/20 rounded-full">
            <ShieldAlert className="h-8 w-8" />
          </div>
          <div className="space-y-2">
            <h4 className="text-base font-extrabold text-navy">
              {selectedStaff?.status === "ACTIVE" ? "Deactivate Account" : "Activate Account"}
            </h4>
            <p className="text-xs text-muted-text max-w-xs mx-auto leading-relaxed">
              Are you sure you want to {selectedStaff?.status === "ACTIVE" ? "deactivate" : "activate"} this staff account:{" "}
              <span className="font-bold text-dark-text block mt-1">
                {selectedStaff?.name} ({selectedStaff?.email})
              </span>
            </p>
          </div>

          <div className="flex justify-center space-x-3 pt-2">
            <button
              onClick={() => setIsConfirmOpen(false)}
              className="py-2 px-5 bg-white border border-gray-200 text-dark-text font-bold text-xs rounded-lg transition-colors cursor-pointer hover:bg-light-grey"
            >
              No, Cancel
            </button>
            <button
              onClick={handleConfirmDeactivate}
              disabled={actionLoading}
              className={`py-2 px-5 text-white font-bold text-xs rounded-lg shadow-sm transition-colors cursor-pointer ${
                selectedStaff?.status === "ACTIVE"
                  ? "bg-error-red hover:bg-error-red/90"
                  : "bg-success-green hover:bg-success-green/90"
              }`}
            >
              {actionLoading ? <LoadingSpinner size="sm" light /> : "Yes, Confirm"}
            </button>
          </div>
        </div>
      </Modal>

    </div>
  );
}
