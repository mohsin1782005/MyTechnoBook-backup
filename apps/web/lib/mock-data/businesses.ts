export interface Business {
  id: string;
  name: string;
  subdomain: string;
  registeredDate: string;
  status: 'PENDING' | 'ACTIVE' | 'SUSPENDED';
  location: string;
  contactEmail: string;
  branchesCount: number;
  tillsCount: number;
}

export const mockBusinesses: Business[] = [
  {
    id: 'biz-1',
    name: 'SuperMart Retailers',
    subdomain: 'supermart',
    registeredDate: '2026-01-15',
    status: 'ACTIVE',
    location: 'New York, USA',
    contactEmail: 'admin@supermart.com',
    branchesCount: 5,
    tillsCount: 15
  },
  {
    id: 'biz-2',
    name: 'Apex Groceries Ltd',
    subdomain: 'apexgroceries',
    registeredDate: '2026-03-22',
    status: 'ACTIVE',
    location: 'London, UK',
    contactEmail: 'contact@apexgroceries.com',
    branchesCount: 3,
    tillsCount: 8
  },
  {
    id: 'biz-3',
    name: 'Pioneer Pharmacy',
    subdomain: 'pioneer',
    registeredDate: '2026-07-08',
    status: 'PENDING',
    location: 'Lahore, Pakistan',
    contactEmail: 'pioneerpharmacy@gmail.com',
    branchesCount: 1,
    tillsCount: 2
  },
  {
    id: 'biz-4',
    name: 'Metro Mega Stores',
    subdomain: 'metromega',
    registeredDate: '2025-11-04',
    status: 'SUSPENDED',
    location: 'Cape Town, South Africa',
    contactEmail: 'legal@metromega.co.za',
    branchesCount: 12,
    tillsCount: 48
  },
  {
    id: 'biz-5',
    name: 'Green Grocers Co',
    subdomain: 'greengrocers',
    registeredDate: '2026-07-09',
    status: 'PENDING',
    location: 'Toronto, Canada',
    contactEmail: 'hello@greengrocers.ca',
    branchesCount: 2,
    tillsCount: 4
  }
];
