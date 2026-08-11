"use client";

// Section 4.3: shared searchable customer picker - search by name, phone,
// OR ID number, live against the server (paginated /customers?search=, same
// endpoint the Customers List already uses) rather than a plain <select>
// pre-loaded with only the first page of customers. Replaces one-off
// implementations across POS, Quotations, Gift Cards, and Cheques.
import SearchableEntitySelect from "@/components/SearchableEntitySelect";
import { apiFetch } from "@/lib/api";
import type { Customer, PaginatedCustomers } from "@/lib/types";

interface CustomerSelectProps {
  selected: Customer | null;
  onSelect: (customer: Customer | null) => void;
  placeholder?: string;
  disabled?: boolean;
}

export default function CustomerSelect({
  selected,
  onSelect,
  placeholder,
  disabled,
}: CustomerSelectProps) {
  return (
    <SearchableEntitySelect<Customer>
      selected={selected}
      onSelect={onSelect}
      disabled={disabled}
      placeholder={placeholder ?? "Search by name, phone, or ID number..."}
      noResultsLabel={(q) => `No customers found for "${q}".`}
      getSubLabel={(c) => c.phone || c.idNumber || null}
      search={async (query, signal) => {
        const result = await apiFetch<PaginatedCustomers>(
          `/customers?search=${encodeURIComponent(query)}&pageSize=8`,
          { signal },
        );
        return result.data;
      }}
    />
  );
}
