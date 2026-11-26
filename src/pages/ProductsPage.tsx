import React, { useEffect, useState, useCallback } from 'react';
import DashboardLayout from '../components/DashboardLayout';
import DataTable from '../components/DataTable';
import Modal from '../components/Modal';
import ConfirmModal from '../components/ConfirmModal';
import { Plus, Search, Edit2, Trash2, Package, RefreshCw, Tag, Eye } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { toast } from 'react-toastify';
import api from '../lib/api';
import { Product, Category, Unit } from '../types';

// ── Types ──────────────────────────────────────────────────────────────────────
interface ProductForm {
  name: string;
  sku?: string;
  barcode?: string;
  description?: string;
  brand?: string;
  categoryId?: string;
  unitId: string;
  costPrice?: string;
  sellingPrice?: string;
  wholesalePrice?: string;
  reorderLevel?: string;
  minimumStock?: string;
  maximumStock?: string;
  trackingMode: NonNullable<Product['trackingMode']>;
}

const PAGE_SIZE = 20;
const decimalMoneyPattern = /^\d{1,16}(?:\.\d{1,4})?$/;
const decimalQuantityPattern = /^\d{1,16}(?:\.\d{1,3})?$/;

// ── Error helpers ──────────────────────────────────────────────────────────────
function extractErrorMessage(err: any, fallback: string): string {
  if (err?.code === 'ECONNABORTED' || err?.message?.includes('timeout')) {
    return 'Backend took too long to respond. Please try again.';
  }
  if (err?.message === 'Network Error' || !err?.response) {
    return 'Unable to reach the server. Check your connection.';
  }
  const d = err?.response?.data;
  if (!d) return err?.message || fallback;
  if (Array.isArray(d.errors) && d.errors.length > 0) {
    return d.errors
      .map((e: any) => (e.field ? `${e.field}: ${e.message}` : e.message ?? JSON.stringify(e)))
      .join('; ');
  }
  if (typeof d.message === 'string' && d.message) return d.message;
  if (typeof d.error === 'string' && d.error) return d.error;
  return fallback;
}

