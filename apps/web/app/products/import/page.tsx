"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  UploadCloud,
  FileSpreadsheet,
  X,
  CheckCircle2,
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Info,
  ShieldAlert,
} from "lucide-react";
import { useRequireSession } from "@/lib/useSession";
import { apiFetch, ApiError } from "@/lib/api";
import { getSession, clearSession, dashboardPathForRole } from "@/lib/auth";
import { isInTrial } from "@/lib/trial";
import type { Branch, ImportStatus } from "@/lib/types";
import Spinner from "@/components/Spinner";
import DashboardLayout from "@/components/DashboardLayout";
import TrialUpgradeGate from "@/components/TrialUpgradeGate";

const API_URL = process.env.NEXT_PUBLIC_API_URL;
const POLL_INTERVAL_MS = 1000;
const SLOW_IMPORT_WARNING_MS = 30000;
// Bug fix (found in manual testing): BullMQ/Redis can report a job's state
// as "completed" one poll before its returnvalue is actually readable back
// from Redis (separate writes on completion, not atomic - the same
// Upstash-latency quirk CLAUDE.md already documents). This used to be taken
// at face value the instant status flipped to "completed" - result would be
// undefined, and the summary screen fell back to defaults of 0 for every
// count, showing "Imported: 0, Failed rows: 0" even when the import (very
// much including a duplicate-SKU stock-seeding run, which finishes fast
// enough to make this race more likely to be hit) had genuinely succeeded.
// This many extra polls gives Redis time to catch up before giving up and
// showing "counts unconfirmed" instead of a fabricated zero.
const MAX_COMPLETED_WITHOUT_RESULT_POLLS = 15;

type Phase = "idle" | "uploading" | "processing" | "completed" | "failed";

