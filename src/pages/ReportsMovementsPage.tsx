import React, { useCallback, useEffect, useState } from 'react';
import DashboardLayout from '../components/DashboardLayout';
import DataTable from '../components/DataTable';
import api from '../lib/api';
import { toast } from 'react-toastify';
import { InventoryMovement, Product, Warehouse } from '../types';

const PAGE_SIZE = 20;

interface MovementFilters {
  from: string;
  to: string;
  warehouseId: string;
  productId: string;
}

interface MovementAggregation {
  type: string;
  count?: number | string;
  netQuantity?: number | string;
}

function extractRows<T>(body: any): T[] {
  const candidates = [
    body?.data?.data,
    body?.data?.items,
    body?.data?.movements,
    body?.items,
    body?.movements,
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

function dateTimeStart(value: string): string {
  return new Date(`${value}T00:00:00`).toISOString();
}

function dateTimeEnd(value: string): string {
  return new Date(`${value}T23:59:59.999`).toISOString();
}

function normalizeAggregations(value: any): MovementAggregation[] {
  if (Array.isArray(value)) {
    return value.map((item) => ({
      type: String(item.type ?? item.movementType ?? item.name ?? 'Unknown'),
      count: item.count ?? item.movementCount ?? item.totalCount,
      netQuantity: item.netQuantity ?? item.quantity ?? item.totalQuantity,
    }));
  }
  if (value && typeof value === 'object') {
    return Object.entries(value).map(([type, item]: [string, any]) => ({
      type,
      count: item?.count ?? item?.movementCount ?? item?.totalCount,
      netQuantity: item?.netQuantity ?? item?.quantity ?? item?.totalQuantity,
    }));
  }
  return [];
}

export default function ReportsMovementsPage() {
  const [data, setData] = useState<InventoryMovement[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState<number | null>(null);
  const [totalItems, setTotalItems] = useState<number | null>(null);
  const [aggregations, setAggregations] = useState<MovementAggregation[]>([]);
  const [filters, setFilters] = useState<MovementFilters>({ from: '', to: '', warehouseId: '', productId: '' });
  const [appliedFilters, setAppliedFilters] = useState<MovementFilters>({ from: '', to: '', warehouseId: '', productId: '' });

  const fetchReport = useCallback(async () => {
    try {
      const params: Record<string, string | number> = { page, pageSize: PAGE_SIZE };
      if (appliedFilters.from) params.from = dateTimeStart(appliedFilters.from);
      if (appliedFilters.to) params.to = dateTimeEnd(appliedFilters.to);
      if (appliedFilters.warehouseId) params.warehouseId = appliedFilters.warehouseId;
      if (appliedFilters.productId) params.productId = appliedFilters.productId;
      const { data: body } = await api.get('/reports/inventory-movements', { params });
      const result = body?.data ?? body;
      setData(extractRows<InventoryMovement>(result));
      const meta = body?.meta ?? result?.meta;
      setTotalPages(Number.isInteger(meta?.totalPages) ? meta.totalPages : null);
      setTotalItems(Number.isInteger(meta?.totalItems) ? meta.totalItems : Number.isInteger(meta?.total) ? meta.total : null);
      const summary = result?.summary ?? result?.aggregation ?? result?.aggregations ?? body?.summary ?? body?.aggregation ?? {};
      const countByType = summary?.countByType ?? summary?.movementCountByType ?? summary?.countsByType;
      const quantityByType = summary?.netQuantityByType ?? summary?.quantityByType ?? summary?.netQuantitiesByType;
      if (countByType || quantityByType) {
        const types = new Set([...Object.keys(countByType ?? {}), ...Object.keys(quantityByType ?? {})]);
        setAggregations(Array.from(types, (type) => ({
          type,
          count: countByType?.[type],
          netQuantity: quantityByType?.[type],
        })));
      } else {
        const perType = summary?.byType ?? summary?.byMovementType ?? summary?.perType ?? summary?.types ?? summary;
        setAggregations(normalizeAggregations(perType));
      }
    } catch (err: any) {
      toast.error(errorMessage(err, 'Failed to load inventory movement report'));
    } finally {
      setLoading(false);
    }
  }, [page, appliedFilters]);

  useEffect(() => {
    fetchReport();
  }, [fetchReport]);

  useEffect(() => {
    api.get('/warehouses')
      .then(({ data: response }) => setWarehouses(extractRows<Warehouse>(response)))
      .catch((err) => toast.error(errorMessage(err, 'Failed to load warehouses')));
    api.get('/products', { params: { page: 1, pageSize: 100 } })
      .then(({ data: response }) => setProducts(extractRows<Product>(response)))
      .catch((err) => toast.error(errorMessage(err, 'Failed to load products')));
  }, []);

  const applyFilters = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (filters.from && filters.to && filters.from > filters.to) {
      toast.error('The start date must be on or before the end date');
      return;
    }
    setLoading(true);
    setPage(1);
    setAppliedFilters({ ...filters });
  };

  const columns = [
    { key: 'type', header: 'Movement Type', render: (row: InventoryMovement) => <span className="badge badge-info">{row.type ?? (row as InventoryMovement & { movementType?: string }).movementType ?? '—'}</span> },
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
    { key: 'reference', header: 'Reason / Reference', render: (row: InventoryMovement) => row.reason ?? row.reference ?? '—' },
    { key: 'createdAt', header: 'Date', render: (row: InventoryMovement) => row.createdAt ? new Date(row.createdAt).toLocaleString() : '—' },
  ];
  const canGoNext = totalPages !== null ? page < totalPages : data.length === PAGE_SIZE;

  return (
    <DashboardLayout title="Inventory Movement Report">
      <div className="page-header">
        <div>
          <h1 className="page-title">Inventory Movement Report</h1>
          <p className="page-subtitle">Review immutable stock movements and net quantity by movement type</p>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <form onSubmit={applyFilters} style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'end' }}>
          <div>
            <label className="form-label">From</label>
            <input type="date" className="form-input" value={filters.from} onChange={(event) => setFilters((current) => ({ ...current, from: event.target.value }))} />
          </div>
          <div>
            <label className="form-label">To</label>
            <input type="date" className="form-input" value={filters.to} onChange={(event) => setFilters((current) => ({ ...current, to: event.target.value }))} />
          </div>
          <div>
            <label className="form-label">Warehouse</label>
            <select className="form-input" value={filters.warehouseId} onChange={(event) => setFilters((current) => ({ ...current, warehouseId: event.target.value }))}>
              <option value="">All warehouses</option>
              {warehouses.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}
            </select>
          </div>
          <div>
            <label className="form-label">Product</label>
            <select className="form-input" value={filters.productId} onChange={(event) => setFilters((current) => ({ ...current, productId: event.target.value }))}>
              <option value="">All products</option>
              {products.map((product) => <option key={product.id} value={product.id}>{product.name} ({product.sku})</option>)}
            </select>
          </div>
          <button type="submit" className="btn-primary">Apply Filters</button>
        </form>
      </div>

      {aggregations.length > 0 && (
        <div className="card" style={{ marginBottom: 16 }}>
          <h2 style={{ fontSize: 14, fontWeight: 700, marginBottom: 10 }}>Movement Summary by Type</h2>
          <DataTable
            columns={[
              { header: 'Type', accessor: 'type' },
              { header: 'Movement Count', accessor: (row: MovementAggregation) => row.count ?? '—' },
              { header: 'Net Quantity', accessor: (row: MovementAggregation) => row.netQuantity ?? '—' },
            ]}
            data={aggregations as never}
            emptyMessage="No movement aggregates available"
          />
        </div>
      )}

      <div className="card">
        <div style={{ color: '#64748b', fontSize: 12.5, marginBottom: 12 }}>
          {totalItems ?? data.length} movements — Page {page}{totalPages !== null ? ` of ${totalPages}` : ''}
        </div>
        <DataTable columns={columns as never} data={data as never} loading={loading} emptyMessage="No movements match the selected filters" />
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 12, gap: 8 }}>
          {page > 1 && <button type="button" className="btn-secondary" disabled={loading} onClick={() => { setLoading(true); setPage((current) => current - 1); }}>Previous</button>}
          {canGoNext && <button type="button" className="btn-secondary" disabled={loading} onClick={() => { setLoading(true); setPage((current) => current + 1); }}>Next</button>}
        </div>
      </div>
    </DashboardLayout>
  );
}
