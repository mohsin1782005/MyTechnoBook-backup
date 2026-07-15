"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { 
  ArrowLeft, 
  Search, 
  Edit, 
  ChevronLeft, 
  ChevronRight,
  Info 
} from "lucide-react";
import { Navbar } from "@/components/shared/Navbar";
import { Sidebar } from "@/components/shared/Sidebar";
import { Modal } from "@/components/shared/Modal";
import { mockProducts, Product } from "@/lib/mock-data/products";
import { LoadingSpinner } from "@/components/shared/LoadingSpinner";

interface EditProductInputs {
  name: string;
  sku: string;
  barcode: string;
  unitPrice: number;
  category: string;
}

export default function AdminProductsPage() {
  const router = useRouter();

  // State Management
  const [productsList, setProductsList] = useState<Product[]>(() => {
    // Add a mock product with no barcode to test the red "Not set" indicator
    const list = [...mockProducts];
    list.push({
      id: "no-bc",
      name: "Imported Olive Oil (No Barcode)",
      sku: "COK-OLV-011",
      barcode: "",
      unitPrice: 12.99,
      category: "Cooking",
      quantity: 15
    });
    return list;
  });
  const [searchTerm, setSearchTerm] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("ALL");
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [actionLoading, setActionLoading] = useState(false);

  // Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 5;
  const totalCountMock = 30000;

  // Form hooks for edit product
  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors },
  } = useForm<EditProductInputs>();

  const handleEditClick = (product: Product) => {
    setSelectedProduct(product);
    setValue("name", product.name);
    setValue("sku", product.sku);
    setValue("barcode", product.barcode);
    setValue("unitPrice", product.unitPrice);
    setValue("category", product.category);
    setIsEditOpen(true);
  };

  const onSaveProduct = async (data: EditProductInputs) => {
    if (!selectedProduct) return;
    setActionLoading(true);

    // Simulate database write delay
    await new Promise((resolve) => setTimeout(resolve, 800));

    setProductsList((prev) =>
      prev.map((p) =>
        p.id === selectedProduct.id
          ? {
              ...p,
              name: data.name,
              sku: data.sku,
              barcode: data.barcode,
              unitPrice: Number(data.unitPrice),
              category: data.category,
            }
          : p
      )
    );

    setActionLoading(false);
    setIsEditOpen(false);
    setSelectedProduct(null);
  };

  // Extract unique categories
  const categories = ["ALL", ...new Set(productsList.map((p) => p.category))];

  // Filter listings
  const filteredProducts = productsList.filter((product) => {
    const matchesSearch =
      product.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      product.barcode.includes(searchTerm) ||
      product.sku.toLowerCase().includes(searchTerm.toLowerCase());

    const matchesCategory =
      categoryFilter === "ALL" || product.category === categoryFilter;

    return matchesSearch && matchesCategory;
  });

  // Pages counts
  const totalPages = Math.ceil(filteredProducts.length / itemsPerPage);
  const indexOfLastItem = currentPage * itemsPerPage;
  const indexOfFirstItem = indexOfLastItem - itemsPerPage;
  const currentItems = filteredProducts.slice(indexOfFirstItem, indexOfLastItem);

  const nextPage = () => {
    if (currentPage < totalPages) setCurrentPage((prev) => prev + 1);
  };

  const prevPage = () => {
    if (currentPage > 1) setCurrentPage((prev) => prev - 1);
  };

  return (
    <div className="flex flex-col min-h-screen bg-light-grey">
      
      {/* Top Navbar */}
      <Navbar
        businessName="YourPOS Retail"
        userName="Muhammad Mohsin"
        role="Admin"
      />

      <div className="flex flex-1 pt-16">
        {/* Left Sidebar */}
        <Sidebar role="Admin" />

        {/* Main Content Area */}
        <div className="flex-1 md:pl-64 w-full">
          <main className="p-8 space-y-8 max-w-[1400px] mx-auto w-full">
          
          {/* Header Row */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 select-none">
            <div className="flex items-center space-x-3">
              <button
                onClick={() => router.push("/admin")}
                className="p-2 bg-white rounded-lg hover:bg-gray-100 border border-gray-200 transition-colors cursor-pointer"
                title="Return to Admin Dashboard"
              >
                <ArrowLeft className="h-5 w-5 text-dark-text" />
              </button>
              <div>
                <h1 className="text-2xl font-extrabold text-navy tracking-tight">Products Catalog</h1>
                <p className="text-xs text-muted-text">Total Catalog Size: {totalCountMock.toLocaleString()} products</p>
              </div>
            </div>
          </div>

          {/* Filtering and Search Section */}
          <div className="bg-white p-4 rounded-xl border border-teal-accent/10 shadow-sm grid grid-cols-1 sm:grid-cols-3 gap-4 select-none">
            
            {/* Search inputs */}
            <div className="sm:col-span-2 relative">
              <span className="absolute inset-y-0 left-0 flex items-center pl-3">
                <Search className="h-5 w-5 text-muted-text" />
              </span>
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => {
                  setSearchTerm(e.target.value);
                  setCurrentPage(1);
                }}
                placeholder="Search catalog by product name, SKU or barcode..."
                className="w-full pl-10 pr-4 py-2.5 bg-light-grey rounded-lg border border-gray-200 focus:outline-none focus:border-teal-accent text-sm font-medium text-dark-text"
              />
            </div>

            {/* Category selection */}
            <div className="relative">
              <select
                value={categoryFilter}
                onChange={(e) => {
                  setCategoryFilter(e.target.value);
                  setCurrentPage(1);
                }}
                className="w-full p-2.5 bg-light-grey rounded-lg border border-gray-200 focus:outline-none focus:border-teal-accent text-sm font-semibold text-dark-text"
              >
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {c === "ALL" ? "All Categories" : c}
                  </option>
                ))}
              </select>
            </div>

          </div>

          {/* Table Container */}
          <div className="bg-white rounded-2xl border border-teal-accent/10 shadow-sm overflow-hidden select-none">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-light-grey text-navy text-xs font-extrabold uppercase tracking-wider border-b border-gray-200">
                    <th className="px-6 py-4">Product Name</th>
                    <th className="px-6 py-4">SKU</th>
                    <th className="px-6 py-4">Barcode</th>
                    <th className="px-6 py-4">Category</th>
                    <th className="px-6 py-4 text-right">Unit Price</th>
                    <th className="px-6 py-4 text-right">Combined Stock</th>
                    <th className="px-6 py-4 text-center">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 text-sm">
                  {currentItems.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="text-center py-12 text-muted-text font-semibold">
                        No products match the filters.
                      </td>
                    </tr>
                  ) : (
                    currentItems.map((product, idx) => (
                      <tr 
                        key={product.id} 
                        className={`hover:bg-teal-accent/5 transition-colors ${
                          idx % 2 === 0 ? "bg-white" : "bg-light-grey"
                        }`}
                      >
                        <td className="px-6 py-4 font-bold text-dark-text">{product.name}</td>
                        <td className="px-6 py-4 font-mono text-xs text-muted-text">{product.sku}</td>
                        <td className="px-6 py-4">
                          {product.barcode ? (
                            <span className="font-mono text-xs text-dark-text">{product.barcode}</span>
                          ) : (
                            <span className="text-xs font-extrabold text-error-red">Not set</span>
                          )}
                        </td>
                        <td className="px-6 py-4 font-medium text-dark-text">{product.category}</td>
                        <td className="px-6 py-4 text-right font-extrabold text-teal-accent">
                          ${product.unitPrice.toFixed(2)}
                        </td>
                        <td className="px-6 py-4 text-right font-extrabold text-navy">
                          {product.quantity} units
                        </td>
                        <td className="px-6 py-4 text-center">
                          <button
                            onClick={() => handleEditClick(product)}
                            className="inline-flex items-center space-x-1 px-3.5 py-1.5 bg-white hover:bg-teal-accent hover:text-white border border-teal-accent/20 text-teal-accent font-bold text-xs rounded-lg transition-colors cursor-pointer"
                          >
                            <Edit className="h-3.5 w-3.5" />
                            <span>Edit</span>
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination Controls */}
            {totalPages > 1 && (
              <div className="p-4 border-t border-gray-100 bg-white flex items-center justify-between">
                <span className="text-xs font-semibold text-muted-text">
                  Showing {indexOfFirstItem + 1} to {Math.min(indexOfLastItem, filteredProducts.length)} of {filteredProducts.length} entries (Simulated {totalCountMock.toLocaleString()} total)
                </span>
                
                <div className="flex items-center space-x-2">
                  <button
                    onClick={prevPage}
                    disabled={currentPage === 1}
                    className="p-1.5 border border-gray-200 rounded-md hover:bg-light-grey disabled:opacity-30 disabled:hover:bg-white text-dark-text transition-colors"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <span className="text-xs font-extrabold text-navy px-3">
                    Page {currentPage} of {totalPages}
                  </span>
                  <button
                    onClick={nextPage}
                    disabled={currentPage === totalPages}
                    className="p-1.5 border border-gray-200 rounded-md hover:bg-light-grey disabled:opacity-30 disabled:hover:bg-white text-dark-text transition-colors"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Informational Footnote */}
          <div className="bg-light-grey border border-gray-200 p-4 rounded-xl flex items-center space-x-3 select-none">
            <Info className="h-5 w-5 text-teal-accent shrink-0" />
            <span className="text-xs font-semibold text-muted-text">
              To update barcodes and catalog details in bulk, contact the system administrator.
            </span>
          </div>

          </main>
        </div>
      </div>

      {/* Edit Product Modal */}
      <Modal isOpen={isEditOpen} onClose={() => setIsEditOpen(false)} title="Edit Product Details">
        <form onSubmit={handleSubmit(onSaveProduct)} className="space-y-4 font-sans text-sm select-none">
          <div className="space-y-1">
            <label className="text-xs font-bold text-dark-text block">Product Name</label>
            <input
              type="text"
              className={`w-full p-2.5 bg-light-grey rounded-lg border text-sm font-semibold focus:outline-none ${
                errors.name ? "border-error-red" : "border-gray-200 focus:border-teal-accent"
              }`}
              {...register("name", { required: true })}
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1">
              <label className="text-xs font-bold text-dark-text block">SKU</label>
              <input
                type="text"
                className={`w-full p-2.5 bg-light-grey rounded-lg border text-sm font-semibold focus:outline-none ${
                  errors.sku ? "border-error-red" : "border-gray-200 focus:border-teal-accent"
                }`}
                {...register("sku", { required: true })}
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-bold text-dark-text block">Barcode</label>
              <input
                type="text"
                placeholder="e.g. 600XXXXXXXXXX"
                className="w-full p-2.5 bg-light-grey rounded-lg border border-gray-200 text-sm font-semibold focus:outline-none focus:border-teal-accent"
                {...register("barcode")}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1">
              <label className="text-xs font-bold text-dark-text block">Unit Price ($)</label>
              <input
                type="number"
                step="0.01"
                className={`w-full p-2.5 bg-light-grey rounded-lg border text-sm font-semibold focus:outline-none ${
                  errors.unitPrice ? "border-error-red" : "border-gray-200 focus:border-teal-accent"
                }`}
                {...register("unitPrice", { required: true, min: 0.01 })}
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-bold text-dark-text block">Category</label>
              <input
                type="text"
                className={`w-full p-2.5 bg-light-grey rounded-lg border text-sm font-semibold focus:outline-none ${
                  errors.category ? "border-error-red" : "border-gray-200 focus:border-teal-accent"
                }`}
                {...register("category", { required: true })}
              />
            </div>
          </div>

          <div className="flex justify-end space-x-3 pt-4 border-t border-light-grey">
            <button
              type="button"
              onClick={() => setIsEditOpen(false)}
              className="py-2.5 px-5 bg-white border border-gray-200 text-dark-text font-bold text-xs rounded-lg transition-colors cursor-pointer hover:bg-light-grey"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={actionLoading}
              className="flex items-center space-x-1.5 py-2.5 px-5 bg-teal-accent hover:bg-teal-accent/90 text-white font-bold text-xs rounded-lg shadow-sm transition-colors cursor-pointer"
            >
              {actionLoading ? <LoadingSpinner size="sm" light /> : null}
              <span>Save Changes</span>
            </button>
          </div>
        </form>
      </Modal>

    </div>
  );
}
