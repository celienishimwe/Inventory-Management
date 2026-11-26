import React, { useEffect, useState, useCallback } from 'react';
import DashboardLayout from '../components/DashboardLayout';
import DataTable from '../components/DataTable';
import api from '../lib/api';
import { toast } from 'react-toastify';
import { PurchaseOrderStatus, Warehouse } from '../types';

const PAGE_SIZE = 20;
const statuses: PurchaseOrderStatus[] = [
  'DRAFT',
  'SUBMITTED',
  'APPROVED',
  'PARTIALLY_RECEIVED',
  'FULLY_RECEIVED',
  'CANCELLED',
  'REJECTED',
  'CLOSED',
];

interface ReportFilters {
  from: string;
  to: string;
  warehouseId: string;
  status: string;
}

function extractList<T>(response: any): T[] {
  if (Array.isArray(response)) return response;
  if (Array.isArray(response?.data)) return response.data;
  if (Array.isArray(response?.data?.data)) return response.data.data;
  if (Array.isArray(response?.data?.orders)) return response.data.orders;
  if (Array.isArray(response?.data?.items)) return response.data.items;
  return [];
}

function extractErrorMessage(err: any, fallback: string): string {
  const response = err?.response?.data;
  if (Array.isArray(response?.errors) && response.errors.length > 0) {
    return response.errors
      .map((error: any) => error.field ? `${error.field}: ${error.message}` : error.message ?? JSON.stringify(error))
      .join('; ');
  }
  return response?.message ?? err?.message ?? fallback;
}

function dateTimeStart(value: string): string {
  return new Date(`${value}T00:00:00`).toISOString();
}

function dateTimeEnd(value: string): string {
  return new Date(`${value}T23:59:59.999`).toISOString();
}

export default function ImportsReportPage() {
  const [data, setData] = useState<any[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [summary, setSummary] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState<number | null>(null);
  const [totalItems, setTotalItems] = useState<number | null>(null);
  const [filters, setFilters] = useState<ReportFilters>({ from: '', to: '', warehouseId: '', status: '' });
  const [appliedFilters, setAppliedFilters] = useState<ReportFilters>({ from: '', to: '', warehouseId: '', status: '' });

  const fetchReport = useCallback(async () => {
    try {
      const params: Record<string, string | number> = { page, pageSize: PAGE_SIZE };
      if (appliedFilters.from) params.from = dateTimeStart(appliedFilters.from);
      if (appliedFilters.to) params.to = dateTimeEnd(appliedFilters.to);
      if (appliedFilters.warehouseId) params.warehouseId = appliedFilters.warehouseId;
      if (appliedFilters.status) params.status = appliedFilters.status;

      const { data: response } = await api.get('/reports/imports', { params });
      const result = response?.data ?? response;
      const rows = Array.isArray(result) ? result : result?.data ?? result?.orders ?? [];
      const meta = response?.meta ?? result?.meta;
      setData(Array.isArray(rows) ? rows : []);
      setTotalPages(Number.isInteger(meta?.totalPages) ? meta.totalPages : null);
      setTotalItems(Number.isInteger(meta?.totalItems) ? meta.totalItems : null);
      setSummary(result?.summaryByCurrency ?? result?.currencySummaries ?? response?.summaryByCurrency ?? null);
    } catch (err: any) {
      toast.error(extractErrorMessage(err, 'Failed to load import purchase orders'));
    } finally {
      setLoading(false);
    }
  }, [page, appliedFilters]);

  useEffect(() => {
    fetchReport();
  }, [fetchReport]);

  useEffect(() => {
    api.get('/warehouses')
      .then(({ data: response }) => setWarehouses(extractList<Warehouse>(response)))
      .catch((err) => toast.error(extractErrorMessage(err, 'Failed to load warehouses')));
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
    { header: 'PO Reference', accessor: (row: any) => row.referenceNumber ?? row.poNumber ?? row.id },
    { header: 'Supplier', accessor: (row: any) => row.supplier?.name ?? row.supplierName ?? '—' },
    { header: 'Warehouse', accessor: (row: any) => row.warehouse?.name ?? row.warehouseName ?? row.warehouseId ?? '—' },
    {
      header: 'Status',
      accessor: (row: any) => <span className="badge badge-info">{String(row.status ?? '—').replace(/_/g, ' ')}</span>,
    },
    { header: 'Currency', accessor: (row: any) => row.currency ?? '—' },
    { header: 'Exchange Rate', accessor: (row: any) => row.exchangeRate ?? '—' },
    { header: 'Origin', accessor: (row: any) => row.originCountry ?? '—' },
    { header: 'Shipment', accessor: (row: any) => row.shipmentReference ?? '—' },
    {
      header: 'Landed Costs',
      accessor: (row: any) => {
        const total = ['freightCost', 'customsCost', 'insuranceCost', 'otherLandedCost']
          .reduce((sum, key) => sum + Number.parseFloat(row[key] ?? '0'), 0);
        return total.toFixed(2);
      },
    },
    { header: 'Total', accessor: (row: any) => row.totalAmount ?? row.total ?? '—' },
    { header: 'Created', accessor: (row: any) => row.createdAt ? new Date(row.createdAt).toLocaleDateString() : '—' },
  ];

  const canGoNext = totalPages !== null ? page < totalPages : data.length === PAGE_SIZE;

  return (
    <DashboardLayout title="Import POs Report">
      <div className="page-header">
        <div>
          <h1 className="page-title">Import Purchase Orders</h1>
          <p className="page-subtitle">Review import orders, shipment references, and landed costs</p>
        </div>
      </div>

      <div className="card">
        <form onSubmit={applyFilters} style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'end', marginBottom: 16 }}>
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
            <label className="form-label">Status</label>
            <select className="form-input" value={filters.status} onChange={(event) => setFilters((current) => ({ ...current, status: event.target.value }))}>
              <option value="">All statuses</option>
              {statuses.map((status) => <option key={status} value={status}>{status.replace(/_/g, ' ')}</option>)}
            </select>
          </div>
          <button type="submit" className="btn-primary">Apply Filters</button>
        </form>

        <div style={{ color: '#64748b', fontSize: 12.5, marginBottom: 12 }}>
          {totalItems ?? data.length} import orders — Page {page}{totalPages !== null ? ` of ${totalPages}` : ''}
        </div>
        <DataTable columns={columns as never} data={data as never} loading={loading} emptyMessage="No import purchase orders found" />
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 12, gap: 8 }}>
          {page > 1 && <button type="button" className="btn-secondary" disabled={loading} onClick={() => { setLoading(true); setPage((current) => current - 1); }}>Previous</button>}
          {canGoNext && <button type="button" className="btn-secondary" disabled={loading} onClick={() => { setLoading(true); setPage((current) => current + 1); }}>Next</button>}
        </div>
        {summary !== null && summary !== undefined && (
          <details style={{ marginTop: 16 }}>
            <summary style={{ cursor: 'pointer', fontWeight: 600, color: '#334155' }}>Currency summaries</summary>
            <pre style={{ whiteSpace: 'pre-wrap', overflowX: 'auto', maxHeight: 300, background: '#f8fafc', padding: 12, borderRadius: 8, fontSize: 12 }}>
              {JSON.stringify(summary, null, 2)}
            </pre>
          </details>
        )}
      </div>
    </DashboardLayout>
  );
}
