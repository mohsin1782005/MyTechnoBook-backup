"use client";

// Section 4.3/4.4: one shared searchable-select primitive, reused by
// CustomerSelect and SupplierSelect (and any future entity picker) instead
// of every screen hand-rolling its own dropdown or search box. Fully
// controlled by `selected`/`onSelect` - the caller owns the selected
// entity, this component only owns the search box + results list. Same
// debounce (300ms) + AbortController + request-sequence-guard pattern
// already proven in POS's product/customer search (see CLAUDE.md "Frontend
// gotchas" - out-of-order responses).
import { useEffect, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import Spinner from "@/components/Spinner";

export interface SearchableEntity {
  id: string;
  name: string;
}

interface SearchableEntitySelectProps<T extends SearchableEntity> {
  selected: T | null;
  onSelect: (entity: T | null) => void;
  search: (query: string, signal: AbortSignal) => Promise<T[]>;
  getSubLabel?: (entity: T) => string | null;
  placeholder?: string;
  noResultsLabel?: (query: string) => string;
  disabled?: boolean;
  minChars?: number;
}

export default function SearchableEntitySelect<T extends SearchableEntity>({
  selected,
  onSelect,
  search,
  getSubLabel,
  placeholder = "Search by name...",
  noResultsLabel,
  disabled = false,
  minChars = 1,
}: SearchableEntitySelectProps<T>) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<T[]>([]);
  const [isSearching, setIsSearching] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const requestIdRef = useRef(0);

  useEffect(() => {
    // Section 4.3/4.4: the empty-query clear also happens inside the timeout
    // (not synchronously in the effect body) - same "no synchronous setState
    // before the first await inside the loader" rule as everywhere else in
    // this codebase (see CLAUDE.md "Frontend gotchas",
    // react-hooks/set-state-in-effect). Invisible to the user either way -
    // the results panel itself is gated on `query.trim()` in the JSX, so it
    // disappears immediately regardless of when `results` catches up.
    const timeoutId = setTimeout(() => {
      (async () => {
        if (!query.trim() || query.trim().length < minChars) {
          setResults([]);
          return;
        }
        const requestId = ++requestIdRef.current;
        abortRef.current?.abort();
        const controller = new AbortController();
        abortRef.current = controller;
        setIsSearching(true);
        try {
          const data = await search(query, controller.signal);
          if (requestId !== requestIdRef.current) return;
          setResults(data);
        } catch (err) {
          if (err instanceof DOMException && err.name === "AbortError") return;
          if (requestId !== requestIdRef.current) return;
          setResults([]);
        } finally {
          if (requestId === requestIdRef.current) setIsSearching(false);
        }
      })();
    }, 300);
    return () => clearTimeout(timeoutId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  function handleSelect(entity: T) {
    setQuery("");
    setResults([]);
    onSelect(entity);
  }

  if (selected) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-md border border-zinc-300 bg-light-grey px-3 py-2">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-dark-text">{selected.name}</p>
          {getSubLabel?.(selected) && (
            <p className="truncate text-xs text-muted-text">{getSubLabel(selected)}</p>
          )}
        </div>
        {!disabled && (
          <button
            type="button"
            onClick={() => onSelect(null)}
            aria-label="Clear selection"
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-muted-text transition-colors duration-150 hover:bg-white hover:text-error"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="relative">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-text" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={placeholder}
          disabled={disabled}
          className="input w-full pl-9 disabled:cursor-not-allowed disabled:opacity-60"
        />
      </div>
      {query.trim() && (
        <div className="card absolute z-10 mt-1 w-full overflow-hidden">
          {isSearching ? (
            <div className="px-3 py-3">
              <Spinner label="Searching..." />
            </div>
          ) : results.length === 0 ? (
            <div className="px-3 py-3 text-center text-sm text-muted-text">
              {noResultsLabel ? noResultsLabel(query) : `No matches for "${query}".`}
            </div>
          ) : (
            results.map((r, i) => (
              <button
                type="button"
                key={r.id}
                onClick={() => handleSelect(r)}
                className={`flex w-full items-center justify-between gap-2 border-t border-zinc-100 px-3 py-2 text-left transition-colors duration-150 first:border-t-0 hover:bg-light-grey ${
                  i % 2 === 1 ? "bg-light-grey/40" : "bg-white"
                }`}
              >
                <span className="truncate text-sm font-medium text-dark-text">{r.name}</span>
                {getSubLabel?.(r) && (
                  <span className="shrink-0 text-xs text-muted-text">{getSubLabel(r)}</span>
                )}
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
