export interface Product {
  id: string;
  tenantId: string;
  name: string;
  sku: string | null;
  barcode: string | null;
  unitPrice: string;
  category: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PaginatedProducts {
  data: Product[];
  total: number;
  page: number;
  pageSize: number;
}

export interface UnitOfMeasure {
  id: string;
  name: string;
  conversionToBase: string;
  isBaseUnit: boolean;
}

export interface ProductBatch {
  id: string;
  batchNumber: string;
  quantity: number;
  expiryDate: string | null;
  receivedAt: string;
}

export interface ProductSerial {
  id: string;
  serialNumber: string;
  status: "IN_STOCK" | "SOLD" | "RETURNED" | "TRANSFERRED";
  branchId: string;
}

export interface Till {
  id: string;
  branchId: string;
  label: string;
}

export interface Branch {
  id: string;
  name: string;
  location: string | null;
  tills: Till[];
}

export interface Customer {
  id: string;
  name: string;
  phone: string | null;
  creditLimit: string;
  isActive: boolean;
}

export type RealPaymentMethod = "CASH" | "CARD" | "BANK" | "CREDIT";

export interface GiftCard {
  id: string;
  code: string;
  currentBalance: string;
  status: "ACTIVE" | "REDEEMED" | "EXPIRED" | "CANCELLED";
  expiryDate: string | null;
}

export interface Order {
  id: string;
  tenantId: string;
  branchId: string;
  tillId: string;
  cashierId: string;
  customerId: string | null;
  status: string;
  paymentMethod: RealPaymentMethod;
  totalAmount: string;
  createdAt: string;
}
