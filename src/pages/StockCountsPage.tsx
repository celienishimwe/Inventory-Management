import React, { useCallback, useEffect, useState } from 'react';
import DashboardLayout from '../components/DashboardLayout';
import DataTable from '../components/DataTable';
import Modal from '../components/Modal';
import { Ban, CheckCircle, Eye, Plus } from 'lucide-react';
import { useFieldArray, useForm } from 'react-hook-form';
import { toast } from 'react-toastify';
import api from '../lib/api';
import { Product, StockCount, StockCountLine, StockCountStatus, Warehouse } from '../types';

type CountAction = 'submit' | 'approve' | 'reject' | 'post';

interface StockCountForm {
  warehouseId: string;
  reason: string;
  items: { productId: string; locationId: string }[];
}

const PAGE_SIZE = 20;
const countPattern = /^\d{1,16}(?:\.\d{1,3})?$/;
const statuses: StockCountStatus[] = ['DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'POSTED'];
const statusBadges: Record<StockCountStatus, string> = {
  DRAFT: 'badge-gray',
  SUBMITTED: 'badge-info',
  APPROVED: 'badge-teal',
  REJECTED: 'badge-danger',
  POSTED: 'badge-success',
};
const actionMessages: Record<CountAction, string> = {
  submit: 'Stock count submitted for review',
  approve: 'Stock count approved',
  reject: 'Stock count rejected',
  post: 'Stock count corrections posted to inventory',
};

function extractRows<T>(body: any): T[] {
  const candidates = [
    body?.data?.data,
    body?.data?.items,
    body?.data?.stockCounts,
    body?.items,
    body?.stockCounts,
    body?.data,
    body,
  ];
  return candidates.find(Array.isArray) ?? [];
}

function unwrap<T>(body: any): T {
  return (body?.data?.data ?? body?.data ?? body) as T;
}

function getCountLines(count: StockCount): StockCountLine[] {
  return count.items ?? count.lines ?? [];
}

function systemQuantity(line: StockCountLine): string | undefined {
  const extended = line as StockCountLine & { systemQty?: string };
  return line.systemQuantity ?? line.systemOnHand ?? line.expectedQuantity ?? extended.systemQty;
}

function discrepancy(line: StockCountLine): string {
  const stored = line.discrepancy ?? line.delta ?? line.variance;
  if (stored !== undefined) return stored;
  const expected = Number(systemQuantity(line));
  const counted = Number(line.countedQuantity);
  return systemQuantity(line) !== undefined && line.countedQuantity !== null && line.countedQuantity !== undefined && Number.isFinite(expected) && Number.isFinite(counted)
    ? String(counted - expected)
    : '—';
}

function errorMessage(err: any, fallback: string): string {
  if (err?.code === 'ECONNABORTED' || err?.message?.includes('timeout')) {
    return 'The server took too long to respond. Please try again.';
  }
  if (!err?.response) return 'Unable to reach the server. Check your connection and try again.';
  const response = err.response.data;
  if (Array.isArray(response?.errors) && response.errors.length > 0) {
    return response.errors
      .map((item: any) => item.field ? `${item.field}: ${item.message}` : item.message ?? JSON.stringify(item))
      .join('; ');
  }
  return response?.message ?? err?.message ?? fallback;
}

export default function StockCountsPage() {
  const [counts, setCounts] = useState<StockCount[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingResources, setLoadingResources] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [actioningId, setActioningId] = useState<string | null>(null);
  const [savingLineId, setSavingLineId] = useState<string | null>(null);
  const [selectedStatus, setSelectedStatus] = useState('');
  const [warehouseFilter, setWarehouseFilter] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState<number | null>(null);
  const [totalItems, setTotalItems] = useState<number | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showDetailModal, setShowDetailModal] = useState(false);
  const [showRejectModal, setShowRejectModal] = useState(false);
  const [selectedCount, setSelectedCount] = useState<StockCount | null>(null);
  const [rejectingCount, setRejectingCount] = useState<StockCount | null>(null);
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [countedValues, setCountedValues] = useState<Record<string, string>>({});
  const [rejectionReason, setRejectionReason] = useState('');

  const form = useForm<StockCountForm>({
    defaultValues: {
      warehouseId: '',
      reason: '',
      items: [{ productId: '', locationId: '' }],
    },
  });
  const { fields, append, remove, replace } = useFieldArray({ control: form.control, name: 'items' });
  const selectedWarehouseId = form.watch('warehouseId');
  const selectedWarehouse = warehouses.find((warehouse) => warehouse.id === selectedWarehouseId);

  const fetchCounts = useCallback(async () => {
    setLoading(true);
    try {
      const params: Record<string, string | number> = { page, pageSize: PAGE_SIZE };
      if (selectedStatus) params.status = selectedStatus;
      if (warehouseFilter) params.warehouseId = warehouseFilter;
      const { data: body } = await api.get('/inventory/stock-counts', { params });
      const result = body?.data ?? body;
      setCounts(extractRows<StockCount>(result));
      const meta = body?.meta ?? result?.meta;
      setTotalPages(Number.isInteger(meta?.totalPages) ? meta.totalPages : null);
      setTotalItems(Number.isInteger(meta?.totalItems) ? meta.totalItems : null);
    } catch (err: any) {
      toast.error(errorMessage(err, 'Failed to load stock counts'));
    } finally {
      setLoading(false);
    }
  }, [page, selectedStatus, warehouseFilter]);

  useEffect(() => {
    fetchCounts();
  }, [fetchCounts]);

  useEffect(() => {
    const loadResources = async () => {
      const results = await Promise.allSettled([
        api.get('/warehouses'),
        api.get('/products', { params: { page: 1, pageSize: 100, active: true } }),
      ]);
      if (results[0].status === 'fulfilled') setWarehouses(extractRows<Warehouse>(results[0].value.data));
      else toast.error(errorMessage(results[0].reason, 'Failed to load warehouses'));
      if (results[1].status === 'fulfilled') setProducts(extractRows<Product>(results[1].value.data));
      else toast.error(errorMessage(results[1].reason, 'Failed to load products'));
      setLoadingResources(false);
    };
    loadResources();
  }, []);

  const loadCount = async (id: string) => {
    const { data } = await api.get(`/inventory/stock-counts/${id}`);
    const count = unwrap<StockCount>(data);
    if (!count?.id) throw new Error('The server returned an invalid stock-count response.');
    return count;
  };

  const openDetails = async (count: StockCount) => {
    setSelectedCount(count);
    setCountedValues({});
    setShowDetailModal(true);
    setLoadingDetails(true);
    try {
      const fresh = await loadCount(count.id);
      setSelectedCount(fresh);
      setCountedValues(Object.fromEntries(
        getCountLines(fresh).map((line) => [line.id, line.countedQuantity == null ? '' : String(line.countedQuantity)]),
      ));
    } catch (err: any) {
      toast.error(errorMessage(err, 'Failed to load stock-count details'));
    } finally {
      setLoadingDetails(false);
    }
  };

  const onCreateCount = async (values: StockCountForm) => {
    const payload = {
      warehouseId: values.warehouseId,
      reason: values.reason.trim(),
      items: values.items.map((item) => ({ productId: item.productId, locationId: item.locationId })),
    };
    setSubmitting(true);
    try {
      await api.post('/inventory/stock-counts', payload);
      toast.success('Draft stock-count session created; system quantities were captured');
      setShowCreateModal(false);
      form.reset({ warehouseId: '', reason: '', items: [{ productId: '', locationId: '' }] });
      await fetchCounts();
    } catch (err: any) {
      const fieldErrors = err?.response?.data?.errors;
      if (Array.isArray(fieldErrors)) {
        fieldErrors.forEach((item: any) => {
          if (item.field === 'warehouseId' || item.field === 'reason') {
            form.setError(item.field, { message: item.message });
          }
          const itemField = item.field?.match(/^items\.(\d+)\.(productId|locationId)$/);
          if (itemField) {
            const fieldPath = `items.${Number(itemField[1])}.${itemField[2]}` as `items.${number}.${'productId' | 'locationId'}`;
            form.setError(fieldPath, { message: item.message });
          }
        });
      }
      toast.error(errorMessage(err, 'Failed to create stock-count session'));
    } finally {
      setSubmitting(false);
    }
  };

  const saveCountedQuantity = async (line: StockCountLine) => {
    if (!selectedCount || selectedCount.status !== 'DRAFT') return;
    const countedQuantity = countedValues[line.id]?.trim() ?? '';
    if (!countPattern.test(countedQuantity)) {
      toast.error('Enter a non-negative count with up to 3 decimal places');
      return;
    }
    setSavingLineId(line.id);
    try {
      await api.patch(`/inventory/stock-counts/${selectedCount.id}/items/${line.id}`, { countedQuantity });
      toast.success('Physical count saved');
      const fresh = await loadCount(selectedCount.id);
      setSelectedCount(fresh);
      setCountedValues(Object.fromEntries(
        getCountLines(fresh).map((item) => [item.id, item.countedQuantity == null ? '' : String(item.countedQuantity)]),
      ));
    } catch (err: any) {
      toast.error(errorMessage(err, 'Failed to save physical count'));
    } finally {
      setSavingLineId(null);
    }
  };

  const performAction = async (count: StockCount, action: CountAction, reason?: string) => {
    if (action === 'post' && !window.confirm(`Post stock corrections for ${count.referenceNumber ?? count.id}? This updates inventory and movement history.`)) return;
    setActioningId(count.id);
    try {
      if (action === 'submit') {
        const fresh = await loadCount(count.id);
        const incomplete = getCountLines(fresh).some((line) => line.countedQuantity === null || line.countedQuantity === undefined || String(line.countedQuantity).trim() === '');
        if (incomplete) {
          toast.error('Record a physical quantity for every count line before submitting');
          return;
        }
      }
      await api.post(
        `/inventory/stock-counts/${count.id}/${action}`,
        action === 'reject' ? { reason: reason?.trim() } : undefined,
      );
      toast.success(actionMessages[action]);
      await fetchCounts();
      if (selectedCount?.id === count.id) {
        try {
          const fresh = await loadCount(count.id);
          setSelectedCount(fresh);
          setCountedValues(Object.fromEntries(
            getCountLines(fresh).map((line) => [line.id, line.countedQuantity == null ? '' : String(line.countedQuantity)]),
          ));
        } catch (err: any) {
          toast.error(errorMessage(err, 'Stock-count action succeeded, but details could not be refreshed'));
        }
      }
      setShowRejectModal(false);
      setRejectingCount(null);
      setRejectionReason('');
    } catch (err: any) {
      toast.error(errorMessage(err, `Failed to ${action} stock count`));
    } finally {
      setActioningId(null);
    }
  };

  const openCreate = () => {
    form.reset({ warehouseId: '', reason: '', items: [{ productId: '', locationId: '' }] });
    setShowCreateModal(true);
  };

  const columns = [
    { key: 'referenceNumber', header: 'Reference', render: (count: StockCount) => count.referenceNumber ?? count.id.slice(0, 8) },
    { key: 'warehouse', header: 'Warehouse', render: (count: StockCount) => count.warehouse?.name ?? warehouses.find((warehouse) => warehouse.id === count.warehouseId)?.name ?? count.warehouseId },
    { key: 'reason', header: 'Reason', render: (count: StockCount) => count.reason ?? '—' },
    { key: 'status', header: 'Status', render: (count: StockCount) => <span className={`badge ${statusBadges[count.status]}`}>{count.status}</span> },
    { key: 'createdAt', header: 'Created', render: (count: StockCount) => count.createdAt ? new Date(count.createdAt).toLocaleDateString() : '—' },
    {
      key: 'actions',
      header: 'Actions',
      render: (count: StockCount) => (
        <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
          <button type="button" className="btn-secondary btn-sm" onClick={() => openDetails(count)} title="View stock count"><Eye size={13} /> Details</button>
          {count.status === 'DRAFT' && (
            <button type="button" className="btn-primary btn-sm" disabled={actioningId === count.id} onClick={() => performAction(count, 'submit')}>
              <CheckCircle size={13} /> Submit
            </button>
          )}
          {count.status === 'SUBMITTED' && (
            <>
              <button type="button" className="btn-primary btn-sm" disabled={actioningId === count.id} onClick={() => performAction(count, 'approve')}>Approve</button>
              <button
                type="button"
                className="btn-danger btn-sm"
                disabled={actioningId === count.id}
                onClick={() => { setRejectingCount(count); setRejectionReason(''); setShowRejectModal(true); }}
              >
                <Ban size={13} /> Reject
              </button>
            </>
          )}
          {count.status === 'APPROVED' && (
            <button type="button" className="btn-primary btn-sm" disabled={actioningId === count.id} onClick={() => performAction(count, 'post')}>Post Corrections</button>
          )}
        </div>
      ),
    },
  ];

  const detailLines = selectedCount ? getCountLines(selectedCount) : [];
  const completeCount = detailLines.length > 0 && detailLines.every((line) => line.countedQuantity !== null && line.countedQuantity !== undefined && String(line.countedQuantity).trim() !== '');
  const canGoNext = totalPages !== null ? page < totalPages : counts.length === PAGE_SIZE;

  return (
    <DashboardLayout title="Stock Counts">
      <div className="page-header">
        <div>
          <h1 className="page-title">Stock Counts</h1>
          <p className="page-subtitle">Capture physical quantities, review discrepancies, and post approved stock corrections</p>
        </div>
        <button type="button" className="btn-primary" onClick={openCreate}><Plus size={16} /> New Count Session</button>
      </div>

      <div className="card">
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center', marginBottom: 14 }}>
          <select
            className="form-input"
            style={{ width: 220 }}
            value={selectedStatus}
            aria-label="Filter stock counts by status"
            onChange={(event) => { setSelectedStatus(event.target.value); setPage(1); }}
          >
            <option value="">All statuses</option>
            {statuses.map((status) => <option key={status} value={status}>{status}</option>)}
          </select>
          <select
            className="form-input"
            style={{ width: 240 }}
            value={warehouseFilter}
            aria-label="Filter stock counts by warehouse"
            onChange={(event) => { setWarehouseFilter(event.target.value); setPage(1); }}
          >
            <option value="">All warehouses</option>
            {warehouses.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}
          </select>
          <span style={{ color: '#64748b', fontSize: 12.5 }}>
            {totalItems ?? counts.length} sessions — Page {page}{totalPages !== null ? ` of ${totalPages}` : ''}
          </span>
        </div>
        <DataTable columns={columns as never} data={counts as never} loading={loading} emptyMessage="No stock-count sessions found" />
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
          {page > 1 && <button type="button" className="btn-secondary" disabled={loading} onClick={() => setPage((current) => current - 1)}>Previous</button>}
          {canGoNext && <button type="button" className="btn-secondary" disabled={loading} onClick={() => setPage((current) => current + 1)}>Next</button>}
        </div>
      </div>

      <Modal
        isOpen={showCreateModal}
        onClose={() => !submitting && setShowCreateModal(false)}
        title="Create Stock-Count Session"
        size="lg"
        footer={
          <>
            <button type="button" className="btn-secondary" disabled={submitting} onClick={() => setShowCreateModal(false)}>Cancel</button>
            <button type="submit" form="stock-count-form" className="btn-primary" disabled={submitting || loadingResources}>
              {submitting ? 'Creating…' : 'Create Draft Count'}
            </button>
          </>
        }
      >
        <form id="stock-count-form" onSubmit={form.handleSubmit(onCreateCount)}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, marginBottom: 16 }}>
            <div>
              <label className="form-label">Warehouse *</label>
              <select
                className="form-input"
                {...form.register('warehouseId', {
                  required: 'Warehouse is required',
                  onChange: () => replace(form.getValues('items').map((item) => ({ ...item, locationId: '' }))),
                })}
              >
                <option value="">Select warehouse</option>
                {warehouses.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name} ({warehouse.code})</option>)}
              </select>
              {form.formState.errors.warehouseId && <p style={{ color: '#ef4444', fontSize: 12 }}>{form.formState.errors.warehouseId.message}</p>}
            </div>
            <div>
              <label className="form-label">Reason *</label>
              <input className="form-input" maxLength={1000} placeholder="e.g. Annual inventory count" {...form.register('reason', { required: 'A reason is required', maxLength: 1000 })} />
              {form.formState.errors.reason && <p style={{ color: '#ef4444', fontSize: 12 }}>{form.formState.errors.reason.message}</p>}
            </div>
          </div>
          <p style={{ color: '#64748b', fontSize: 12, marginBottom: 12 }}>
            System quantities are captured when the session is created. Record physical counts after opening the draft session.
          </p>
          <h3 style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>Products and Locations to Count</h3>
          {fields.map((field, index) => (
            <div key={field.id} style={{ display: 'grid', gridTemplateColumns: '1.4fr 1.2fr 40px', gap: 8, marginBottom: 8 }}>
              <div>
                <select className="form-input" {...form.register(`items.${index}.productId`, { required: 'Select a product' })}>
                  <option value="">Select product</option>
                  {products.map((product) => <option key={product.id} value={product.id}>{product.name} ({product.sku})</option>)}
                </select>
                {form.formState.errors.items?.[index]?.productId && <p style={{ color: '#ef4444', fontSize: 12 }}>{form.formState.errors.items[index]?.productId?.message}</p>}
              </div>
              <div>
                <select className="form-input" {...form.register(`items.${index}.locationId`, { required: 'Select a location' })} disabled={!selectedWarehouseId}>
                  <option value="">Select location</option>
                  {selectedWarehouse?.locations?.map((location) => <option key={location.id} value={location.id}>{location.name}</option>)}
                </select>
                {form.formState.errors.items?.[index]?.locationId && <p style={{ color: '#ef4444', fontSize: 12 }}>{form.formState.errors.items[index]?.locationId?.message}</p>}
              </div>
              <button type="button" className="btn-danger btn-sm" disabled={fields.length === 1} onClick={() => remove(index)} aria-label="Remove item">×</button>
            </div>
          ))}
          <button type="button" className="btn-secondary btn-sm" onClick={() => append({ productId: '', locationId: '' })}>
            <Plus size={13} /> Add Count Line
          </button>
        </form>
      </Modal>

      <Modal isOpen={showDetailModal} onClose={() => setShowDetailModal(false)} title="Stock-Count Details" size="lg">
        {selectedCount && (
          <div>
            {loadingDetails && <p style={{ color: '#64748b', fontSize: 12 }}>Loading stock-count details…</p>}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 16 }}>
              <p><strong>Reference:</strong> {selectedCount.referenceNumber ?? selectedCount.id}</p>
              <p><strong>Status:</strong> {selectedCount.status}</p>
              <p><strong>Warehouse:</strong> {selectedCount.warehouse?.name ?? warehouses.find((warehouse) => warehouse.id === selectedCount.warehouseId)?.name ?? selectedCount.warehouseId}</p>
              <p><strong>Created:</strong> {selectedCount.createdAt ? new Date(selectedCount.createdAt).toLocaleString() : '—'}</p>
              <p style={{ gridColumn: '1/-1' }}><strong>Reason:</strong> {selectedCount.reason}</p>
            </div>
            {selectedCount.status === 'DRAFT' && (
              <p style={{ color: '#64748b', fontSize: 12, marginBottom: 10 }}>
                Save a physical quantity for every line before submitting. Zero is a valid count.
              </p>
            )}
            <DataTable
              columns={[
                { header: 'Product', accessor: (line: StockCountLine) => line.product?.name ?? products.find((product) => product.id === line.productId)?.name ?? line.productId },
                { header: 'Location', accessor: (line: StockCountLine) => line.location?.name ?? warehouses.flatMap((warehouse) => warehouse.locations ?? []).find((location) => location.id === line.locationId)?.name ?? line.locationId },
                { header: 'System Qty', accessor: (line: StockCountLine) => systemQuantity(line) ?? '—' },
                {
                  header: 'Physical Count',
                  accessor: (line: StockCountLine) => selectedCount.status === 'DRAFT' ? (
                    <input
                      inputMode="decimal"
                      className="form-input"
                      style={{ width: 140 }}
                      value={countedValues[line.id] ?? ''}
                      aria-label={`Physical count for ${line.product?.name ?? line.productId}`}
                      onChange={(event) => setCountedValues((current) => ({ ...current, [line.id]: event.target.value }))}
                    />
                  ) : line.countedQuantity ?? '—',
                },
                { header: 'Discrepancy', accessor: (line: StockCountLine) => {
                  const value = discrepancy(line);
                  return <span style={{ color: value.startsWith('-') ? '#dc2626' : value === '—' ? '#64748b' : '#059669', fontWeight: 600 }}>{value}</span>;
                } },
                {
                  header: 'Action',
                  accessor: (line: StockCountLine) => selectedCount.status === 'DRAFT' ? (
                    <button
                      type="button"
                      className="btn-secondary btn-sm"
                      disabled={savingLineId === line.id || (countedValues[line.id] ?? '') === String(line.countedQuantity ?? '')}
                      onClick={() => saveCountedQuantity(line)}
                    >
                      {savingLineId === line.id ? 'Saving…' : 'Save Count'}
                    </button>
                  ) : '—',
                },
              ]}
              data={detailLines as never}
              loading={loadingDetails}
              emptyMessage="No stock-count lines"
            />
            {selectedCount.status === 'DRAFT' && !completeCount && (
              <p style={{ color: '#b45309', fontSize: 12, marginTop: 10 }}>Every item needs a saved physical count before the session can be submitted.</p>
            )}
          </div>
        )}
      </Modal>

      <Modal
        isOpen={showRejectModal}
        onClose={() => !actioningId && setShowRejectModal(false)}
        title={`Reject Stock Count — ${rejectingCount?.referenceNumber ?? ''}`}
        size="md"
        footer={
          <>
            <button type="button" className="btn-secondary" disabled={!!actioningId} onClick={() => setShowRejectModal(false)}>Cancel</button>
            <button
              type="submit"
              form="reject-stock-count-form"
              className="btn-danger"
              disabled={!rejectionReason.trim() || !!actioningId}
            >
              {actioningId ? 'Rejecting…' : 'Reject Count'}
            </button>
          </>
        }
      >
        <form
          id="reject-stock-count-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (rejectingCount && rejectionReason.trim()) void performAction(rejectingCount, 'reject', rejectionReason);
          }}
        >
          <label className="form-label">Rejection Reason *</label>
          <textarea
            className="form-input"
            rows={3}
            maxLength={1000}
            value={rejectionReason}
            onChange={(event) => setRejectionReason(event.target.value)}
            required
          />
        </form>
      </Modal>
    </DashboardLayout>
  );
}
