import React, { useCallback, useEffect, useState } from 'react';
import DashboardLayout from '../components/DashboardLayout';
import DataTable from '../components/DataTable';
import { LowStockItem, Product, Warehouse } from '../types';
import api from '../lib/api';
import { toast } from 'react-toastify';
import { AlertTriangle } from 'lucide-react';

const PAGE_SIZE = 20;

function extractRows<T>(body: any): T[] {
  const candidates = [
    body?.data?.data,
    body?.data?.items,
    body?.data?.balances,
    body?.data?.lowStock,
    body?.items,
    body?.balances,
    body?.lowStock,
    body?.data,
    body,
  ];
  return candidates.find(Array.isArray) ?? [];
}

function errorMessage(err: any, fallback: string): string {
  const response = err?.response?.data;
  if (Array.isArray(response?.errors) && response.errors.length > 0) {
    return response.errors.map((item: any) => item.field ? `${item.field}: ${item.message}` : item.message ?? JSON.stringify(item)).join('; ');
  }
  return response?.message ?? err?.message ?? fallback;
}

export default function LowStockReportPage() {
  const [data, setData] = useState<LowStockItem[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [warehouseId, setWarehouseId] = useState('');
  const [productId, setProductId] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState<number | null>(null);
  const [totalItems, setTotalItems] = useState<number | null>(null);

  const fetchLowStock = useCallback(async () => {
    try {
      const params: Record<string, string | number> = { page, pageSize: PAGE_SIZE };
      if (warehouseId) params.warehouseId = warehouseId;
      if (productId) params.productId = productId;
      const { data: body } = await api.get('/reports/low-stock', { params });
      const result = body?.data ?? body;
      setData(extractRows<LowStockItem>(result));
      const meta = body?.meta ?? result?.meta;
      setTotalPages(Number.isInteger(meta?.totalPages) ? meta.totalPages : null);
      setTotalItems(Number.isInteger(meta?.totalItems) ? meta.totalItems : Number.isInteger(meta?.total) ? meta.total : null);
    } catch (err: any) {
      toast.error(errorMessage(err, 'Failed to load low-stock report'));
    } finally {
      setLoading(false);
    }
  }, [page, warehouseId, productId]);

  useEffect(() => {
    fetchLowStock();
  }, [fetchLowStock]);

  useEffect(() => {
    api.get('/warehouses')
      .then(({ data: response }) => setWarehouses(extractRows<Warehouse>(response)))
      .catch((err) => toast.error(errorMessage(err, 'Failed to load warehouses')));
    api.get('/products', { params: { page: 1, pageSize: 100 } })
      .then(({ data: response }) => setProducts(extractRows<Product>(response)))
      .catch((err) => toast.error(errorMessage(err, 'Failed to load products')));
  }, []);

  const columns = [
    { key: 'product', header: 'Product', render: (row: LowStockItem) => row.product?.name ?? row.productId },
    { key: 'sku', header: 'SKU', render: (row: LowStockItem) => row.product?.sku ?? '—' },
    { key: 'warehouse', header: 'Warehouse', render: (row: LowStockItem) => row.warehouse?.name ?? row.warehouseId },
    { key: 'location', header: 'Location', render: (row: LowStockItem) => row.location?.name ?? row.locationId ?? '—' },
    { key: 'onHand', header: 'On Hand', render: (row: LowStockItem) => row.onHand ?? '—' },
    { key: 'reserved', header: 'Reserved', render: (row: LowStockItem) => row.reserved ?? '—' },
    {
      key: 'available',
      header: 'Available',
      render: (row: LowStockItem) => {
        const available = Number(row.available);
        return <span className={`badge ${available <= 0 ? 'badge-danger' : 'badge-warning'}`}>{row.available}</span>;
      },
    },
    { key: 'reorderLevel', header: 'Reorder Level', render: (row: LowStockItem) => row.reorderLevel },
    {
      key: 'deficit',
      header: 'Below Reorder By',
      render: (row: LowStockItem) => {
        const gap = Math.max(0, Number(row.reorderLevel) - Number(row.available));
        return <span style={{ color: '#dc2626', fontWeight: 700 }}>{gap.toLocaleString(undefined, { maximumFractionDigits: 3 })}</span>;
      },
    },
  ];
  const canGoNext = totalPages !== null ? page < totalPages : data.length === PAGE_SIZE;

  return (
    <DashboardLayout title="Low Stock Report">
      <div className="page-header">
        <div>
          <h1 className="page-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <AlertTriangle size={22} color="#f59e0b" /> Low Stock Report
          </h1>
          <p className="page-subtitle">Locations where available quantity (on hand minus reserved) is at or below reorder level</p>
        </div>
      </div>

      <div className="card">
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', marginBottom: 14 }}>
          <select
            className="form-input"
            style={{ maxWidth: 260 }}
            value={warehouseId}
            onChange={(event) => { setLoading(true); setWarehouseId(event.target.value); setPage(1); }}
            aria-label="Filter low stock by warehouse"
          >
            <option value="">All warehouses</option>
            {warehouses.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}
          </select>
          <select
            className="form-input"
            style={{ maxWidth: 300 }}
            value={productId}
            onChange={(event) => { setLoading(true); setProductId(event.target.value); setPage(1); }}
            aria-label="Filter low stock by product"
          >
            <option value="">All products</option>
            {products.map((product) => <option key={product.id} value={product.id}>{product.name} ({product.sku})</option>)}
          </select>
          <span style={{ color: '#64748b', fontSize: 12.5 }}>
            {totalItems ?? data.length} low-stock locations — Page {page}{totalPages !== null ? ` of ${totalPages}` : ''}
          </span>
        </div>
        <DataTable columns={columns as never} data={data as never} loading={loading} emptyMessage="No locations are at or below their reorder levels" />
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
          {page > 1 && <button type="button" className="btn-secondary" disabled={loading} onClick={() => { setLoading(true); setPage((current) => current - 1); }}>Previous</button>}
          {canGoNext && <button type="button" className="btn-secondary" disabled={loading} onClick={() => { setLoading(true); setPage((current) => current + 1); }}>Next</button>}
        </div>
      </div>
    </DashboardLayout>
  );
}
