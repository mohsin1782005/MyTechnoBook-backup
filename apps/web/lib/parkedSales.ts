// UI-MED-08: Park/hold sale. Client-only, localStorage-backed - no backend
// change needed, same "session-local, not synced" tier as the session
// token itself. A parked sale carries the full Product/Customer objects
// already in memory rather than just ids, so retrieving one doesn't need
// any network round-trip.
import type { Customer, Product } from "./types";

const STORAGE_KEY = "yourpos_parked_sales";

export interface ParkedCartLine {
  product: Product;
  quantity: number;
}

export interface ParkedSale {
  id: string;
  createdAt: number;
  label: string;
  cart: ParkedCartLine[];
  customer: Customer | null;
  paymentMethod: string;
}

export function getParkedSales(): ParkedSale[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as ParkedSale[]) : [];
  } catch {
    return [];
  }
}

function saveParkedSales(sales: ParkedSale[]) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(sales));
}

export function parkSale(sale: Omit<ParkedSale, "id" | "createdAt">): ParkedSale {
  const entry: ParkedSale = { ...sale, id: crypto.randomUUID(), createdAt: Date.now() };
  saveParkedSales([...getParkedSales(), entry]);
  return entry;
}

export function removeParkedSale(id: string) {
  saveParkedSales(getParkedSales().filter((s) => s.id !== id));
}
