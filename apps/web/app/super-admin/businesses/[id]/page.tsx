"use client";

import React, { useState, useRef } from "react";
import { useRouter, useParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { 
  ArrowLeft, 
  Building2, 
  CheckCircle2, 
  FileText, 
  Upload, 
  UserPlus, 
  ShieldAlert 
} from "lucide-react";
import { Navbar } from "@/components/shared/Navbar";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { Modal } from "@/components/shared/Modal";
import { mockBusinesses, Business } from "@/lib/mock-data/businesses";
import { LoadingSpinner } from "@/components/shared/LoadingSpinner";

interface CreateAdminInputs {
  name: string;
  email: string;
}

export default function BusinessDetailPage() {
  const router = useRouter();
  const params = useParams();
  const businessId = params.id as string;

  // State Management
  const [business, setBusiness] = useState<Business | null>(() => {
    return mockBusinesses.find((b) => b.id === businessId) || null;
  });
  const [actionLoading, setActionLoading] = useState(false);
  const [isConfirmSuspendOpen, setIsConfirmSuspendOpen] = useState(false);
  
  // CSV Import States
  const [csvFile, setCsvFile] = useState<File | null>(null);
  const [csvProgress, setCsvProgress] = useState<number | null>(null);
  const [csvSuccess, setCsvSuccess] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Admin User Creation Form
  const [adminCreated, setAdminCreated] = useState(false);
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<CreateAdminInputs>();



  // Status Actions
  const handleApprove = async () => {
    if (!business) return;
    setActionLoading(true);
    await new Promise((resolve) => setTimeout(resolve, 800));
    setBusiness((prev) => prev ? { ...prev, status: "ACTIVE" } : null);
    setActionLoading(false);
  };

  const handleConfirmSuspend = async () => {
    if (!business) return;
    setActionLoading(true);
    await new Promise((resolve) => setTimeout(resolve, 800));
    setBusiness((prev) => prev ? { ...prev, status: "SUSPENDED" } : null);
    setActionLoading(false);
    setIsConfirmSuspendOpen(false);
  };

  const handleReactivate = async () => {
    if (!business) return;
    setActionLoading(true);
    await new Promise((resolve) => setTimeout(resolve, 800));
    setBusiness((prev) => prev ? { ...prev, status: "ACTIVE" } : null);
    setActionLoading(false);
  };

  // CSV Catalog Upload Simulation
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      setCsvFile(e.target.files[0]);
      setCsvSuccess(false);
      setCsvProgress(null);
    }
  };

  const handleCsvUpload = async () => {
    if (!csvFile) return;
    
    setCsvSuccess(false);
    setCsvProgress(0);

    // Simulate animated upload progress bar (0% to 100%)
    for (let progress = 10; progress <= 100; progress += 15) {
      await new Promise((resolve) => setTimeout(resolve, 150));
      setCsvProgress(Math.min(100, progress));
    }

    setCsvSuccess(true);
    setCsvFile(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  // Admin Account Creation Form
  const handleCreateAdmin = async (_data: CreateAdminInputs) => {
    setActionLoading(true);
    await new Promise((resolve) => setTimeout(resolve, 1000));
    setAdminCreated(true);
    setActionLoading(false);
    reset();
    setTimeout(() => setAdminCreated(false), 4000);
  };

  if (!business) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <LoadingSpinner size="lg" />
      </div>
    );
  }

  const isPending = business.status === "PENDING";
  const isActive = business.status === "ACTIVE";
  const isSuspended = business.status === "SUSPENDED";

  return (
    <div className="flex flex-col min-h-screen bg-light-grey">
      
      {/* Top Navbar */}
      <Navbar
        userName="Muhammad Mohsin"
        role="Super-Admin"
      />

      {/* Main Content Container */}
      <main className="flex-1 max-w-[1200px] w-full mx-auto px-6 pt-24 pb-6 space-y-6">
        
        {/* Back Link Header */}
        <div className="flex items-center space-x-3 select-none">
          <button
            onClick={() => router.push("/super-admin")}
            className="p-2 bg-white rounded-lg hover:bg-gray-100 border border-gray-200 transition-colors cursor-pointer"
            title="Return to Business List"
          >
            <ArrowLeft className="h-5 w-5 text-dark-text" />
          </button>
          <div>
            <h1 className="text-xl font-extrabold text-navy tracking-tight">Business Profile Details</h1>
            <p className="text-xs text-muted-text">Manage subscription limits and client settings</p>
          </div>
        </div>

        {/* Business Summary Info Section */}
        <div className="bg-white p-6 rounded-2xl border border-teal-accent/10 shadow-sm flex flex-col md:flex-row justify-between items-start md:items-center gap-6 select-none">
          <div className="flex items-center space-x-4">
            <div className="p-4 bg-navy/15 text-navy rounded-2xl border border-navy/10">
              <Building2 className="h-8 w-8" />
            </div>
            <div className="space-y-1">
              <div className="flex items-center space-x-2">
                <h2 className="text-xl font-extrabold text-navy">{business.name}</h2>
                <StatusBadge status={business.status} />
              </div>
              <p className="text-xs font-mono text-teal-accent">Domain: {business.subdomain}.yourpos.com</p>
              <p className="text-xs text-muted-text">Registered: {new Date(business.registeredDate).toLocaleDateString()}</p>
            </div>
          </div>

          {/* Action buttons based on state */}
          <div className="flex items-center space-x-3 w-full md:w-auto justify-end">
            {isPending && (
              <button
                onClick={handleApprove}
                disabled={actionLoading}
                className="w-full md:w-auto py-2.5 px-6 bg-success-green hover:bg-success-green/90 text-white font-bold text-sm rounded-lg shadow transition-colors cursor-pointer flex justify-center"
              >
                {actionLoading ? <LoadingSpinner size="sm" light /> : "Approve Business"}
              </button>
            )}

            {isActive && (
              <button
                onClick={() => setIsConfirmSuspendOpen(true)}
                disabled={actionLoading}
                className="w-full md:w-auto py-2.5 px-6 bg-error-red hover:bg-error-red/90 text-white font-bold text-sm rounded-lg shadow transition-colors cursor-pointer flex justify-center"
              >
                {actionLoading ? <LoadingSpinner size="sm" light /> : "Suspend Business"}
              </button>
            )}

            {isSuspended && (
              <button
                onClick={handleReactivate}
                disabled={actionLoading}
                className="w-full md:w-auto py-2.5 px-6 bg-success-green hover:bg-success-green/90 text-white font-bold text-sm rounded-lg shadow transition-colors cursor-pointer flex justify-center"
              >
                {actionLoading ? <LoadingSpinner size="sm" light /> : "Re-activate Business"}
              </button>
            )}
          </div>
        </div>

        {/* Dynamic Branch overview read-only data layout */}
        <div className="bg-white p-6 rounded-2xl border border-teal-accent/10 shadow-sm space-y-4 select-none">
          <h3 className="text-base font-bold text-navy border-b border-light-grey pb-3">
            Registered Store Outlets
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4 bg-light-grey border border-gray-150 rounded-xl flex justify-between items-center">
              <div>
                <span className="font-bold text-dark-text text-sm block">Downtown Main Branch</span>
                <span className="text-[10px] text-muted-text">123 Main Street, City Centre</span>
              </div>
              <span className="text-xs font-extrabold text-navy bg-navy/10 px-3 py-1 rounded-md">
                3 registers
              </span>
            </div>
            <div className="p-4 bg-light-grey border border-gray-150 rounded-xl flex justify-between items-center">
              <div>
                <span className="font-bold text-dark-text text-sm block">Waterfront Branch</span>
                <span className="text-[10px] text-muted-text">Suite 4A, Waterfront Marina</span>
              </div>
              <span className="text-xs font-extrabold text-navy bg-navy/10 px-3 py-1 rounded-md">
                2 registers
              </span>
            </div>
          </div>
        </div>

        {/* CSV catalog file importer section */}
        <div className="bg-white p-6 rounded-2xl border border-teal-accent/10 shadow-sm space-y-4 select-none">
          <div className="border-b border-light-grey pb-3">
            <h3 className="text-base font-bold text-navy">Upload Product Catalog</h3>
            <p className="text-xs text-muted-text">Import spreadsheet inventories directly in bulk format (.csv only)</p>
          </div>

          <div className="space-y-4">
            <div className="flex items-center space-x-4">
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv"
                onChange={handleFileChange}
                className="hidden"
                id="csv-file-input"
              />
              <label
                htmlFor="csv-file-input"
                className="flex items-center space-x-2 py-2.5 px-4 bg-light-grey hover:bg-gray-200 text-dark-text border border-gray-200 rounded-lg text-xs font-bold transition-colors cursor-pointer"
              >
                <FileText className="h-4 w-4 text-teal-accent" />
                <span>Select .csv file</span>
              </label>

              {csvFile && (
                <span className="text-xs font-semibold text-dark-text truncate max-w-xs">
                  Selected: {csvFile.name}
                </span>
              )}
            </div>

            {/* Upload action button */}
            {csvFile && csvProgress === null && (
              <button
                onClick={handleCsvUpload}
                className="flex items-center space-x-2 py-2.5 px-6 bg-teal-accent hover:bg-teal-accent/90 text-white font-bold text-xs rounded-lg transition-colors cursor-pointer shadow"
              >
                <Upload className="h-4 w-4" />
                <span>Upload Catalog</span>
              </button>
            )}

            {/* Upload Animation progress bar */}
            {csvProgress !== null && !csvSuccess && (
              <div className="space-y-2">
                <div className="flex justify-between items-center text-xs font-bold text-navy">
                  <span>Uploading product databases...</span>
                  <span>{csvProgress}%</span>
                </div>
                <div className="w-full h-2 bg-light-grey rounded-full overflow-hidden">
                  <div
                    className="h-full bg-teal-accent rounded-full transition-all duration-150"
                    style={{ width: `${csvProgress}%` }}
                  />
                </div>
              </div>
            )}

            {/* Upload success notification */}
            {csvSuccess && (
              <div className="flex items-center space-x-2.5 p-4 bg-success-green-bg border border-success-green/20 text-success-green text-xs font-bold rounded-lg animate-fade-in shadow-inner">
                <CheckCircle2 className="h-5 w-5 shrink-0" />
                <span>30,000 products imported successfully!</span>
              </div>
            )}
          </div>
        </div>

        {/* Create Client Business Administrator user accounts */}
        <div className="bg-white p-6 rounded-2xl border border-teal-accent/10 shadow-sm space-y-4 select-none">
          <div className="border-b border-light-grey pb-3">
            <h3 className="text-base font-bold text-navy">Create Business Admin</h3>
            <p className="text-xs text-muted-text">Initialize the main administration profile for this business client</p>
          </div>

          {adminCreated && (
            <div className="flex items-center space-x-2.5 p-4 bg-success-green-bg border border-success-green/20 text-success-green text-xs font-bold rounded-lg animate-fade-in shadow-inner">
              <CheckCircle2 className="h-5 w-5 shrink-0" />
              <span>Admin profile created! Welcome credentials sent to email.</span>
            </div>
          )}

          <form onSubmit={handleSubmit(handleCreateAdmin)} className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
            <div className="space-y-1">
              <label className="text-xs font-bold text-dark-text block">Full Name</label>
              <input
                type="text"
                placeholder="e.g. Mohsin Ijaz"
                className={`w-full p-2.5 bg-light-grey rounded-lg border text-sm font-semibold focus:outline-none ${
                  errors.name ? "border-error-red" : "border-gray-250 focus:border-teal-accent"
                }`}
                {...register("name", { required: true })}
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-bold text-dark-text block">Email Address</label>
              <input
                type="email"
                placeholder="e.g. admin@client.com"
                className={`w-full p-2.5 bg-light-grey rounded-lg border text-sm font-semibold focus:outline-none ${
                  errors.email ? "border-error-red" : "border-gray-250 focus:border-teal-accent"
                }`}
                {...register("email", { required: true })}
              />
            </div>

            <button
              type="submit"
              disabled={actionLoading}
              className="flex items-center justify-center space-x-1.5 py-3 px-5 bg-navy hover:bg-navy/90 text-white font-bold text-xs rounded-lg shadow transition-colors cursor-pointer"
            >
              <UserPlus className="h-4 w-4" />
              <span>Create Admin Account</span>
            </button>
          </form>
        </div>

      </main>

      {/* Suspend Confirmation Modal */}
      <Modal isOpen={isConfirmSuspendOpen} onClose={() => setIsConfirmSuspendOpen(false)} title="Confirm Suspend Action">
        <div className="space-y-5 text-center font-sans text-sm select-none">
          <div className="inline-flex p-3 bg-error-red-bg text-error-red border border-error-red/20 rounded-full">
            <ShieldAlert className="h-8 w-8 animate-pulse" />
          </div>
          <div className="space-y-2">
            <h4 className="text-base font-extrabold text-navy">Suspend Business Client</h4>
            <p className="text-xs text-muted-text max-w-xs mx-auto leading-relaxed">
              Are you sure you want to suspend access for this business client:{" "}
              <span className="font-bold text-dark-text block mt-1">
                {business.name} ({business.subdomain}.yourpos.com)
              </span>
            </p>
          </div>

          <div className="flex justify-center space-x-3 pt-2">
            <button
              onClick={() => setIsConfirmSuspendOpen(false)}
              className="py-2 px-5 bg-white border border-gray-200 text-dark-text font-bold text-xs rounded-lg transition-colors cursor-pointer hover:bg-light-grey"
            >
              No, Cancel
            </button>
            <button
              onClick={handleConfirmSuspend}
              disabled={actionLoading}
              className="py-2 px-5 bg-error-red hover:bg-error-red/90 text-white font-bold text-xs rounded-lg shadow transition-colors cursor-pointer"
            >
              {actionLoading ? <LoadingSpinner size="sm" light /> : "Yes, Suspend"}
            </button>
          </div>
        </div>
      </Modal>

    </div>
  );
}
