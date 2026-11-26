import React, { useCallback, useEffect, useState } from 'react';
import DashboardLayout from '../components/DashboardLayout';
import DataTable from '../components/DataTable';
import { InventoryValuationItem, Product, Warehouse } from '../types';
import api from '../lib/api';
import { toast } from 'react-toastify';

const PAGE_SIZE = 20;

function extractRows<T>(body: any): T[] {
  const candidates = [
    body?.data?.data,
    body?.data?.items,
    body?.data?.balances,
    body?.items,
    body?.balances,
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

function formatAmount(value: string | number | undefined, currency?: string): string {
  if (value === undefined || value === null || value === '') return '—';
  const number = Number(value);
  if (!Number.isFinite(number)) return String(value);
  return `${currency ? `${currency} ` : ''}${number.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export default function InventoryValuationPage() {
  const [data, setData] = useState<InventoryValuationItem[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [warehouseId, setWarehouseId] = useState('');
  const [productId, setProductId] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState<number | null>(null);
  const [totalItems, setTotalItems] = useState<number | null>(null);
  const [totalValue, setTotalValue] = useState<string | null>(null);
  const [pageValue, setPageValue] = useState<string | null>(null);
  const [currency, setCurrency] = useState('');

  const fetchValuation = useCallback(async () => {
    try {
      const params: Record<string, string | number> = { page, pageSize: PAGE_SIZE };
      if (warehouseId) params.warehouseId = warehouseId;
      if (productId) params.productId = productId;
      const { data: body } = await api.get('/reports/inventory-valuation', { params });
      const result = body?.data ?? body;
      const rows = extractRows<InventoryValuationItem>(result);
      setData(rows);
      const meta = body?.meta ?? result?.meta;
      const summary = result?.summary ?? result?.valuation ?? body?.summary ?? meta;
      setTotalPages(Number.isInteger(meta?.totalPages) ? meta.totalPages : null);
      setTotalItems(Number.isInteger(meta?.totalItems) ? meta.totalItems : Number.isInteger(meta?.total) ? meta.total : null);
      const total = result?.totalValue ?? result?.totalValuation ?? summary?.totalValue ?? summary?.totalValuation ?? body?.totalValue;
      const pageTotal = result?.pageValue ?? result?.pageValuation ?? summary?.pageValue ?? summary?.pageValuation ?? body?.pageValue;
      setTotalValue(total === undefined || total === null ? null : String(total));
      setPageValue(pageTotal === undefined || pageTotal === null ? null : String(pageTotal));
      setCurrency(result?.currency ?? summary?.currency ?? body?.currency ?? '');
    } catch (err: any) {
      toast.error(errorMessage(err, 'Failed to load inventory valuation'));
    } finally {
      setLoading(false);
    }
  }, [page, warehouseId, productId]);

  useEffect(() => {
    fetchValuation();
  }, [fetchValuation]);

  useEffect(() => {
    api.get('/warehouses')
      .then(({ data: response }) => setWarehouses(extractRows<Warehouse>(response)))
      .catch((err) => toast.error(errorMessage(err, 'Failed to load warehouses')));
    api.get('/products', { params: { page: 1, pageSize: 100 } })
      .then(({ data: response }) => setProducts(extractRows<Product>(response)))
      .catch((err) => toast.error(errorMessage(err, 'Failed to load products')));
  }, []);

  const pageTotalFallback = data.reduce((sum, item) => sum + (Number.parseFloat(item.totalValue) || 0), 0);
  const columns = [
    { key: 'product', header: 'Product', render: (row: InventoryValuationItem) => row.product?.name ?? row.productId },
    { key: 'sku', header: 'SKU', render: (row: InventoryValuationItem) => row.product?.sku ?? '—' },
    { key: 'warehouse', header: 'Warehouse', render: (row: InventoryValuationItem) => row.warehouse?.name ?? row.warehouseId ?? '—' },
    { key: 'location', header: 'Location', render: (row: InventoryValuationItem) => row.location?.name ?? row.locationId ?? '—' },
    { key: 'onHand', header: 'On Hand', accessor: 'onHand' },
    { key: 'averageCost', header: 'Moving-Average Cost', render: (row: InventoryValuationItem) => formatAmount(row.averageCost, currency) },
    { key: 'totalValue', header: 'Valuation', render: (row: InventoryValuationItem) => <strong>{formatAmount(row.totalValue, currency)}</strong> },
  ];
  const canGoNext = totalPages !== null ? page < totalPages : data.length === PAGE_SIZE;

  return (
    <DashboardLayout title="Inventory Valuation">
      <div className="page-header">
        <div>
          <h1 className="page-title">Inventory Valuation</h1>
          <p className="page-subtitle">Current on-hand snapshot valued at moving-average cost; historical valuation is not available</p>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <select
            className="form-input"
            style={{ maxWidth: 260 }}
            value={warehouseId}
            onChange={(event) => { setLoading(true); setWarehouseId(event.target.value); setPage(1); }}
            aria-label="Filter valuation by warehouse"
          >
            <option value="">All warehouses</option>
            {warehouses.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}
          </select>
          <select
            className="form-input"
            style={{ maxWidth: 300 }}
            value={productId}
            onChange={(event) => { setLoading(true); setProductId(event.target.value); setPage(1); }}
            aria-label="Filter valuation by product"
          >
            <option value="">All products</option>
            {products.map((product) => <option key={product.id} value={product.id}>{product.name} ({product.sku})</option>)}
          </select>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12, marginBottom: 16 }}>
        <div className="card">
          <div style={{ color: '#64748b', fontSize: 12 }}>Total Valuation</div>
          <strong style={{ fontSize: 20 }}>{totalValue === null ? '—' : formatAmount(totalValue, currency)}</strong>
        </div>
        <div className="card">
          <div style={{ color: '#64748b', fontSize: 12 }}>Current Page Valuation</div>
          <strong style={{ fontSize: 20 }}>{formatAmount(pageValue ?? pageTotalFallback, currency)}</strong>
        </div>
        <div className="card">
          <div style={{ color: '#64748b', fontSize: 12 }}>Balance Locations</div>
          <strong style={{ fontSize: 20 }}>{totalItems ?? data.length}</strong>
        </div>
      </div>

      <div className="card">
        <div style={{ color: '#64748b', fontSize: 12.5, marginBottom: 12 }}>
          Page {page}{totalPages !== null ? ` of ${totalPages}` : ''}
        </div>
        <DataTable columns={columns as never} data={data as never} loading={loading} emptyMessage="No inventory valuation data for these filters" />
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 12, gap: 8 }}>
          {page > 1 && <button type="button" className="btn-secondary" disabled={loading} onClick={() => { setLoading(true); setPage((current) => current - 1); }}>Previous</button>}
          {canGoNext && <button type="button" className="btn-secondary" disabled={loading} onClick={() => { setLoading(true); setPage((current) => current + 1); }}>Next</button>}
        </div>
      </div>
    </DashboardLayout>
  );
}
