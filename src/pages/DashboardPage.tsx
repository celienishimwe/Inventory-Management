import React, { useCallback, useEffect, useState } from 'react';
import DashboardLayout from '../components/DashboardLayout';
import { AlertTriangle, Boxes, Building2, ClipboardList, Package, RefreshCw, Truck, Wallet } from 'lucide-react';
import api from '../lib/api';
import { toast } from 'react-toastify';

interface DashboardMetrics {
  totalProducts?: number;
  totalWarehouses?: number;
  openOrders?: number;
  lowStockCount?: number;
  availableQuantity?: string | number;
  inventoryValue?: string | number;
  currency?: string;
  inTransitDeliveries?: number;
  overdueDeliveries?: number;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function firstNumber(...values: unknown[]): number | undefined {
  for (const value of values) {
    const number = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : NaN;
    if (Number.isFinite(number)) return number;
  }
  return undefined;
}

function firstValue(...values: unknown[]): string | number | undefined {
  return values.find((value): value is string | number =>
    (typeof value === 'string' && value.trim().length > 0) || (typeof value === 'number' && Number.isFinite(value)),
  );
}

function unwrapDashboard(body: unknown): DashboardMetrics {
  const outer = asRecord(body);
  const responseData = asRecord(outer?.data);
  const root = asRecord(responseData?.data) ?? responseData ?? outer ?? {};
  const data = asRecord(root.dashboard) ?? asRecord(root.metrics) ?? root;
  const summary = asRecord(data.summary) ?? asRecord(data.overview) ?? asRecord(data.stats) ?? {};
  const catalog = asRecord(data.catalog) ?? asRecord(summary.catalog) ?? {};
  const products = asRecord(data.products) ?? asRecord(summary.products) ?? {};
  const warehouses = asRecord(data.warehouses) ?? asRecord(summary.warehouses) ?? {};
  const deliverySummary = asRecord(data.deliveries) ?? asRecord(data.deliverySummary) ?? asRecord(summary.deliveries) ?? {};
  const stockSummary = asRecord(data.inventory) ?? asRecord(data.stock) ?? asRecord(summary.inventory) ?? {};
  const valuationSummary = asRecord(data.valuation) ?? asRecord(stockSummary.valuation) ?? {};
  const orderSummary = asRecord(data.orders) ?? asRecord(summary.orders) ?? {};
  const salesOrderSummary = asRecord(data.salesOrders) ?? asRecord(orderSummary.sales) ?? {};
  const purchaseOrderSummary = asRecord(data.purchaseOrders) ?? asRecord(orderSummary.purchase) ?? {};
  const salesOpen = asRecord(salesOrderSummary.open);
  const purchaseOpen = asRecord(purchaseOrderSummary.open);
  const pendingSales = firstNumber(data.pendingSalesOrders, salesOrderSummary.openCount, salesOpen?.count, salesOrderSummary.pending);
  const pendingPurchases = firstNumber(data.pendingPurchaseOrders, purchaseOrderSummary.openCount, purchaseOpen?.count, purchaseOrderSummary.pending);
  const pendingOrders = (pendingSales ?? 0) + (pendingPurchases ?? 0);
  const hasPendingOrders = pendingSales !== undefined || pendingPurchases !== undefined;
  const statusCounts = asRecord(deliverySummary.statusCounts) ?? {};
  return {
    totalProducts: firstNumber(
      data.totalProducts, data.productCount, data.productsCount, data.totalProductCount,
      products.total, products.count, products.totalCount, products.totalProducts, products.productCount,
      catalog.totalProducts, catalog.productCount, summary.totalProducts, summary.productCount,
    ),
    totalWarehouses: firstNumber(
      data.totalWarehouses, data.warehouseCount, data.warehousesCount, data.totalWarehouseCount,
      warehouses.total, warehouses.count, warehouses.totalCount, warehouses.totalWarehouses, warehouses.warehouseCount,
      catalog.totalWarehouses, catalog.warehouseCount, summary.totalWarehouses, summary.warehouseCount,
    ),
    openOrders: firstNumber(
      data.openOrders, data.openOrderCount, data.totalOpenOrders, data.pendingOrders, data.totalPendingOrders,
      orderSummary.openCount, orderSummary.openOrders, orderSummary.pending, summary.openOrders, summary.pendingOrders,
      salesOpen?.total, purchaseOpen?.total,
      hasPendingOrders ? pendingOrders : undefined,
    ),
    lowStockCount: firstNumber(
      data.lowStockCount, data.lowStockItems, data.lowStockLocations, data.lowStockProductsCount,
      stockSummary.lowStockCount, stockSummary.lowStockItems, stockSummary.lowStockLocations,
      summary.lowStockCount, summary.lowStockItems,
    ),
    availableQuantity: firstValue(
      data.availableQuantity, data.totalAvailableQuantity, data.totalAvailable,
      stockSummary.availableQuantity, stockSummary.totalAvailableQuantity, stockSummary.available,
      stockSummary.availableStock, data.availableStock, data.totalStock,
    ),
    inventoryValue: firstValue(
      data.inventoryValue, data.totalInventoryValue, data.totalValue,
      stockSummary.inventoryValue, stockSummary.totalValue,
      valuationSummary.totalValue, valuationSummary.totalValuation,
    ),
    currency: firstValue(data.currency, data.baseCurrency, stockSummary.currency, valuationSummary.currency) as string | undefined,
    inTransitDeliveries: firstNumber(
      data.inTransitDeliveries, data.inTransitDeliveryCount, deliverySummary.inTransit,
      deliverySummary.inTransitCount, deliverySummary.inTransitDeliveries, statusCounts.IN_TRANSIT,
    ),
    overdueDeliveries: firstNumber(
      data.overdueDeliveries, data.overdueDeliveryCount, deliverySummary.overdue,
      deliverySummary.overdueCount, statusCounts.OVERDUE,
    ),
  };
}

function extractRowsAndMeta(body: unknown): { rows: unknown[]; meta?: Record<string, unknown>; result?: Record<string, unknown> } {
  const outer = asRecord(body);
  const data = asRecord(outer?.data);
  const resultValue = outer?.data ?? body;
  const result = asRecord(resultValue);
  const nestedResult = asRecord(result?.data);
  const rows = Array.isArray(resultValue)
    ? resultValue
    : Array.isArray(result?.items)
      ? result.items
      : Array.isArray(result?.data)
        ? result.data
        : Array.isArray(nestedResult?.items)
          ? nestedResult.items
          : Array.isArray(nestedResult?.data)
            ? nestedResult.data
        : Array.isArray(result?.products)
          ? result.products
          : Array.isArray(result?.warehouses)
            ? result.warehouses
            : [];
  const meta = asRecord(outer?.meta) ?? asRecord(result?.meta) ?? asRecord(data?.meta);
  return { rows, meta, result };
}

function reportedCount(body: unknown, pageSize = 100): number | undefined {
  const { rows, meta, result } = extractRowsAndMeta(body);
  const total = firstNumber(meta?.totalItems, meta?.total, meta?.totalCount, result?.totalItems, result?.total, result?.count);
  if (total !== undefined) return total;
  return rows.length < pageSize ? rows.length : undefined;
}

async function fetchOpenOrdersCount(): Promise<number | undefined> {
  const statuses = [
    { endpoint: '/sales-orders', status: 'DRAFT' },
    { endpoint: '/sales-orders', status: 'CONFIRMED' },
    { endpoint: '/sales-orders', status: 'RESERVED' },
    { endpoint: '/sales-orders', status: 'PARTIALLY_FULFILLED' },
    { endpoint: '/purchase-orders', status: 'DRAFT' },
    { endpoint: '/purchase-orders', status: 'SUBMITTED' },
    { endpoint: '/purchase-orders', status: 'APPROVED' },
    { endpoint: '/purchase-orders', status: 'PARTIALLY_RECEIVED' },
  ];
  const counts = await Promise.all(statuses.map(async ({ endpoint, status }) => {
    const { data: body } = await api.get(endpoint, { params: { page: 1, pageSize: 1, status } });
    return reportedCount(body, 1);
  }));
  return counts.every((count): count is number => count !== undefined)
    ? counts.reduce((total, count) => total + count, 0)
    : undefined;
}

async function fetchValuationFallback(): Promise<Pick<DashboardMetrics, 'availableQuantity' | 'inventoryValue' | 'currency'>> {
  const { data: body } = await api.get('/reports/inventory-valuation', { params: { page: 1, pageSize: 1 } });
  const { result } = extractRowsAndMeta(body);
  const data = asRecord(result?.data) ?? result ?? {};
  const summary = asRecord(data.summary) ?? asRecord(data.valuation) ?? asRecord(result?.summary) ?? {};
  return {
    availableQuantity: firstValue(
      data.totalAvailableQuantity, data.availableQuantity, data.totalAvailable,
      summary.totalAvailableQuantity, summary.availableQuantity, summary.totalAvailable, summary.availableStock,
    ),
    inventoryValue: firstValue(data.totalValue, data.totalValuation, data.inventoryValue, summary.totalValue, summary.totalValuation),
    currency: firstValue(data.currency, summary.currency) as string | undefined,
  };
}

function formatCurrency(value: string | number, currency?: string): string {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return String(value);
  if (currency) {
    try {
      return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(amount);
    } catch {
      return `${currency} ${amount.toLocaleString()}`;
    }
  }
  return amount.toLocaleString();
}

export default function DashboardPage() {
  const [data, setData] = useState<DashboardMetrics | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const fetchDashboard = useCallback(async () => {
    setLoadError('');
    try {
      let metrics: DashboardMetrics = {};
      let dashboardError: unknown;
      try {
        const { data: response } = await api.get('/dashboard');
        metrics = unwrapDashboard(response);
      } catch (error: unknown) {
        dashboardError = error;
      }

      const fallbackTasks: Promise<void>[] = [];
      if (metrics.totalProducts === undefined) {
        fallbackTasks.push(
          api.get('/products', { params: { page: 1, pageSize: 100 } })
            .then(({ data: body }) => { metrics.totalProducts = reportedCount(body); })
            .catch((error: unknown) => { throw new Error(`Product count fallback failed: ${error instanceof Error ? error.message : 'request failed'}`); }),
        );
      }
      if (metrics.totalWarehouses === undefined) {
        fallbackTasks.push(
          api.get('/warehouses')
            .then(({ data: body }) => { metrics.totalWarehouses = reportedCount(body); })
            .catch((error: unknown) => { throw new Error(`Warehouse count fallback failed: ${error instanceof Error ? error.message : 'request failed'}`); }),
        );
      }
      if (metrics.openOrders === undefined) {
        fallbackTasks.push(
          fetchOpenOrdersCount()
            .then((count) => { metrics.openOrders = count; })
            .catch((error: unknown) => { throw new Error(`Open orders fallback failed: ${error instanceof Error ? error.message : 'request failed'}`); }),
        );
      }
      if (metrics.lowStockCount === undefined) {
        fallbackTasks.push(
          api.get('/reports/low-stock', { params: { page: 1, pageSize: 1 } })
            .then(({ data: body }) => {
              const { meta, result } = extractRowsAndMeta(body);
              const report = asRecord(result?.data) ?? result ?? {};
              const summary = asRecord(report.summary) ?? asRecord(meta) ?? {};
              metrics.lowStockCount = firstNumber(meta?.totalItems, meta?.total, report.lowStockCount, summary.lowStockCount);
            })
            .catch((error: unknown) => { throw new Error(`Low-stock count fallback failed: ${error instanceof Error ? error.message : 'request failed'}`); }),
        );
      }
      if (metrics.availableQuantity === undefined || metrics.inventoryValue === undefined) {
        fallbackTasks.push(
          fetchValuationFallback().then((valuation) => {
            if (metrics.availableQuantity === undefined) metrics.availableQuantity = valuation.availableQuantity;
            if (metrics.inventoryValue === undefined) metrics.inventoryValue = valuation.inventoryValue;
            if (metrics.currency === undefined) metrics.currency = valuation.currency;
          }).catch((error: unknown) => { throw new Error(`Inventory valuation fallback failed: ${error instanceof Error ? error.message : 'request failed'}`); }),
        );
      }

      const fallbackResults = await Promise.allSettled(fallbackTasks);
      const fallbackErrors = fallbackResults
        .filter((result): result is PromiseRejectedResult => result.status === 'rejected')
        .map((result) => result.reason instanceof Error ? result.reason.message : 'A dashboard metric fallback failed');

      setData(metrics);
      if (dashboardError) {
        const message = dashboardError instanceof Error ? dashboardError.message : 'Dashboard summary request failed';
        setLoadError(fallbackErrors.length > 0 ? `${message}. ${fallbackErrors.join('. ')}` : 'Dashboard summary is unavailable; showing metrics that could be loaded from detail reports.');
        toast.error(message);
      } else if (fallbackErrors.length > 0) {
        setLoadError(fallbackErrors.join('. '));
        toast.error('Some dashboard metrics could not be loaded.');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchDashboard();
  }, [fetchDashboard]);

  const metrics = [
    { label: 'Products', value: data?.totalProducts, icon: Package, color: '#0f766e', background: '#e0f7f6' },
    { label: 'Warehouses', value: data?.totalWarehouses, icon: Building2, color: '#0369a1', background: '#e0f2fe' },
    { label: 'Open Orders', value: data?.openOrders, icon: ClipboardList, color: '#7c3aed', background: '#ede9fe' },
    { label: 'Low-Stock Locations', value: data?.lowStockCount, icon: AlertTriangle, color: '#b45309', background: '#fef3c7' },
    { label: 'Available Quantity', value: data?.availableQuantity, icon: Boxes, color: '#047857', background: '#d1fae5' },
    { label: 'Inventory Value', value: data?.inventoryValue === undefined ? undefined : formatCurrency(data.inventoryValue, data.currency), icon: Wallet, color: '#1d4ed8', background: '#dbeafe' },
    { label: 'Deliveries In Transit', value: data?.inTransitDeliveries, icon: Truck, color: '#c2410c', background: '#ffedd5' },
    { label: 'Overdue Deliveries', value: data?.overdueDeliveries, icon: AlertTriangle, color: '#be123c', background: '#ffe4e6' },
  ];

  return (
    <DashboardLayout title="Dashboard">
      <div className="page-header">
        <div>
          <h1 className="page-title">Inventory Dashboard</h1>
          <p className="page-subtitle">Current organization inventory, orders, and delivery status</p>
        </div>
        <button type="button" className="btn-secondary" onClick={() => { setLoading(true); fetchDashboard(); }} disabled={loading}>
          <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>

      {loadError && (
        <div className="card" role="alert" style={{ color: '#b91c1c', marginBottom: 16 }}>
          {loadError}. Use Refresh to try again.
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 16 }}>
        {metrics.map(({ label, value, icon: Icon, color, background }) => (
          <div className="quick-view-card" key={label} aria-busy={loading}>
            <div className="quick-view-icon" style={{ background, color }}>
              <Icon size={22} />
            </div>
            <div>
              <div className="quick-view-value">{loading ? '…' : value === undefined || value === null ? '—' : typeof value === 'number' ? value.toLocaleString() : value}</div>
              <div className="quick-view-label">{label}</div>
            </div>
          </div>
        ))}
      </div>
    </DashboardLayout>
  );
}
