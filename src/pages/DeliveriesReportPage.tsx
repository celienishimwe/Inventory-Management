import React, { useCallback, useEffect, useState } from 'react';
import DashboardLayout from '../components/DashboardLayout';
import DataTable from '../components/DataTable';
import api from '../lib/api';
import { toast } from 'react-toastify';
import { DeliveryStatus, SalesOrder, Warehouse } from '../types';

const PAGE_SIZE = 20;
const statuses: DeliveryStatus[] = ['IN_TRANSIT', 'DELIVERED', 'FAILED'];

interface DeliveryReportRow {
  id?: string;
  salesOrderId?: string;
  referenceNumber?: string;
  customerName?: string;
  customer?: { name?: string };
  warehouseId?: string;
  warehouseName?: string;
  warehouse?: { name?: string };
  salesOrder?: { id?: string; referenceNumber?: string; warehouseId?: string; customer?: { name?: string }; warehouse?: { name?: string }; deliveryAddress?: string };
  order?: { id?: string; referenceNumber?: string; warehouseId?: string; customer?: { name?: string }; warehouse?: { name?: string }; deliveryAddress?: string };
  status?: DeliveryStatus;
  deliveryAddress?: string;
  carrier?: string;
  driverName?: string;
  driverPhone?: string;
  trackingReference?: string;
  estimatedDeliveryAt?: string;
  proofOfDelivery?: string;
  createdAt?: string;
  isOverdue?: boolean;
}

interface ReportFilters {
  from: string;
  to: string;
  warehouseId: string;
  status: string;
}

function extractRows<T>(body: any): T[] {
  const candidates = [
    body?.data?.data,
    body?.data?.items,
    body?.data?.deliveries,
    body?.items,
    body?.deliveries,
    body?.data,
    body,
  ];
  return candidates.find(Array.isArray) ?? [];
}

function errorMessage(err: any, fallback: string): string {
  const response = err?.response?.data;
  if (Array.isArray(response?.errors) && response.errors.length > 0) {
    return response.errors
      .map((item: any) => item.field ? `${item.field}: ${item.message}` : item.message ?? JSON.stringify(item))
      .join('; ');
  }
  if (!err?.response) return 'Unable to reach the server. Check your connection and try again.';
  return response?.message ?? err?.message ?? fallback;
}

function httpStatus(err: unknown): number | undefined {
  if (!err || typeof err !== 'object') return undefined;
  return (err as { response?: { status?: number } }).response?.status;
}

function dateTimeStart(value: string): string {
  return new Date(`${value}T00:00:00`).toISOString();
}

function dateTimeEnd(value: string): string {
  return new Date(`${value}T23:59:59.999`).toISOString();
}

function normalizeRows(rows: any[]): DeliveryReportRow[] {
  return rows.flatMap((row) => {
    const order = row.salesOrder ?? row.order ?? row;
    const shipmentList = Array.isArray(row.deliveries)
      ? row.deliveries
      : row.delivery
        ? [row.delivery]
        : null;
    if (!shipmentList) return [row];
    return shipmentList.map((shipment: any) => ({
      ...row,
      ...shipment,
      salesOrder: order,
    }));
  });
}

function filterFallbackRows(rows: DeliveryReportRow[], filters: ReportFilters): DeliveryReportRow[] {
  const start = filters.from ? new Date(dateTimeStart(filters.from)).getTime() : null;
  const end = filters.to ? new Date(dateTimeEnd(filters.to)).getTime() : null;
  return rows.filter((row) => {
    if (filters.status && row.status !== filters.status) return false;
    const warehouseId = row.warehouseId ?? row.salesOrder?.warehouseId ?? row.order?.warehouseId;
    if (filters.warehouseId && warehouseId !== filters.warehouseId) return false;
    if (start !== null || end !== null) {
      if (!row.estimatedDeliveryAt) return false;
      const eta = new Date(row.estimatedDeliveryAt).getTime();
      if (!Number.isFinite(eta) || (start !== null && eta < start) || (end !== null && eta > end)) return false;
    }
    return true;
  });
}

async function loadDeliveryHistoryFallback(): Promise<DeliveryReportRow[]> {
  const { data: ordersBody } = await api.get('/sales-orders', { params: { page: 1, pageSize: PAGE_SIZE } });
  const orders = extractRows<SalesOrder>(ordersBody?.data ?? ordersBody).filter((order) => order.id);
  const ordersWithDeliveries: any[] = [];

  for (let index = 0; index < orders.length; index += 4) {
    const batch = orders.slice(index, index + 4);
    const batchWithDeliveries = await Promise.all(batch.map(async (order) => {
      if (Array.isArray((order as SalesOrder & { deliveries?: unknown[] }).deliveries)) return order;
      const { data } = await api.get(`/sales-orders/${order.id}/deliveries`);
      return { ...order, deliveries: extractRows<any>(data?.data ?? data) };
    }));
    ordersWithDeliveries.push(...batchWithDeliveries);
  }

  return normalizeRows(ordersWithDeliveries);
}

