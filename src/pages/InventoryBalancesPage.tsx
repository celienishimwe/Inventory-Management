import React, { useEffect, useState, useCallback } from 'react';
import DashboardLayout from '../components/DashboardLayout';
import DataTable from '../components/DataTable';
import Modal from '../components/Modal';
import { InventoryBalance, Product, Warehouse } from '../types';
import api from '../lib/api';
import { toast } from 'react-toastify';
import { RefreshCw, CheckCircle2, AlertTriangle } from 'lucide-react';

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

export default function InventoryBalancesPage() {
  const [data, setData] = useState<InventoryBalance[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [warehouseId, setWarehouseId] = useState('');
  const [productId, setProductId] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState<number | null>(null);
  const [totalItems, setTotalItems] = useState<number | null>(null);
  const [reconciling, setReconciling] = useState(false);
  const [reconciliationModal, setReconciliationModal] = useState(false);
  const [reconciliationData, setReconciliationData] = useState<any>(null);

  const fetchBalances = useCallback(async () => {
    setLoading(true);
    try {
      const params: Record<string, string | number> = { page, pageSize: PAGE_SIZE };
      if (warehouseId) params.warehouseId = warehouseId;
      if (productId) params.productId = productId;
      const { data: response } = await api.get('/inventory/balances', { params });
      const result = response?.data ?? response;
      const balances = Array.isArray(result) ? result : result?.data ?? [];
      const meta = response?.meta ?? result?.meta;
      setData(Array.isArray(balances) ? balances : []);
      setTotalPages(Number.isInteger(meta?.totalPages) ? meta.totalPages : null);
      setTotalItems(Number.isInteger(meta?.totalItems) ? meta.totalItems : null);
    } catch (err: any) {
      toast.error(extractErrorMessage(err, 'Failed to load inventory balances'));
    } finally {
      setLoading(false);
    }
  }, [page, warehouseId, productId]);

  useEffect(() => {
    fetchBalances();
  }, [fetchBalances]);

  useEffect(() => {
    api.get('/warehouses')
      .then(({ data: response }) => setWarehouses(extractList<Warehouse>(response)))
      .catch((err) => toast.error(extractErrorMessage(err, 'Failed to load warehouses')));
    api.get('/products', { params: { page: 1, pageSize: 100 } })
      .then(({ data: response }) => setProducts(extractList<Product>(response)))
      .catch((err) => toast.error(extractErrorMessage(err, 'Failed to load products')));
  }, []);

  const handleReconcile = async () => {
    setReconciling(true);
    try {
      const { data: response } = await api.get('/inventory/reconciliation');
      setReconciliationData(response?.data ?? response);
      setReconciliationModal(true);
    } catch (err: any) {
      toast.error(extractErrorMessage(err, 'Reconciliation check failed'));
    } finally {
      setReconciling(false);
    }
  };

  const getAvailableClass = (available: string) => {
    const value = Number.parseFloat(available);
    if (value <= 0) return 'badge-danger';
    if (value < 10) return 'badge-warning';
    return 'badge-success';
  };

  const columns = [
    { key: 'product', header: 'Product', render: (row: InventoryBalance) => row.product?.name ?? row.productId },
    { key: 'sku', header: 'SKU', render: (row: InventoryBalance) => row.product?.sku ?? '—' },
    { key: 'warehouse', header: 'Warehouse', render: (row: InventoryBalance) => row.warehouse?.name ?? row.warehouseId },
    { key: 'location', header: 'Location', render: (row: InventoryBalance) => row.location?.name ?? row.locationId },
    { key: 'onHand', header: 'On Hand', render: (row: InventoryBalance) => <strong>{row.onHand}</strong> },
    { key: 'reserved', header: 'Reserved', render: (row: InventoryBalance) => <span style={{ color: '#d97706' }}>{row.reserved}</span> },
    {
      key: 'available',
      header: 'Available',
      render: (row: InventoryBalance) => <span className={`badge ${getAvailableClass(row.available)}`}>{row.available}</span>,
    },
  ];

  const canGoNext = totalPages !== null ? page < totalPages : data.length === PAGE_SIZE;
  const isBalanced = reconciliationData?.isBalanced ?? reconciliationData?.balanced;
  const discrepancies = reconciliationData?.discrepancies;

  return (
    <DashboardLayout title="Inventory Balances">
      <div className="page-header">
        <div>
          <h1 className="page-title">Inventory Balances</h1>
          <p className="page-subtitle">On-hand, reserved, and available stock across warehouse locations</p>
        </div>
        <button type="button" className="btn-secondary" onClick={handleReconcile} disabled={reconciling}>
          <RefreshCw size={15} className={reconciling ? 'animate-spin' : ''} />
          {reconciling ? 'Reconciling…' : 'Run Ledger Reconciliation'}
        </button>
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
            {totalItems ?? data.length} balance records — Page {page}{totalPages !== null ? ` of ${totalPages}` : ''}
          </span>
        </div>
        <DataTable columns={columns as never} data={data as never} loading={loading} emptyMessage="No inventory records found" />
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

      <Modal
        isOpen={reconciliationModal}
        onClose={() => setReconciliationModal(false)}
        title="Inventory Reconciliation Audit"
        size="md"
      >
        {reconciliationData && (
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
              {isBalanced === true ? (
                <div style={{ color: '#16a34a', display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700 }}>
                  <CheckCircle2 size={22} />
                  <span>Inventory balances match the movement ledger</span>
                </div>
              ) : isBalanced === false ? (
                <div style={{ color: '#dc2626', display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700 }}>
                  <AlertTriangle size={22} />
                  <span>Variance detected in the inventory ledger</span>
                </div>
              ) : (
                <span style={{ color: '#64748b' }}>Reconciliation result received</span>
              )}
            </div>

            <div style={{ background: '#f8fafc', borderRadius: 8, padding: 14, fontSize: 13, lineHeight: 1.6 }}>
              <p><strong>Total balance units:</strong> {reconciliationData.totalBalanceUnits ?? '—'}</p>
              <p><strong>Total ledger units:</strong> {reconciliationData.totalLedgerUnits ?? '—'}</p>
              <p><strong>Mismatches:</strong> {Array.isArray(discrepancies) ? discrepancies.length : 0}</p>
            </div>
            {Array.isArray(discrepancies) && discrepancies.length > 0 && (
              <pre style={{ whiteSpace: 'pre-wrap', overflowX: 'auto', maxHeight: 260, marginTop: 14, fontSize: 11 }}>
                {JSON.stringify(discrepancies, null, 2)}
              </pre>
            )}
          </div>
        )}
      </Modal>
    </DashboardLayout>
  );
}
