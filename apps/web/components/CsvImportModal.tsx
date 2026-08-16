"use client";

// Tier 4 #3: shared by Customers and Suppliers list pages instead of each
// building its own near-identical upload-and-report modal - see
// csv-parse-buffer.util.ts on the backend for why these two imports are
// synchronous (no job polling like Product CSV Bulk Import's screen needs)
// and therefore fit comfortably in a modal instead of a dedicated page.
import { useRef, useState } from "react";
import { UploadCloud, FileSpreadsheet, X, CheckCircle2, AlertCircle, Info } from "lucide-react";
import Modal from "@/components/Modal";
import { getSession, clearSession } from "@/lib/auth";
import { ApiError } from "@/lib/api";

const API_URL = process.env.NEXT_PUBLIC_API_URL;

export interface CsvImportResult {
  createdCount: number;
  errorCount: number;
  errors: { row: number; reason: string }[];
}

export default function CsvImportModal({
  title,
  endpoint,
  expectedColumnsNote,
  onClose,
  onImported,
}: {
  title: string;
  endpoint: string;
  expectedColumnsNote: string;
  onClose: () => void;
  onImported: () => Promise<void> | void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CsvImportResult | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  function validateAndSetFile(candidate: File | null) {
    setError(null);
    if (!candidate) return;
    if (!candidate.name.toLowerCase().endsWith(".csv")) {
      setError("Please choose a .csv file.");
      return;
    }
    if (candidate.size === 0) {
      setError("This file is empty.");
      return;
    }
    setFile(candidate);
  }

  async function handleImport() {
    if (!file) return;
    setError(null);
    setIsSubmitting(true);

    try {
      const formData = new FormData();
      formData.append("file", file);

      // Not apiFetch: it always forces Content-Type: application/json, which
      // breaks a multipart upload - same reason products/import/page.tsx
      // uses a direct fetch instead.
      const session = getSession();
      const res = await fetch(`${API_URL}${endpoint}`, {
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
        throw new ApiError(res.status, data?.message || "Import failed.");
      }

      setResult(data as CsvImportResult);
      await onImported();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not import this file.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Modal title={title} onClose={onClose}>
      <div className="flex flex-col gap-4">
        {!result && (
          <>
            <p className="banner-warning">
              <Info className="h-4 w-4 shrink-0" />
              {expectedColumnsNote}
            </p>

            <div
              onClick={() => fileInputRef.current?.click()}
              className="card flex cursor-pointer flex-col items-center gap-2 border-2 border-dashed border-zinc-300 px-6 py-10 text-center transition-colors duration-150 hover:border-teal hover:bg-light-grey"
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,text/csv"
                className="hidden"
                onChange={(e) => validateAndSetFile(e.target.files?.[0] ?? null)}
              />
              <UploadCloud className="h-8 w-8 text-muted-text" />
              <p className="text-sm font-medium text-dark-text">
                Click to choose a CSV file
              </p>
            </div>

            {file && (
              <div className="card flex items-center justify-between p-3">
                <div className="flex items-center gap-2">
                  <FileSpreadsheet className="h-5 w-5 text-teal" />
                  <span className="text-sm text-dark-text">{file.name}</span>
                </div>
                <button
                  onClick={() => setFile(null)}
                  aria-label="Remove file"
                  className="flex h-7 w-7 items-center justify-center rounded-md text-muted-text transition-colors duration-150 hover:bg-light-grey hover:text-error"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            )}

            {error && (
              <p className="banner-error">
                <AlertCircle className="h-4 w-4 shrink-0" />
                {error}
              </p>
            )}

            <div className="flex justify-end gap-2">
              <button type="button" onClick={onClose} className="btn-secondary">
                Cancel
              </button>
              <button
                type="button"
                onClick={handleImport}
                disabled={!file || isSubmitting}
                className="btn-primary disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isSubmitting ? "Importing..." : "Import"}
              </button>
            </div>
          </>
        )}

        {result && (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="rounded-lg bg-success-bg px-4 py-3">
                <p className="text-2xl font-bold text-success">{result.createdCount}</p>
                <p className="text-sm text-success">Created</p>
              </div>
              <div
                className={`rounded-lg px-4 py-3 ${
                  result.errorCount > 0 ? "bg-error-bg" : "bg-light-grey"
                }`}
              >
                <p
                  className={`text-2xl font-bold ${
                    result.errorCount > 0 ? "text-error" : "text-dark-text"
                  }`}
                >
                  {result.errorCount}
                </p>
                <p className={result.errorCount > 0 ? "text-error" : "text-muted-text"}>
                  Failed rows
                </p>
              </div>
            </div>

            {result.errors.length > 0 && (
              <div className="max-h-48 overflow-y-auto rounded-md border border-zinc-200">
                <table className="w-full text-left text-xs">
                  <thead className="bg-light-grey text-muted-text">
                    <tr>
                      <th className="px-3 py-2">Row</th>
                      <th className="px-3 py-2">Reason</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.errors.map((e, i) => (
                      <tr key={i} className="border-t border-zinc-100">
                        <td className="px-3 py-1.5 text-dark-text">{e.row}</td>
                        <td className="px-3 py-1.5 text-muted-text">{e.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="flex justify-end">
              <button type="button" onClick={onClose} className="btn-primary">
                <CheckCircle2 className="h-4 w-4" />
                Done
              </button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
