export interface OrderItem {
  productId: string;
  productName: string;
  quantity: number;
  unitPrice: number;
  subtotal: number;
}

export interface Order {
  id: string;
  dateTime: string;
  cashierName: string;
  itemsCount: number;
  paymentMethod: 'CASH' | 'CARD' | 'BANK ACCOUNT';
  totalAmount: number;
  items: OrderItem[];
}

export const mockOrders: Order[] = [
  {
    id: 'ORD-001',
    dateTime: '2026-07-10T14:32:00Z',
    cashierName: 'Sarah Connor',
    itemsCount: 3,
    paymentMethod: 'CASH',
    totalAmount: 11.20,
    items: [
      { productId: '1', productName: 'Bread 700g', quantity: 2, unitPrice: 2.50, subtotal: 5.00 },
      { productId: '2', productName: 'Full Cream Milk 2L', quantity: 1, unitPrice: 3.20, subtotal: 3.20 },
      { productId: '7', productName: 'Coca-Cola 330ml Can', quantity: 2, unitPrice: 1.20, subtotal: 2.40 }
    ]
  },
  {
    id: 'ORD-002',
    dateTime: '2026-07-10T15:15:00Z',
    cashierName: 'Sarah Connor',
    itemsCount: 1,
    paymentMethod: 'CARD',
    totalAmount: 5.50,
    items: [
      { productId: '3', productName: 'Cooking Oil 2L', quantity: 1, unitPrice: 5.50, subtotal: 5.50 }
    ]
  },
  {
    id: 'ORD-003',
    dateTime: '2026-07-10T16:04:00Z',
    cashierName: 'Jane Smith',
    itemsCount: 5,
    paymentMethod: 'BANK ACCOUNT',
    totalAmount: 18.39,
    items: [
      { productId: '1', productName: 'Bread 700g', quantity: 1, unitPrice: 2.50, subtotal: 2.50 },
      { productId: '2', productName: 'Full Cream Milk 2L', quantity: 2, unitPrice: 3.20, subtotal: 6.40 },
      { productId: '4', productName: 'Red Apples 1kg', quantity: 3, unitPrice: 1.99, subtotal: 5.97 },
      { productId: '8', productName: 'Potato Chips 150g', quantity: 2, unitPrice: 1.80, subtotal: 3.60 }
    ]
  },
  {
    id: 'ORD-004',
    dateTime: '2026-07-09T11:22:00Z',
    cashierName: 'Jane Smith',
    itemsCount: 2,
    paymentMethod: 'CARD',
    totalAmount: 5.39,
    items: [
      { productId: '4', productName: 'Red Apples 1kg', quantity: 1, unitPrice: 1.99, subtotal: 1.99 },
      { productId: '2', productName: 'Full Cream Milk 2L', quantity: 1, unitPrice: 3.20, subtotal: 3.20 }
    ]
  },
  {
    id: 'ORD-005',
    dateTime: '2026-07-09T09:45:00Z',
    cashierName: 'Sarah Connor',
    itemsCount: 4,
    paymentMethod: 'CASH',
    totalAmount: 10.40,
    items: [
      { productId: '7', productName: 'Coca-Cola 330ml Can', quantity: 4, unitPrice: 1.20, subtotal: 4.80 },
      { productId: '3', productName: 'Cooking Oil 2L', quantity: 1, unitPrice: 5.50, subtotal: 5.50 }
    ]
  }
];
