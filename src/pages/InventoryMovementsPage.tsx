import React, { useEffect, useState, useCallback } from 'react';
import DashboardLayout from '../components/DashboardLayout';
import DataTable from '../components/DataTable';
import { InventoryMovement, Product, Warehouse } from '../types';
import api from '../lib/api';
import { toast } from 'react-toastify';

const PAGE_SIZE = 20;

function extractList<T>(response: any): T[] {
  if (Array.isArray(response)) return response;
  if (Array.isArray(response?.data)) return response.data;
  if (Array.isArray(response?.data?.data)) return response.data.data;
  if (Array.isArray(response?.data?.items)) return response.data.items;
  return [];
}

function extractErrorMessage(err: any, fallback: string): string {
  const response = err?.response?.data;
  if (Array.isArray(response?.errors) && response.errors.length > 0) {
    return response.errors.map((error: any) => error.field ? `${error.field}: ${error.message}` : error.message).join('; ');
  }
  return response?.message ?? err?.message ?? fallback;
}

export default function InventoryMovementsPage() {
  const [data, setData] = useState<InventoryMovement[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [warehouseId, setWarehouseId] = useState('');
  const [productId, setProductId] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState<number | null>(null);
  const [totalItems, setTotalItems] = useState<number | null>(null);

  const fetchMovements = useCallback(async () => {
    setLoading(true);
    try {
      const params: Record<string, string | number> = { page, pageSize: PAGE_SIZE };
      if (warehouseId) params.warehouseId = warehouseId;
      if (productId) params.productId = productId;
      const { data: response } = await api.get('/inventory/movements', { params });
      const result = response?.data ?? response;
      const movements = Array.isArray(result) ? result : result?.data ?? [];
      const meta = response?.meta ?? result?.meta;
      setData(Array.isArray(movements) ? movements : []);
      setTotalPages(Number.isInteger(meta?.totalPages) ? meta.totalPages : null);
      setTotalItems(Number.isInteger(meta?.totalItems) ? meta.totalItems : null);
    } catch (err: any) {
      toast.error(extractErrorMessage(err, 'Failed to load inventory movements'));
    } finally {
      setLoading(false);
    }
  }, [page, warehouseId, productId]);

  useEffect(() => {
    fetchMovements();
  }, [fetchMovements]);

  useEffect(() => {
    api.get('/warehouses')
      .then(({ data: response }) => setWarehouses(extractList<Warehouse>(response)))
      .catch((err) => toast.error(extractErrorMessage(err, 'Failed to load warehouses')));
    api.get('/products', { params: { page: 1, pageSize: 100 } })
      .then(({ data: response }) => setProducts(extractList<Product>(response)))
      .catch((err) => toast.error(extractErrorMessage(err, 'Failed to load products')));
  }, []);

  const columns = [
    { key: 'type', header: 'Type', render: (row: InventoryMovement) => <span className="badge badge-info">{row.type}</span> },
    { key: 'product', header: 'Product', render: (row: InventoryMovement) => row.product?.name ?? row.productId },
    { key: 'sku', header: 'SKU', render: (row: InventoryMovement) => row.product?.sku ?? '—' },
    { key: 'warehouse', header: 'Warehouse', render: (row: InventoryMovement) => row.warehouse?.name ?? row.warehouseId ?? '—' },
    { key: 'location', header: 'Location', render: (row: InventoryMovement) => row.location?.name ?? row.locationId ?? '—' },
    {
      key: 'quantity',
      header: 'Quantity',
      render: (row: InventoryMovement) => {
        const quantity = Number.parseFloat(row.quantity);
        return <span style={{ color: quantity >= 0 ? '#16a34a' : '#dc2626', fontWeight: 600 }}>{quantity >= 0 ? '+' : ''}{row.quantity}</span>;
      },
    },
    { key: 'unitCost', header: 'Unit Cost', render: (row: InventoryMovement) => row.unitCost ?? '—' },
    { key: 'reason', header: 'Reason', render: (row: InventoryMovement) => row.reason ?? row.reference ?? '—' },
    { key: 'createdAt', header: 'Date', render: (row: InventoryMovement) => row.createdAt ? new Date(row.createdAt).toLocaleString() : '—' },
  ];

  const canGoNext = totalPages !== null ? page < totalPages : data.length === PAGE_SIZE;

  return (
    <DashboardLayout title="Inventory Movements">
      <div className="page-header">
        <div>
          <div className="page-title">Inventory Movements</div>
          <div className="page-subtitle">Immutable ledger of all stock movements</div>
        </div>
      </div>
      <div className="card">
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
          <select
            className="form-input"
            style={{ maxWidth: 260 }}
            value={warehouseId}
            onChange={(event) => { setWarehouseId(event.target.value); setPage(1); }}
            aria-label="Filter by warehouse"
          >
            <option value="">All warehouses</option>
            {warehouses.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}
          </select>
          <select
            className="form-input"
            style={{ maxWidth: 300 }}
            value={productId}
            onChange={(event) => { setProductId(event.target.value); setPage(1); }}
            aria-label="Filter by product"
          >
            <option value="">All products</option>
            {products.map((product) => <option key={product.id} value={product.id}>{product.name} ({product.sku})</option>)}
          </select>
          <span style={{ alignSelf: 'center', color: '#64748b', fontSize: 12.5 }}>
            {totalItems ?? data.length} movements — Page {page}{totalPages !== null ? ` of ${totalPages}` : ''}
          </span>
        </div>
        <DataTable columns={columns as never} data={data as never} loading={loading} emptyMessage="No movements found" />
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 12, gap: 8 }}>
          {page > 1 && (
            <button type="button" className="btn-secondary" onClick={() => setPage((current) => current - 1)} disabled={loading}>
              Previous
            </button>
          )}
          {canGoNext && (
            <button type="button" className="btn-secondary" onClick={() => setPage((current) => current + 1)} disabled={loading}>
              Next
            </button>
          )}
        </div>
      </div>
    </DashboardLayout>
  );
}
