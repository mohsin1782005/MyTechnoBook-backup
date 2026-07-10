export interface Till {
  id: string;
  label: string;
  status: 'ACTIVE' | 'INACTIVE';
}

export interface Branch {
  id: string;
  name: string;
  location: string;
  tillsCount: number;
  tills: Till[];
}

export const mockBranches: Branch[] = [
  {
    id: '1',
    name: 'Downtown Main Branch',
    location: '123 Main Street, City Centre',
    tillsCount: 3,
    tills: [
      { id: '1-1', label: 'Counter 1', status: 'ACTIVE' },
      { id: '1-2', label: 'Counter 2', status: 'ACTIVE' },
      { id: '1-3', label: 'Counter 3', status: 'INACTIVE' }
    ]
  },
  {
    id: '2',
    name: 'Waterfront Branch',
    location: 'Suite 4A, Waterfront Marina',
    tillsCount: 2,
    tills: [
      { id: '2-1', label: 'Counter 1', status: 'ACTIVE' },
      { id: '2-2', label: 'Counter 2', status: 'ACTIVE' }
    ]
  },
  {
    id: '3',
    name: 'Northside Mall Outlet',
    location: 'Shop 45, Northside Galleria',
    tillsCount: 4,
    tills: [
      { id: '3-1', label: 'Counter 1', status: 'ACTIVE' },
      { id: '3-2', label: 'Counter 2', status: 'ACTIVE' },
      { id: '3-3', label: 'Counter 3', status: 'ACTIVE' },
      { id: '3-4', label: 'Counter 4', status: 'INACTIVE' }
    ]
  }
];
