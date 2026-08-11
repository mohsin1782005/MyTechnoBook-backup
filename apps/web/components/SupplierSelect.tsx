"use client";

// Section 4.4: shared searchable supplier picker, same pattern as
// CustomerSelect. Suppliers have no server-side search endpoint (GET
// /suppliers returns the tenant's full list, capped at 500 - see
// suppliers.service.ts's own comment on that cap), so this fetches once per
// mount and filters client-side by name, contact person, or phone - that
// cap is small enough for this to be fine, unlike Customer which is
// genuinely paginated and needs a real server-side search.
import { useRef } from "react";
import SearchableEntitySelect from "@/components/SearchableEntitySelect";
import { apiFetch } from "@/lib/api";
import type { Supplier } from "@/lib/types";

interface SupplierSelectProps {
  selected: Supplier | null;
  onSelect: (supplier: Supplier | null) => void;
  placeholder?: string;
  disabled?: boolean;
}

export default function SupplierSelect({
  selected,
  onSelect,
  placeholder,
  disabled,
}: SupplierSelectProps) {
  const cacheRef = useRef<Supplier[] | null>(null);

  async function search(query: string, signal: AbortSignal): Promise<Supplier[]> {
    if (!cacheRef.current) {
      cacheRef.current = await apiFetch<Supplier[]>("/suppliers", { signal });
    }
    const q = query.trim().toLowerCase();
    return cacheRef.current
      .filter(
        (s) =>
          s.name.toLowerCase().includes(q) ||
          (s.contactPerson ?? "").toLowerCase().includes(q) ||
          (s.phone ?? "").toLowerCase().includes(q),
      )
      .slice(0, 8);
  }

  return (
    <SearchableEntitySelect<Supplier>
      selected={selected}
      onSelect={onSelect}
      disabled={disabled}
      placeholder={placeholder ?? "Search by name or contact person..."}
      noResultsLabel={(q) => `No suppliers found for "${q}".`}
      getSubLabel={(s) => s.contactPerson || s.phone || null}
      search={search}
    />
  );
}
