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
