"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { 
  LayoutDashboard, 
  History, 
  Package, 
  Users, 
  ShoppingBag, 
  GitMerge, 
  Building2 
} from "lucide-react";

interface SidebarProps {
  role?: "Cashier" | "Manager" | "Admin" | "Super-Admin";
}

export function Sidebar({ role = "Manager" }: SidebarProps) {
  const pathname = usePathname();

  // Define navigation links based on user role
  const getLinks = () => {
    switch (role) {
      case "Manager":
        return [
          {
            name: "Dashboard",
            href: "/dashboard",
            icon: LayoutDashboard,
          },
          {
            name: "Orders History",
            href: "/dashboard/orders",
            icon: History,
          },
          {
            name: "Stock Management",
            href: "/stock",
            icon: Package,
          },
        ];
      case "Admin":
        return [
          {
            name: "Dashboard",
            href: "/admin",
            icon: LayoutDashboard,
          },
          {
            name: "Staff Management",
            href: "/admin/staff",
            icon: Users,
          },
          {
            name: "Products Page",
            href: "/admin/products",
            icon: ShoppingBag,
          },
          {
            name: "Branches & Tills",
            href: "/admin/branches",
            icon: GitMerge,
          },
        ];
      case "Super-Admin":
        return [
          {
            name: "Businesses",
            href: "/super-admin",
            icon: Building2,
          },
        ];
      default:
        return [];
    }
  };

  const links = getLinks();

  if (links.length === 0) return null;

  return (
    <aside className="fixed top-16 left-0 bottom-0 w-64 bg-navy border-r border-teal-accent/20 z-30 select-none hidden md:flex flex-col justify-between py-6">
      <div className="flex flex-col space-y-1 px-4">
        {links.map((link) => {
          const Icon = link.icon;
          const isActive = pathname === link.href;

          return (
            <Link
              key={link.name}
              href={link.href}
              className={`flex items-center space-x-3 px-4 py-3 rounded-lg text-sm font-semibold tracking-wide transition-all duration-200 ${
                isActive
                  ? "bg-teal-accent text-white shadow-lg"
                  : "text-gray-300 hover:bg-white/5 hover:text-white"
              }`}
            >
              <Icon className={`h-5 w-5 ${isActive ? "text-white" : "text-teal-accent"}`} />
              <span>{link.name}</span>
            </Link>
          );
        })}
      </div>
      
      {/* Sidebar Footer info */}
      <div className="px-8 text-xs text-muted-text">
        <p>© 2026 YourPOS</p>
        <p className="mt-1">Version 1.0.0 (UI Prototype)</p>
      </div>
    </aside>
  );
}