export default function CsvBulkImportPage() {
  const session = useRequireSession();
  const router = useRouter();

  const [file, setFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  // Opt-in opening-stock seeding: no branch selected (the default) keeps this import
  // byte-identical to the original catalog-only behavior - the quantity column, if any,
  // is simply never read.
  const [branches, setBranches] = useState<Branch[]>([]);
  const [branchId, setBranchId] = useState("");

  const [phase, setPhase] = useState<Phase>("idle");
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [processedCount, setProcessedCount] = useState(0);
  const [result, setResult] = useState<ImportStatus["result"]>(undefined);
  // True only if every extra poll (see MAX_COMPLETED_WITHOUT_RESULT_POLLS)
  // still came back without a result - distinguishes "we genuinely don't
  // know the counts" from "there were zero of something", per this
  // project's own "never let an error render as a legitimate-looking empty
  // state" rule.
  const [resultUnconfirmed, setResultUnconfirmed] = useState(false);
  const [failedReason, setFailedReason] = useState<string | null>(null);
  const [isSlow, setIsSlow] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const pollTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const slowTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const completedWithoutResultAttemptsRef = useRef(0);
  // Snapshot of whether this specific run seeded stock - branchId itself is
  // reset to nothing meaningful mid-run, but the completed-summary render
  // needs to know whether "stock updated" is a relevant category to show.
  const usedBranchIdRef = useRef(false);

  useEffect(() => {
    return () => {
      if (pollTimeoutRef.current) clearTimeout(pollTimeoutRef.current);
      if (slowTimeoutRef.current) clearTimeout(slowTimeoutRef.current);
    };
  }, []);

  useEffect(() => {
    if (!session) return;
    (async () => {
      try {
        setBranches(await apiFetch<Branch[]>("/branches"));
      } catch {
        // Non-fatal - the branch selector just won't have options, and importing
        // catalog-only (no branch picked) still works fine either way.
      }
    })();
  }, [session]);

  // ADMIN and MANAGER self-serve their own catalog/stock - a manager importing a CSV to
  // update their own branch's stock is exactly the workflow the branchId field above
  // exists for, and BranchScopeGuard already forces their branchId choice to match their
  // own assigned branch (it checks any branchId in the request body generically, no new
  // guard wiring needed here). SUPER_ADMIN has no tenant of their own to import into
  // (their token carries tenantId: null), and this screen isn't the place to act on
  // behalf of a specific business - same read-only stance as the Super Admin Business
  // Detail page.
  const canImport = session?.user.role === "ADMIN" || session?.user.role === "MANAGER";

  function validateAndSetFile(candidate: File | null) {
    setValidationError(null);
    if (!candidate) return;
    if (!candidate.name.toLowerCase().endsWith(".csv")) {
      setValidationError("Please choose a .csv file.");
      return;
    }
    if (candidate.size === 0) {
      setValidationError("This file is empty.");
      return;
    }
    setFile(candidate);
  }

  function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    setIsDragging(false);
    validateAndSetFile(e.dataTransfer.files?.[0] ?? null);
  }

  function pollStatus(jobId: string) {
    pollTimeoutRef.current = setTimeout(async () => {
      try {
        const status = await apiFetch<ImportStatus>(`/products/import-status/${jobId}`);

        if (status.status === "completed") {
          if (status.result === undefined) {
            // See MAX_COMPLETED_WITHOUT_RESULT_POLLS's comment - the job is
            // done, but Redis hasn't made its return value readable yet.
            // Keep polling a bit longer instead of finalizing on a
            // fabricated zero.
            completedWithoutResultAttemptsRef.current += 1;
            if (completedWithoutResultAttemptsRef.current < MAX_COMPLETED_WITHOUT_RESULT_POLLS) {
              pollStatus(jobId);
              return;
            }
            setResult(undefined);
            setResultUnconfirmed(true);
            setPhase("completed");
            return;
          }
          // Functional update, not the closed-over `processedCount`: this function
          // recurses via setTimeout using the closure from when polling started, so a
          // plain reference here would be stale rather than reflecting the latest poll.
          setProcessedCount((prev) => status.result?.processedCount ?? prev);
          setResult(status.result);
          setPhase("completed");
          return;
        }
        if (status.status === "failed") {
          setFailedReason(status.failedReason ?? "The import job failed.");
          setPhase("failed");
          return;
        }
        if (status.status === "not found") {
          setFailedReason("Lost track of this import job. It may have expired.");
          setPhase("failed");
          return;
        }

        if (typeof status.progress === "number") {
          setProcessedCount(status.progress);
        }
        pollStatus(jobId);
      } catch {
        setFailedReason("Lost connection while checking import progress.");
        setPhase("failed");
      }
    }, POLL_INTERVAL_MS);
  }

  const handleImport = useCallback(async () => {
    if (!file) return;
    setUploadError(null);
    setPhase("uploading");

    try {
      const formData = new FormData();
      formData.append("file", file);
      if (branchId) formData.append("branchId", branchId);

      // Not apiFetch: it always forces Content-Type: application/json, which breaks a
      // multipart upload (the browser must set its own boundary-included header).
      const session = getSession();
      const res = await fetch(`${API_URL}/products/import`, {
        method: "POST",
        headers: session ? { Authorization: `Bearer ${session.accessToken}` } : undefined,
        body: formData,
      });

      if (res.status === 401) {
        clearSession();
        window.location.href = "/login";
        return;
      }

      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new ApiError(res.status, data?.message || "Upload failed.");
      }

      setPhase("processing");
      setProcessedCount(0);
      setResultUnconfirmed(false);
      completedWithoutResultAttemptsRef.current = 0;
      usedBranchIdRef.current = !!branchId;
      slowTimeoutRef.current = setTimeout(() => setIsSlow(true), SLOW_IMPORT_WARNING_MS);
      pollStatus(data.jobId);
    } catch (e) {
      setUploadError(e instanceof ApiError ? e.message : "Could not upload this file.");
      setPhase("idle");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file, branchId]);

  function handleReset() {
    if (pollTimeoutRef.current) clearTimeout(pollTimeoutRef.current);
    if (slowTimeoutRef.current) clearTimeout(slowTimeoutRef.current);
    setFile(null);
    setValidationError(null);
    setUploadError(null);
    setPhase("idle");
    setProcessedCount(0);
    setResult(undefined);
    setResultUnconfirmed(false);
    completedWithoutResultAttemptsRef.current = 0;
    setFailedReason(null);
    setIsSlow(false);
  }

  if (!session) return null;

  if (!canImport) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4 px-4 py-20">
        <div className="flex h-14 w-14 items-center justify-center rounded-full bg-error-bg">
          <ShieldAlert className="h-7 w-7 text-error" />
        </div>
        <h1 className="text-xl font-semibold text-navy">Restricted area</h1>
        <p className="max-w-sm text-center text-sm text-muted-text">
          Only a business admin can import products for their own catalog.
        </p>
        <button
          onClick={() => router.push(dashboardPathForRole(session.user.role))}
          className="btn-secondary"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to your dashboard
        </button>
      </div>
    );
  }

  // Section 6.1: soft upsell, not a silent block - the nav link stays live,
  // this is what it leads to instead of the real import screen during a trial.
  if (isInTrial()) {
    return (
      <DashboardLayout session={session}>
        <TrialUpgradeGate
          tenantId={session.user.tenantId!}
          featureName="CSV Import"
          pitch="Bulk-import your entire product catalog - thousands of rows in one upload instead of adding items one at a time. Unlock it with Full Access."
        />
      </DashboardLayout>
    );
  }

  const isBusy = phase === "uploading" || phase === "processing";

  return (
    <DashboardLayout session={session}>
    <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-navy">
            <UploadCloud className="h-6 w-6 text-white" />
          </div>
          <div>
            <h1 className="text-2xl font-semibold text-navy">CSV Bulk Import</h1>
            <p className="text-sm text-muted-text">Add many products to your catalog at once</p>
          </div>
        </div>
      </div>

      {phase === "idle" && (
        <>
          <div className="banner-warning">
            <Info className="h-4 w-4 shrink-0" />
            <span>
              Expected columns: <strong>name</strong>, sku, barcode, price (or unitPrice),
              cost (or costPrice, optional - defaults to 0 if omitted), category, quantity
              (optional). Existing SKUs are never overwritten or duplicated.
            </span>
          </div>

          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium text-dark-text">
              Seed opening stock at a branch (optional)
            </span>
            <select
              value={branchId}
              onChange={(e) => setBranchId(e.target.value)}
              className="input"
            >
              <option value="">Catalog only - don&apos;t set any stock</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
            {branchId && (
              <span className="text-xs text-muted-text">
                Each row&apos;s <strong>quantity</strong> column (if present and a valid
                whole number) becomes that product&apos;s opening stock at this branch. A
                blank or missing quantity leaves the product at 0 stock. To seed stock at
                more than one branch, run this same file again and pick a different branch
                each time - a SKU that already exists still won&apos;t be duplicated, but
                its stock at the newly picked branch is added correctly.
              </span>
            )}
          </label>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            className={`card flex cursor-pointer flex-col items-center gap-3 border-2 border-dashed px-6 py-14 text-center transition-colors duration-150 ${
              isDragging ? "border-teal bg-teal/5" : "border-zinc-300 hover:border-teal hover:bg-light-grey"
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => validateAndSetFile(e.target.files?.[0] ?? null)}
            />
            <UploadCloud className="h-10 w-10 text-muted-text" />
            <div>
              <p className="font-medium text-dark-text">
                Drag a CSV file here, or click to browse
              </p>
              <p className="text-sm text-muted-text">.csv files only</p>
            </div>
          </div>

          {validationError && (
            <p className="banner-error">
              <AlertCircle className="h-4 w-4 shrink-0" />
              {validationError}
            </p>
          )}

          {file && !validationError && (
            <div className="card flex items-center justify-between p-4">
              <div className="flex items-center gap-3">
                <FileSpreadsheet className="h-8 w-8 text-teal" />
                <div>
                  <p className="font-medium text-dark-text">{file.name}</p>
                  <p className="text-sm text-muted-text">{formatBytes(file.size)}</p>
                </div>
              </div>
              <button
                onClick={() => setFile(null)}
                aria-label="Remove file"
                className="flex h-8 w-8 items-center justify-center rounded-md text-muted-text transition-colors duration-150 hover:bg-light-grey hover:text-error"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {uploadError && (
            <p className="banner-error">
              <AlertCircle className="h-4 w-4 shrink-0" />
              {uploadError}
            </p>
          )}

          <button
            onClick={handleImport}
            disabled={!file || !!validationError}
            className="btn-primary self-start"
          >
            <ArrowRight className="h-4 w-4" />
            Start import
          </button>
        </>
      )}

      {isBusy && (
        <div className="card flex flex-col items-center gap-4 px-6 py-14 text-center">
          <Spinner
            label={phase === "uploading" ? "Uploading file..." : "Importing products..."}
          />
          {phase === "processing" && (
            <>
              <p className="text-lg font-semibold text-navy">
                {processedCount.toLocaleString()} row{processedCount === 1 ? "" : "s"} processed
                so far
              </p>
              <p className="text-sm text-muted-text">
                This runs in the background - the total row count isn&apos;t known until the
                file finishes streaming.
              </p>
            </>
          )}
          {isSlow && (
            <p className="banner-warning">
              <Info className="h-4 w-4 shrink-0" />
              This is taking longer than usual for a large file. Still working - no need to
              retry.
            </p>
          )}
        </div>
      )}

      {phase === "completed" && (
        <div className="card flex flex-col items-center gap-4 px-6 py-12 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-success-bg">
            <CheckCircle2 className="h-7 w-7 text-success" />
          </div>
          <div>
            <h2 className="text-xl font-semibold text-navy">Import complete</h2>
            <p className="mt-1 text-sm text-muted-text">{file?.name}</p>
          </div>

          {resultUnconfirmed ? (
            <p className="banner-warning text-left">
              <Info className="h-4 w-4 shrink-0" />
              The import finished, but a temporary hiccup checking on its final status means
              the exact counts couldn&apos;t be confirmed here - this doesn&apos;t mean nothing
              happened. Check Product Catalog{usedBranchIdRef.current ? " or Inventory by Branch" : ""}{" "}
              to see what landed, or view this job&apos;s status again in a moment.
            </p>
          ) : (
            <>
              <div
                className={`grid w-full gap-4 ${
                  usedBranchIdRef.current && (result?.stockUpdatedCount ?? 0) > 0
                    ? "grid-cols-3"
                    : "grid-cols-2"
                }`}
              >
                <div className="rounded-lg bg-success-bg px-4 py-3">
                  <p className="text-2xl font-bold text-success">
                    {(result?.processedCount ?? processedCount).toLocaleString()}
                  </p>
                  <p className="text-sm text-success">
                    {usedBranchIdRef.current ? "New products" : "Imported"}
                  </p>
                </div>
                {usedBranchIdRef.current && (result?.stockUpdatedCount ?? 0) > 0 && (
                  <div className="rounded-lg bg-light-grey px-4 py-3">
                    <p className="text-2xl font-bold text-navy">
                      {(result?.stockUpdatedCount ?? 0).toLocaleString()}
                    </p>
                    <p className="text-sm text-muted-text">
                      Stock updated (existing products)
                    </p>
                  </div>
                )}
                <div
                  className={`rounded-lg px-4 py-3 ${
                    (result?.errorCount ?? 0) > 0 ? "bg-error-bg" : "bg-light-grey"
                  }`}
                >
                  <p
                    className={`text-2xl font-bold ${
                      (result?.errorCount ?? 0) > 0 ? "text-error" : "text-dark-text"
                    }`}
                  >
                    {(result?.errorCount ?? 0).toLocaleString()}
                  </p>
                  <p className={(result?.errorCount ?? 0) > 0 ? "text-error" : "text-muted-text"}>
                    Failed rows
                  </p>
                </div>
              </div>

              {usedBranchIdRef.current && (result?.stockUpdatedCount ?? 0) > 0 && (result?.processedCount ?? 0) === 0 && (
                <p className="banner-success text-left">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  No new products this run - every SKU already existed. That&apos;s expected
                  when re-running a file to seed a different branch&apos;s stock, and this
                  branch&apos;s stock was updated for all {result?.stockUpdatedCount} of them.
                </p>
              )}

              {(result?.errorCount ?? 0) > 0 && (
                <p className="banner-warning text-left">
                  <Info className="h-4 w-4 shrink-0" />
                  Some rows could not be imported - typically a missing name, a duplicate SKU, or
                  (if a branch was picked to seed opening stock) a quantity that isn&apos;t a
                  whole number. Fix them in the source file and re-import just those rows;
                  existing products are never overwritten.
                </p>
              )}
            </>
          )}

          <div className="flex gap-2">
            <button onClick={handleReset} className="btn-secondary">
              Import another file
            </button>
            <button onClick={() => router.push("/products")} className="btn-primary">
              View catalog
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {phase === "failed" && (
        <div className="card flex flex-col items-center gap-4 px-6 py-12 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-error-bg">
            <AlertCircle className="h-7 w-7 text-error" />
          </div>
          <div>
            <h2 className="text-xl font-semibold text-navy">Import failed</h2>
            <p className="mt-1 text-sm text-muted-text">{file?.name}</p>
          </div>
          <p className="banner-error text-left">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {failedReason}
          </p>
          <button onClick={handleReset} className="btn-primary">
            Try again
          </button>
        </div>
      )}
    </div>
    </DashboardLayout>
  );
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