function linkForProof(value?: string): React.ReactNode {
  if (!value) return '—';
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' || url.protocol === 'http:') {
      return <a href={url.href} target="_blank" rel="noopener noreferrer">View proof</a>;
    }
  } catch {
    return value;
  }
  return value;
}

export default function DeliveriesReportPage() {
  const [rows, setRows] = useState<DeliveryReportRow[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState<number | null>(null);
  const [totalItems, setTotalItems] = useState<number | null>(null);
  const [statusCounts, setStatusCounts] = useState<Record<string, number>>({});
  const [overdueCount, setOverdueCount] = useState<number | null>(null);
  const [fallbackMode, setFallbackMode] = useState(false);
  const [filters, setFilters] = useState<ReportFilters>({ from: '', to: '', warehouseId: '', status: '' });
  const [appliedFilters, setAppliedFilters] = useState<ReportFilters>({ from: '', to: '', warehouseId: '', status: '' });

  const fetchReport = useCallback(async () => {
    setLoading(true);
    try {
      const params: Record<string, string | number> = { page, pageSize: PAGE_SIZE };
      if (appliedFilters.from) params.from = dateTimeStart(appliedFilters.from);
      if (appliedFilters.to) params.to = dateTimeEnd(appliedFilters.to);
      if (appliedFilters.warehouseId) params.warehouseId = appliedFilters.warehouseId;
      if (appliedFilters.status) params.status = appliedFilters.status;
      const { data: body } = await api.get('/reports/deliveries', { params });
      const result = body?.data ?? body;
      const resultRows = extractRows<any>(result);
      setRows(normalizeRows(resultRows));
      setFallbackMode(false);
      const meta = body?.meta ?? result?.meta;
      setTotalPages(Number.isInteger(meta?.totalPages) ? meta.totalPages : null);
      setTotalItems(Number.isInteger(meta?.totalItems) ? meta.totalItems : null);

      const summary = result?.summary ?? body?.summary ?? meta;
      const counts = result?.statusCounts ?? summary?.statusCounts ?? body?.statusCounts ?? {};
      setStatusCounts(counts);
      const overdue = result?.overdueCount ?? summary?.overdueCount ?? body?.overdueCount ?? meta?.overdueCount;
      setOverdueCount(Number.isFinite(Number(overdue)) ? Number(overdue) : null);
    } catch (err: any) {
      const statusCode = httpStatus(err);
      if (statusCode !== undefined && statusCode >= 500) {
        try {
          const fallbackRows = filterFallbackRows(await loadDeliveryHistoryFallback(), appliedFilters);
          setRows(fallbackRows);
          setTotalPages(null);
          setTotalItems(fallbackRows.length);
          setFallbackMode(true);
          const counts = Object.fromEntries(statuses.map((status) => [
            status,
            fallbackRows.filter((row) => row.status === status).length,
          ]));
          setStatusCounts(counts);
          setOverdueCount(fallbackRows.filter((row) => row.isOverdue ?? (
            !!row.estimatedDeliveryAt &&
            new Date(row.estimatedDeliveryAt).getTime() < Date.now() &&
            row.status !== 'DELIVERED' &&
            row.status !== 'FAILED'
          )).length);
        } catch (fallbackError: unknown) {
          toast.error(`Delivery report failed: ${errorMessage(err, 'Internal server error')}. Delivery history fallback failed: ${errorMessage(fallbackError, 'Unable to load sales order deliveries')}`);
        }
      } else {
        toast.error(errorMessage(err, 'Failed to load delivery report'));
      }
    } finally {
      setLoading(false);
    }
  }, [page, appliedFilters]);

  useEffect(() => {
    fetchReport();
  }, [fetchReport]);

  useEffect(() => {
    api.get('/warehouses')
      .then(({ data }) => setWarehouses(extractRows<Warehouse>(data)))
      .catch((err) => toast.error(errorMessage(err, 'Failed to load warehouses')));
  }, []);

  const applyFilters = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (filters.from && filters.to && filters.from > filters.to) {
      toast.error('The start date must be on or before the end date');
      return;
    }
    setPage(1);
    setAppliedFilters({ ...filters });
  };

  const columns = [
    {
      header: 'Sales Order',
      accessor: (row: DeliveryReportRow) => row.salesOrder?.referenceNumber ?? row.order?.referenceNumber ?? row.referenceNumber ?? row.salesOrderId ?? '—',
    },
    {
      header: 'Customer',
      accessor: (row: DeliveryReportRow) => row.salesOrder?.customer?.name ?? row.order?.customer?.name ?? row.customer?.name ?? row.customerName ?? '—',
    },
    {
      header: 'Warehouse',
      accessor: (row: DeliveryReportRow) => row.salesOrder?.warehouse?.name ?? row.order?.warehouse?.name ?? row.warehouse?.name ?? row.warehouseName ?? warehouses.find((warehouse) => warehouse.id === row.warehouseId)?.name ?? '—',
    },
    {
      header: 'Status',
      accessor: (row: DeliveryReportRow) => (
        <span className={`badge ${row.status === 'DELIVERED' ? 'badge-success' : row.status === 'FAILED' ? 'badge-danger' : 'badge-warning'}`}>
          {row.status?.replace(/_/g, ' ') ?? '—'}
        </span>
      ),
    },
    { header: 'Carrier / Driver', accessor: (row: DeliveryReportRow) => [row.carrier, row.driverName].filter(Boolean).join(' / ') || '—' },
    { header: 'Tracking', accessor: (row: DeliveryReportRow) => row.trackingReference ?? '—' },
    { header: 'Destination', accessor: (row: DeliveryReportRow) => row.deliveryAddress ?? row.salesOrder?.deliveryAddress ?? row.order?.deliveryAddress ?? '—' },
    { header: 'Estimated Delivery', accessor: (row: DeliveryReportRow) => row.estimatedDeliveryAt ? new Date(row.estimatedDeliveryAt).toLocaleString() : '—' },
    { header: 'Proof', accessor: (row: DeliveryReportRow) => linkForProof(row.proofOfDelivery) },
    {
      header: 'ETA',
      accessor: (row: DeliveryReportRow) => {
        const isOverdue = row.isOverdue ?? (
          !!row.estimatedDeliveryAt &&
          new Date(row.estimatedDeliveryAt).getTime() < Date.now() &&
          row.status !== 'DELIVERED' &&
          row.status !== 'FAILED'
        );
        return isOverdue ? <span className="badge badge-danger">Overdue</span> : 'On track';
      },
    },
  ];

  const canGoNext = !fallbackMode && (totalPages !== null ? page < totalPages : rows.length === PAGE_SIZE);

  return (
    <DashboardLayout title="Deliveries Report">
      <div className="page-header">
        <div>
          <h1 className="page-title">Outbound Deliveries</h1>
          <p className="page-subtitle">Track dispatched shipments, delivery status, and overdue ETAs</p>
        </div>
      </div>

      <div className="card">
        <form onSubmit={applyFilters} style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'end', marginBottom: 16 }}>
          <div>
            <label className="form-label">ETA From</label>
            <input type="date" className="form-input" value={filters.from} onChange={(event) => setFilters((current) => ({ ...current, from: event.target.value }))} />
          </div>
          <div>
            <label className="form-label">ETA To</label>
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

        {fallbackMode && (
          <div role="status" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 14, padding: 12, borderRadius: 8, background: '#fffbeb', border: '1px solid #fde68a', color: '#92400e', fontSize: 13 }}>
            The deliveries report service is currently unavailable. Showing matching delivery histories from the latest {PAGE_SIZE} sales orders; totals may be incomplete.
            <button type="button" className="btn-secondary btn-sm" disabled={loading} onClick={fetchReport}>Retry report</button>
          </div>
        )}

        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 14 }}>
          {statuses.map((status) => (
            <div key={status} style={{ background: '#f8fafc', borderRadius: 8, padding: '10px 14px' }}>
              <div style={{ color: '#64748b', fontSize: 12 }}>{status.replace(/_/g, ' ')}</div>
              <strong>{statusCounts[status] ?? '—'}</strong>
            </div>
          ))}
          <div style={{ background: '#fff1f2', borderRadius: 8, padding: '10px 14px' }}>
            <div style={{ color: '#be123c', fontSize: 12 }}>Overdue</div>
            <strong>{overdueCount ?? '—'}</strong>
          </div>
        </div>

        <div style={{ color: '#64748b', fontSize: 12.5, marginBottom: 12 }}>
          {fallbackMode ? `${rows.length} matching shipments from recent orders (fallback)` : `${totalItems ?? rows.length} shipments — Page ${page}${totalPages !== null ? ` of ${totalPages}` : ''}`}
        </div>
        <DataTable columns={columns as never} data={rows as never} loading={loading} emptyMessage="No deliveries match the selected filters" />
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
          {page > 1 && <button type="button" className="btn-secondary" disabled={loading} onClick={() => setPage((current) => current - 1)}>Previous</button>}
          {canGoNext && <button type="button" className="btn-secondary" disabled={loading} onClick={() => setPage((current) => current + 1)}>Next</button>}
        </div>
      </div>
    </DashboardLayout>
  );
}
