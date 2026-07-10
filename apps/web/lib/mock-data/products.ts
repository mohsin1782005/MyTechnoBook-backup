export interface Product {
  id: string;
  name: string;
  sku: string;
  barcode: string;
  unitPrice: number;
  category: string;
  quantity: number; // Stock level
}

export const mockProducts: Product[] = [
  { id: '1', name: 'Bread 700g', sku: 'BAK-BRD-001', barcode: '6001069402261', unitPrice: 2.50, category: 'Bakery', quantity: 45 },
  { id: '2', name: 'Full Cream Milk 2L', sku: 'DRY-MLK-002', barcode: '6001234567890', unitPrice: 3.20, category: 'Dairy', quantity: 12 },
  { id: '3', name: 'Cooking Oil 2L', sku: 'COK-OIL-003', barcode: '6009876543210', unitPrice: 5.50, category: 'Cooking', quantity: 3 },
  { id: '4', name: 'Red Apples 1kg', sku: 'PRD-APL-004', barcode: '6001112223334', unitPrice: 1.99, category: 'Produce', quantity: 120 },
  { id: '5', name: 'Organic Bananas 1kg', sku: 'PRD-BAN-005', barcode: '6002223334445', unitPrice: 1.49, category: 'Produce', quantity: 0 }, // Out of stock
  { id: '6', name: 'Cheddar Cheese 500g', sku: 'DRY-CHS-006', barcode: '6003334445556', unitPrice: 4.80, category: 'Dairy', quantity: 8 }, // Low stock
  { id: '7', name: 'Coca-Cola 330ml Can', sku: 'BEV-COK-007', barcode: '6004445556667', unitPrice: 1.20, category: 'Beverages', quantity: 200 },
  { id: '8', name: 'Potato Chips 150g', sku: 'SNK-CHP-008', barcode: '6005556667778', unitPrice: 1.80, category: 'Snacks', quantity: 65 },
  { id: '9', name: 'Dishwashing Liquid 750ml', sku: 'HSH-DSH-009', barcode: '6006667778889', unitPrice: 2.99, category: 'Household', quantity: 22 },
  { id: '10', name: 'Toilet Paper 9 Roll', sku: 'HSH-TLP-010', barcode: '6007778889990', unitPrice: 4.50, category: 'Household', quantity: 5 } // Low stock
];
