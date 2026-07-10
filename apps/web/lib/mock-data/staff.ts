export interface StaffMember {
  id: string;
  name: string;
  email: string;
  role: 'Manager' | 'Cashier' | 'Admin' | 'Super-Admin';
  branchAssigned: string; // Branch name or "All"
  status: 'ACTIVE' | 'SUSPENDED';
}

export const mockStaff: StaffMember[] = [
  {
    id: '1',
    name: 'Sarah Connor',
    email: 'sarah@yourpos.com',
    role: 'Cashier',
    branchAssigned: 'Downtown Main Branch',
    status: 'ACTIVE'
  },
  {
    id: '2',
    name: 'John Doe',
    email: 'john@yourpos.com',
    role: 'Manager',
    branchAssigned: 'Downtown Main Branch',
    status: 'ACTIVE'
  },
  {
    id: '3',
    name: 'Jane Smith',
    email: 'jane@yourpos.com',
    role: 'Cashier',
    branchAssigned: 'Waterfront Branch',
    status: 'ACTIVE'
  },
  {
    id: '4',
    name: 'Alice Johnson',
    email: 'alice@yourpos.com',
    role: 'Manager',
    branchAssigned: 'Waterfront Branch',
    status: 'ACTIVE'
  },
  {
    id: '5',
    name: 'Bob Miller',
    email: 'bob@yourpos.com',
    role: 'Cashier',
    branchAssigned: 'Northside Mall Outlet',
    status: 'SUSPENDED'
  },
  {
    id: '6',
    name: 'Muhammad Mohsin',
    email: 'mohsin@yourpos.com',
    role: 'Admin',
    branchAssigned: 'All',
    status: 'ACTIVE'
  }
];