// ── Component ──────────────────────────────────────────────────────────────────
export default function ProductsPage() {
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [units, setUnits] = useState<Unit[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [activeFilter, setActiveFilter] = useState('');
  const [sortBy, setSortBy] = useState('');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState<number | null>(null);
  const [totalItems, setTotalItems] = useState<number | null>(null);
  const [barcodeSearch, setBarcodeSearch] = useState('');
  const [lookingUpBarcode, setLookingUpBarcode] = useState(false);
  const [showDetailModal, setShowDetailModal] = useState(false);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [viewingProduct, setViewingProduct] = useState<Product | null>(null);

  // Modal state
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [productToArchive, setProductToArchive] = useState<Product | null>(null);
  const [archiving, setArchiving] = useState(false);

  const { register, handleSubmit, reset, setError, formState: { errors } } = useForm<ProductForm>({
    defaultValues: {
      name: '',
      sku: '',
      barcode: '',
      description: '',
      brand: '',
      categoryId: '',
      unitId: '',
      costPrice: '',
      sellingPrice: '',
      wholesalePrice: '',
      reorderLevel: '0',
      minimumStock: '0',
      maximumStock: '',
      trackingMode: 'NONE',
    },
  });

  // ── 1. GET /products ──────────────────────────────────────────────────────────
  const fetchProducts = useCallback(async () => {
    setLoading(true);
    try {
      const params: Record<string, string | number> = { page, pageSize: PAGE_SIZE };
      if (search.trim()) params.search = search.trim();
      if (categoryFilter) params.categoryId = categoryFilter;
      if (activeFilter) params.active = activeFilter;
      if (sortBy) {
        params.sortBy = sortBy;
        params.sortOrder = sortOrder;
      }

      const { data } = await api.get('/products', { params });
      const result = data?.data ?? data;
      const list: Product[] = Array.isArray(result) ? result : result?.data ?? [];
      const meta = data?.meta ?? result?.meta;
      setProducts(Array.isArray(list) ? list : []);
      setTotalPages(Number.isInteger(meta?.totalPages) ? meta.totalPages : null);
      setTotalItems(Number.isInteger(meta?.totalItems) ? meta.totalItems : null);
    } catch (err: any) {
      toast.error(extractErrorMessage(err, 'Failed to load products'));
    } finally {
      setLoading(false);
    }
  }, [search, categoryFilter, activeFilter, sortBy, sortOrder, page]);

  useEffect(() => {
    fetchProducts();
  }, [fetchProducts]);

  // Load categories & units (these endpoints take NO query parameters)
  useEffect(() => {
    api
      .get('/categories')
      .then(({ data }) => {
        const list = Array.isArray(data) ? data : data?.data?.data ?? data?.data ?? [];
        setCategories(Array.isArray(list) ? list : []);
      })
      .catch((err) => toast.error(extractErrorMessage(err, 'Failed to load product categories')));

    api
      .get('/units')
      .then(({ data }) => {
        const list = Array.isArray(data) ? data : data?.data?.data ?? data?.data ?? [];
        setUnits(Array.isArray(list) ? list : []);
      })
      .catch((err) => toast.error(extractErrorMessage(err, 'Failed to load units of measure')));
  }, []);

  // ── 2. Open modals ────────────────────────────────────────────────────────────
  const openCreate = () => {
    setEditing(null);
    reset({
      name: '',
      sku: '',
      barcode: '',
      description: '',
      brand: '',
      categoryId: '',
      unitId: units[0]?.id || '',
      costPrice: '',
      sellingPrice: '',
      wholesalePrice: '',
      reorderLevel: '0',
      minimumStock: '0',
      maximumStock: '',
      trackingMode: 'NONE',
    });
    setShowModal(true);
  };

  const openEdit = (p: Product) => {
    setEditing(p);
    reset({
      name: p.name,
      sku: p.sku ?? '',
      barcode: p.barcode ?? '',
      description: p.description ?? '',
      brand: p.brand ?? '',
      categoryId: p.categoryId ?? '',
      unitId: p.unitId ?? '',
      costPrice: String(p.purchaseCost ?? p.costPrice ?? ''),
      sellingPrice: String(p.sellingPrice ?? ''),
      wholesalePrice: String(p.wholesalePrice ?? ''),
      reorderLevel: String(p.reorderLevel ?? '0'),
      minimumStock: String(p.minimumStock ?? '0'),
      maximumStock: p.maximumStock ?? '',
      trackingMode: p.trackingMode ?? 'NONE',
    });
    setShowModal(true);
  };

  const openProductDetails = async (product: Product) => {
    setViewingProduct(product);
    setShowDetailModal(true);
    setLoadingDetail(true);
    try {
      const { data } = await api.get(`/products/${product.id}`);
      const detail = data?.data?.product ?? data?.data ?? data;
      if (detail?.id) {
        setViewingProduct(detail);
      }
    } catch (err: any) {
      toast.error(extractErrorMessage(err, 'Could not load product details'));
    } finally {
      setLoadingDetail(false);
    }
  };

  const lookupBarcode = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const barcode = barcodeSearch.trim();
    if (!barcode) {
      toast.error('Enter a barcode to search');
      return;
    }

    setLookingUpBarcode(true);
    try {
      const { data } = await api.get(`/products/barcode/${encodeURIComponent(barcode)}`);
      const product = data?.data?.product ?? data?.data ?? data;
      if (!product?.id) {
        throw new Error('The server returned an invalid product response.');
      }
      setViewingProduct(product);
      setShowDetailModal(true);
    } catch (err: any) {
      toast.error(extractErrorMessage(err, 'Could not find a product with that barcode'));
    } finally {
      setLookingUpBarcode(false);
    }
  };

  const onSubmit = async (form: ProductForm) => {
    setSubmitting(true);

    const payload: Record<string, string | null> = {
      name: form.name.trim(),
      unitId: form.unitId,
      trackingMode: form.trackingMode,
    };

    const cleanSelling = form.sellingPrice?.trim() ?? '';
    const cleanCost = form.costPrice?.trim() ?? '';
    const cleanWholesale = form.wholesalePrice?.trim() ?? '';
    const priceFields: Array<[string, string, string | undefined]> = [
      ['sellingPrice', cleanSelling, editing?.sellingPrice],
      ['purchaseCost', cleanCost, editing?.purchaseCost ?? editing?.costPrice],
      ['wholesalePrice', cleanWholesale, editing?.wholesalePrice],
    ];
    priceFields.forEach(([field, value, previous]) => {
      if (value && (!editing || value !== String(previous ?? ''))) {
        payload[field] = value;
      }
    });

    payload.reorderLevel = form.reorderLevel?.trim() || '0';
    payload.minimumStock = form.minimumStock?.trim() || '0';
    if (form.maximumStock?.trim()) {
      payload.maximumStock = form.maximumStock.trim();
    } else if (editing) {
      payload.maximumStock = null;
    }

    if (form.sku?.trim()) payload.sku = form.sku.trim();
    if (form.barcode?.trim() || editing) payload.barcode = form.barcode?.trim() || null;
    if (form.description?.trim() || editing) payload.description = form.description?.trim() || null;
    if (form.brand?.trim() || editing) payload.brand = form.brand?.trim() || null;
    if (form.categoryId?.trim() || editing) payload.categoryId = form.categoryId?.trim() || null;

    try {
      if (editing) {
        await api.patch(`/products/${editing.id}`, payload);
        toast.success(`Product "${payload.name}" updated successfully`);
      } else {
        await api.post('/products', payload);
        toast.success(`Product "${payload.name}" created successfully`);
      }
      setShowModal(false);
      reset();
      fetchProducts();
    } catch (err: any) {
      const msg = extractErrorMessage(err, 'Failed to save product');

      // Surface backend field errors into react-hook-form
      const fieldErrors = err?.response?.data?.errors;
      if (Array.isArray(fieldErrors)) {
        fieldErrors.forEach((fe: any) => {
          // Map backend "purchaseCost" error to the "costPrice" form input
          const targetField = fe.field === 'purchaseCost' ? 'costPrice' : fe.field;
          if (targetField) {
            setError(targetField as keyof ProductForm, { message: fe.message });
          }
        });
      }

      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  // ── 4. DELETE /products/{id} (Archive) ───────────────────────────────────────
  const confirmArchive = async () => {
    if (!productToArchive) return;
    setArchiving(true);
    try {
      await api.delete(`/products/${productToArchive.id}`);
      toast.success(`Product "${productToArchive.name}" archived successfully`);
      setProductToArchive(null);
      fetchProducts();
    } catch (err: any) {
      toast.error(extractErrorMessage(err, 'Failed to archive product'));
    } finally {
      setArchiving(false);
    }
  };

  // ── Table columns ─────────────────────────────────────────────────────────────
  const columns = [
    {
      key: 'name',
      header: 'Product',
      render: (r: Product) => (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{
            width: 36, height: 36, borderRadius: 8,
            background: '#ede9fe', color: '#7c3aed',
            display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
          }}>
            <Package size={17} />
          </div>
          <div>
            <div style={{ fontWeight: 600, color: '#163140' }}>{r.name}</div>
            <div style={{ fontSize: 11, color: '#94a3b8' }}>SKU: {r.sku || '—'}</div>
          </div>
        </div>
      ),
    },
    {
      key: 'category',
      header: 'Category',
      render: (r: Product) => (
        <span style={{
          display: 'inline-flex', alignItems: 'center', gap: 4,
          padding: '2px 8px', borderRadius: 6,
          background: '#f1f5f9', color: '#475569', fontSize: 12, fontWeight: 500,
        }}>
          <Tag size={11} />
          {r.category?.name ?? '—'}
        </span>
      ),
    },
    {
      key: 'sellingPrice',
      header: 'Sell Price',
      render: (r: Product) => (
        <span style={{ fontWeight: 700, color: '#059669' }}>
          ${parseFloat(String(r.sellingPrice || 0)).toFixed(2)}
        </span>
      ),
    },
    {
      key: 'costPrice',
      header: 'Cost Price',
      render: (r: Product) => (
        <span style={{ color: '#64748b' }}>
          ${parseFloat(String(r.purchaseCost ?? r.costPrice ?? 0)).toFixed(2)}
        </span>
      ),
    },
    {
      key: 'reorderLevel',
      header: 'Reorder Lvl',
      render: (r: Product) => (
        <span style={{ fontSize: 13, color: '#334155' }}>{r.reorderLevel ?? 0}</span>
      ),
    },
    {
      key: 'isActive',
      header: 'Status',
      render: (r: Product) => (
        <span className={`badge ${r.isActive ? 'badge-success' : 'badge-danger'}`}>
          {r.isActive ? 'Active' : 'Archived'}
        </span>
      ),
    },
    {
      key: 'actions',
      header: '',
      width: '130px',
      render: (r: Product) => (
        <div style={{ display: 'flex', gap: 6 }}>
          <button
            type="button"
            className="topbar-icon-btn"
            style={{ width: 30, height: 30, borderRadius: 6 }}
            onClick={(e) => { e.stopPropagation(); openProductDetails(r); }}
            title="View product details"
          >
            <Eye size={14} color="#0284c7" />
          </button>
          <button
            type="button"
            className="topbar-icon-btn"
            style={{ width: 30, height: 30, borderRadius: 6 }}
            onClick={(e) => { e.stopPropagation(); openEdit(r); }}
            title="Edit"
          >
            <Edit2 size={14} color="#0284c7" />
          </button>
          <button
            className="topbar-icon-btn"
            style={{ width: 30, height: 30, borderRadius: 6 }}
            onClick={(e) => { e.stopPropagation(); setProductToArchive(r); }}
            title="Archive"
          >
            <Trash2 size={14} color="#ef4444" />
          </button>
        </div>
      ),
    },
  ];

  // ── Render ─────────────────────────────────────────────────────────────────────
  const canGoNext = totalPages !== null ? page < totalPages : products.length === PAGE_SIZE;

  return (
    <DashboardLayout title="Products">
      {/* Page Header */}
      <div className="page-header">
        <div>
          <div className="page-title">Products</div>
          <div className="page-subtitle">Manage your product catalog</div>
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <button
            className="btn-secondary"
            onClick={fetchProducts}
            disabled={loading}
            style={{ display: 'flex', alignItems: 'center', gap: 6 }}
          >
            <RefreshCw size={15} />
            Refresh
          </button>
          <button className="btn-primary" onClick={openCreate}>
            <Plus size={16} /> Add Product
          </button>
        </div>
      </div>

      {/* Quick stats */}
      <div
        className="quick-view-row"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
          gap: 16,
          marginBottom: 20,
        }}
      >
        <div className="quick-view-card">
          <div className="quick-view-icon" style={{ background: '#ede9fe', color: '#7c3aed' }}>
            <Package size={20} />
          </div>
          <div>
            <div className="quick-view-value">{totalItems ?? products.length}</div>
            <div className="quick-view-label">Total Products</div>
          </div>
        </div>
        <div className="quick-view-card">
          <div className="quick-view-icon" style={{ background: '#dcfce7', color: '#16a34a' }}>
            <Package size={20} />
          </div>
          <div>
            <div className="quick-view-value">{products.filter(p => p.isActive).length}</div>
            <div className="quick-view-label">Active</div>
          </div>
        </div>
        <div className="quick-view-card">
          <div className="quick-view-icon" style={{ background: '#fef9c3', color: '#ca8a04' }}>
            <Tag size={20} />
          </div>
          <div>
            <div className="quick-view-value">{categories.length}</div>
            <div className="quick-view-label">Categories</div>
          </div>
        </div>
        <div className="quick-view-card">
          <div className="quick-view-icon" style={{ background: '#fee2e2', color: '#dc2626' }}>
            <Package size={20} />
          </div>
          <div>
            <div className="quick-view-value">
              {products.filter(p => p.isActive === false).length}
            </div>
            <div className="quick-view-label">Archived</div>
          </div>
        </div>
      </div>

      {/* Table card */}
      <div className="card">
        {/* Toolbar */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
          <div style={{ position: 'relative', width: 300 }}>
            <Search size={15} style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }} />
            <input
              type="search"
              maxLength={100}
              className="form-input"
              style={{ paddingLeft: 36, height: 36, fontSize: 13 }}
              placeholder="Search by name, SKU…"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            />
          </div>
          <div style={{ fontSize: 12.5, color: '#64748b' }}>
            Showing <b>{totalItems ?? products.length}</b> products — Page <b>{page}</b>
            {totalPages !== null && <> of <b>{totalPages}</b></>}
          </div>
        </div>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
          <select
            className="form-input"
            style={{ width: 190 }}
            value={categoryFilter}
            onChange={(e) => { setCategoryFilter(e.target.value); setPage(1); }}
            aria-label="Filter by category"
          >
            <option value="">All categories</option>
            {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
          </select>
          <select
            className="form-input"
            style={{ width: 150 }}
            value={activeFilter}
            onChange={(e) => { setActiveFilter(e.target.value); setPage(1); }}
            aria-label="Filter by status"
          >
            <option value="">All statuses</option>
            <option value="true">Active</option>
            <option value="false">Archived</option>
          </select>
          <select
            className="form-input"
            style={{ width: 170 }}
            value={sortBy}
            onChange={(e) => { setSortBy(e.target.value); setPage(1); }}
            aria-label="Sort products by"
          >
            <option value="">Default order</option>
            <option value="name">Name</option>
            <option value="sku">SKU</option>
            <option value="createdAt">Created date</option>
            <option value="sellingPrice">Selling price</option>
          </select>
          <select
            className="form-input"
            style={{ width: 120 }}
            value={sortOrder}
            onChange={(e) => { setSortOrder(e.target.value as 'asc' | 'desc'); setPage(1); }}
            aria-label="Sort order"
            disabled={!sortBy}
          >
            <option value="asc">Ascending</option>
            <option value="desc">Descending</option>
          </select>
        </div>

        <form onSubmit={lookupBarcode} style={{ display: 'flex', gap: 8, maxWidth: 430, marginBottom: 16 }}>
          <input
            type="search"
            className="form-input"
            maxLength={120}
            placeholder="Find product by barcode"
            value={barcodeSearch}
            onChange={(e) => setBarcodeSearch(e.target.value)}
            aria-label="Barcode"
          />
          <button type="submit" className="btn-secondary" disabled={lookingUpBarcode}>
            {lookingUpBarcode ? 'Searching…' : 'Find'}
          </button>
        </form>

        <DataTable
          columns={columns as never}
          data={products as never}
          loading={loading}
          emptyMessage={
            search
              ? `No products matching "${search}"`
              : 'No products yet. Click "+ Add Product" to create one.'
          }
        />

        {/* Pagination */}
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 12, gap: 8 }}>
          {page > 1 && (
            <button className="btn-secondary" onClick={() => setPage(p => Math.max(1, p - 1))} disabled={loading}>
              ← Previous
            </button>
          )}
          {canGoNext && (
            <button className="btn-secondary" onClick={() => setPage(p => p + 1)} disabled={loading}>
              Next →
            </button>
          )}
        </div>
      </div>

      {/* Create / Edit Modal */}
      <Modal
        isOpen={showModal}
        onClose={() => !submitting && setShowModal(false)}
        title={editing ? 'Edit Product' : 'Create Product'}
        size="md"
        footer={
          <>
            <button
              type="button"
              className="btn-secondary"
              disabled={submitting}
              onClick={() => setShowModal(false)}
            >
              Cancel
            </button>
            <button
              type="submit"
              form="product-form"
              className="btn-primary"
              disabled={submitting}
            >
              {submitting ? 'Saving…' : editing ? 'Update Product' : 'Create Product'}
            </button>
          </>
        }
      >
        <form id="product-form" onSubmit={handleSubmit(onSubmit)}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>

            {/* Product Name — full width */}
            <div style={{ gridColumn: '1/-1' }}>
              <label className="form-label">
                Product Name <span style={{ color: '#ef4444' }}>*</span>
              </label>
              <input
                type="text"
                className="form-input"
                placeholder="e.g. Organic Brown Rice"
                maxLength={200}
                {...register('name', {
                  required: 'Product name is required',
                  maxLength: { value: 200, message: 'Maximum 200 characters' },
                  validate: (value) => value.trim().length > 0 || 'Product name is required',
                })}
              />
              {errors.name && <p style={{ color: '#ef4444', fontSize: 12, marginTop: 3 }}>{errors.name.message}</p>}
            </div>

            {/* SKU */}
            <div>
              <label className="form-label">
                SKU
                <span style={{ fontSize: 11, color: '#94a3b8', fontWeight: 400, marginLeft: 6 }}>(auto-generated if blank)</span>
              </label>
              <input
                type="text"
                className="form-input"
                placeholder="AUTO-SKU"
                maxLength={80}
                {...register('sku', { maxLength: { value: 80, message: 'Maximum 80 characters' } })}
              />
              {errors.sku && <p style={{ color: '#ef4444', fontSize: 12, marginTop: 3 }}>{errors.sku.message}</p>}
            </div>

            {/* Barcode */}
            <div>
              <label className="form-label">Barcode</label>
              <input
                type="text"
                className="form-input"
                placeholder="e.g. 1234567890128"
                maxLength={120}
                {...register('barcode', { maxLength: { value: 120, message: 'Maximum 120 characters' } })}
              />
              {errors.barcode && <p style={{ color: '#ef4444', fontSize: 12, marginTop: 3 }}>{errors.barcode.message}</p>}
            </div>

            <div>
              <label className="form-label">Brand</label>
              <input type="text" className="form-input" placeholder="Optional brand" {...register('brand')} />
            </div>

            {/* Category */}
            <div>
              <label className="form-label">Category</label>
              <select className="form-input" {...register('categoryId')}>
                <option value="">— Select category —</option>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>

            {/* Unit */}
            <div>
              <label className="form-label">
                Unit of Measure <span style={{ color: '#ef4444' }}>*</span>
              </label>
              <select
                className="form-input"
                {...register('unitId', { required: 'Unit of measure is required' })}
              >
                <option value="">— Select unit —</option>
                {units.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} ({u.symbol || u.abbreviation || '—'})
                  </option>
                ))}
              </select>
              {errors.unitId && <p style={{ color: '#ef4444', fontSize: 12, marginTop: 3 }}>{errors.unitId.message}</p>}
            </div>

            {/* Cost Price */}
            <div>
              <label className="form-label">
                Cost Price
                <span style={{ fontSize: 11, color: '#94a3b8', fontWeight: 400, marginLeft: 6 }}>(purchase cost)</span>
              </label>
              <input
                type="text"
                inputMode="decimal"
                className="form-input"
                placeholder="e.g. 10000"
                maxLength={21}
                {...register('costPrice', {
                  pattern: {
                    value: decimalMoneyPattern,
                    message: 'Enter a valid decimal (e.g. 10000 or 10000.00)',
                  },
                })}
              />
              {errors.costPrice && <p style={{ color: '#ef4444', fontSize: 12, marginTop: 3 }}>{errors.costPrice.message}</p>}
            </div>

            {/* Selling Price */}
            <div>
              <label className="form-label">Selling Price</label>
              <input
                type="text"
                inputMode="decimal"
                className="form-input"
                placeholder="e.g. 15000"
                maxLength={21}
                {...register('sellingPrice', {
                  pattern: {
                    value: decimalMoneyPattern,
                    message: 'Enter a valid decimal (e.g. 15000 or 15000.00)',
                  },
                })}
              />
              {errors.sellingPrice && <p style={{ color: '#ef4444', fontSize: 12, marginTop: 3 }}>{errors.sellingPrice.message}</p>}
            </div>

            {/* Wholesale Price */}
            <div>
              <label className="form-label">Wholesale Price</label>
              <input
                type="text"
                inputMode="decimal"
                className="form-input"
                placeholder="Optional"
                maxLength={21}
                {...register('wholesalePrice', {
                  pattern: {
                    value: decimalMoneyPattern,
                    message: 'Enter a valid decimal (up to 4 decimal places)',
                  },
                })}
              />
              {errors.wholesalePrice && <p style={{ color: '#ef4444', fontSize: 12, marginTop: 3 }}>{errors.wholesalePrice.message}</p>}
            </div>

            {/* Reorder Level */}
            <div>
              <label className="form-label">
                Reorder Level
                <span style={{ fontSize: 11, color: '#94a3b8', fontWeight: 400, marginLeft: 6 }}>(min. stock qty)</span>
              </label>
              <input
                type="text"
                inputMode="numeric"
                className="form-input"
                placeholder="e.g. 5"
                maxLength={20}
                {...register('reorderLevel', {
                  pattern: { value: decimalQuantityPattern, message: 'Enter a valid quantity (up to 3 decimal places)' },
                })}
              />
              {errors.reorderLevel && <p style={{ color: '#ef4444', fontSize: 12, marginTop: 3 }}>{errors.reorderLevel.message}</p>}
            </div>

            <div>
              <label className="form-label">Minimum Stock</label>
              <input
                type="text"
                inputMode="decimal"
                className="form-input"
                placeholder="0"
                maxLength={20}
                {...register('minimumStock', {
                  pattern: { value: decimalQuantityPattern, message: 'Enter a valid quantity (up to 3 decimal places)' },
                })}
              />
              {errors.minimumStock && <p style={{ color: '#ef4444', fontSize: 12, marginTop: 3 }}>{errors.minimumStock.message}</p>}
            </div>

            <div>
              <label className="form-label">Maximum Stock</label>
              <input
                type="text"
                inputMode="decimal"
                className="form-input"
                placeholder="No maximum"
                maxLength={20}
                {...register('maximumStock', {
                  pattern: { value: decimalQuantityPattern, message: 'Enter a valid quantity (up to 3 decimal places)' },
                })}
              />
              {errors.maximumStock && <p style={{ color: '#ef4444', fontSize: 12, marginTop: 3 }}>{errors.maximumStock.message}</p>}
            </div>

            <div>
              <label className="form-label">Tracking Mode</label>
              <select className="form-input" {...register('trackingMode')}>
                <option value="NONE">None</option>
                <option value="BATCH">Batch</option>
                <option value="SERIAL">Serial</option>
                <option value="EXPIRY">Expiry</option>
                <option value="BATCH_EXPIRY">Batch and expiry</option>
              </select>
            </div>

            {/* Description */}
            <div style={{ gridColumn: '1/-1' }}>
              <label className="form-label">Description</label>
              <textarea
                className="form-input" rows={2}
                placeholder="Optional product description…"
                {...register('description')}
              />
            </div>

          </div>
        </form>
      </Modal>

      <Modal
        isOpen={showDetailModal}
        onClose={() => setShowDetailModal(false)}
        title="Product Details"
        size="md"
        footer={
          <button type="button" className="btn-primary" onClick={() => setShowDetailModal(false)}>
            Close
          </button>
        }
      >
        {viewingProduct && (
          <div>
            {loadingDetail && (
              <p style={{ color: '#64748b', fontSize: 12, marginBottom: 12 }}>Refreshing product details…</p>
            )}
            <h3 style={{ fontSize: 17, fontWeight: 700, color: '#163140', marginBottom: 4 }}>
              {viewingProduct.name}
            </h3>
            <p style={{ fontSize: 12, color: '#64748b', marginBottom: 16 }}>
              {viewingProduct.id}
            </p>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              {[
                ['SKU', viewingProduct.sku],
                ['Barcode', viewingProduct.barcode],
                ['Brand', viewingProduct.brand],
                ['Category', viewingProduct.category?.name ?? viewingProduct.categoryId],
                ['Unit', viewingProduct.unit?.name ?? viewingProduct.unitId],
                ['Purchase cost', viewingProduct.purchaseCost ?? viewingProduct.costPrice],
                ['Selling price', viewingProduct.sellingPrice],
                ['Wholesale price', viewingProduct.wholesalePrice],
                ['Reorder level', viewingProduct.reorderLevel],
                ['Minimum stock', viewingProduct.minimumStock],
                ['Maximum stock', viewingProduct.maximumStock],
                ['Tracking mode', viewingProduct.trackingMode],
                ['Status', viewingProduct.isActive ? 'Active' : 'Archived'],
                ['Created', viewingProduct.createdAt ? new Date(viewingProduct.createdAt).toLocaleString() : undefined],
              ].map(([label, value]) => (
                <div key={label} style={{ background: '#f8fafc', borderRadius: 8, padding: '10px 12px' }}>
                  <div style={{ fontSize: 11, color: '#94a3b8' }}>{label}</div>
                  <div style={{ fontSize: 13, fontWeight: 600, color: '#163140', marginTop: 2 }}>
                    {value ?? '—'}
                  </div>
                </div>
              ))}
            </div>
            {viewingProduct.description && (
              <div style={{ background: '#f8fafc', borderRadius: 8, padding: '10px 12px', marginTop: 12 }}>
                <div style={{ fontSize: 11, color: '#94a3b8' }}>Description</div>
                <div style={{ fontSize: 13, color: '#334155', marginTop: 2 }}>{viewingProduct.description}</div>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Archive Confirmation Modal */}
      <ConfirmModal
        isOpen={!!productToArchive}
        onClose={() => !archiving && setProductToArchive(null)}
        onConfirm={confirmArchive}
        title="Archive Product"
        message="Are you sure you want to archive this product? Historical data is preserved but it will no longer appear in active orders."
        itemName={productToArchive?.name}
        confirmLabel="Archive Product"
        cancelLabel="Cancel"
        loading={archiving}
        danger={true}
      />
    </DashboardLayout>
  );
}

