import React, { useCallback, useEffect, useState } from 'react';
import DashboardLayout from '../components/DashboardLayout';
import DataTable from '../components/DataTable';
import Modal from '../components/Modal';
import { ArrowUpRight, Ban, CheckCircle, Eye, Plus } from 'lucide-react';
import { useFieldArray, useForm } from 'react-hook-form';
import { toast } from 'react-toastify';
import api from '../lib/api';
import { AdjustmentRequest, AdjustmentStatus, Product, Warehouse } from '../types';

type AdjustmentAction = 'submit' | 'approve' | 'post' | 'cancel';

interface AdjustmentForm {
  warehouseId: string;
  reason: string;
  items: { productId: string; locationId: string; delta: string }[];
}

const PAGE_SIZE = 20;
const deltaPattern = /^-?\d{1,16}(?:\.\d{1,3})?$/;
const statuses: AdjustmentStatus[] = ['DRAFT', 'SUBMITTED', 'APPROVED', 'POSTED', 'CANCELLED', 'REVERSED'];
const statusBadges: Record<AdjustmentStatus, string> = {
  DRAFT: 'badge-gray',
  SUBMITTED: 'badge-info',
  APPROVED: 'badge-teal',
  POSTED: 'badge-success',
  CANCELLED: 'badge-danger',
  REVERSED: 'badge-danger',
};
const actionMessages: Record<AdjustmentAction, string> = {
  submit: 'Adjustment submitted for approval',
  approve: 'Adjustment approved',
  post: 'Adjustment posted to inventory balances and ledger',
  cancel: 'Adjustment cancelled',
};

function extractRows<T>(body: any): T[] {
  const candidates = [
    body?.data?.data,
    body?.data?.items,
    body?.data?.adjustments,
    body?.items,
    body?.adjustments,
    body?.data,
    body,
  ];
  return candidates.find(Array.isArray) ?? [];
}

function unwrap<T>(body: any): T {
  return (body?.data?.data ?? body?.data ?? body) as T;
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

export default function InventoryAdjustmentsPage() {
  const [adjustments, setAdjustments] = useState<AdjustmentRequest[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingResources, setLoadingResources] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [actioningId, setActioningId] = useState<string | null>(null);
  const [selectedStatus, setSelectedStatus] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState<number | null>(null);
  const [totalItems, setTotalItems] = useState<number | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showDetailModal, setShowDetailModal] = useState(false);
  const [selectedAdjustment, setSelectedAdjustment] = useState<AdjustmentRequest | null>(null);
  const [loadingDetails, setLoadingDetails] = useState(false);

  const form = useForm<AdjustmentForm>({
    defaultValues: {
      warehouseId: '',
      reason: '',
      items: [{ productId: '', locationId: '', delta: '' }],
    },
  });
  const { fields, append, remove, replace } = useFieldArray({ control: form.control, name: 'items' });
  const selectedWarehouseId = form.watch('warehouseId');
  const selectedWarehouse = warehouses.find((warehouse) => warehouse.id === selectedWarehouseId);

  const fetchAdjustments = useCallback(async () => {
    setLoading(true);
    try {
      const params: Record<string, string | number> = { page, pageSize: PAGE_SIZE };
      if (selectedStatus) params.status = selectedStatus;
      const { data: body } = await api.get('/inventory/adjustment-requests', { params });
      const result = body?.data ?? body;
      setAdjustments(extractRows<AdjustmentRequest>(result));
      const meta = body?.meta ?? result?.meta;
      setTotalPages(Number.isInteger(meta?.totalPages) ? meta.totalPages : null);
      setTotalItems(Number.isInteger(meta?.totalItems) ? meta.totalItems : null);
    } catch (err: any) {
      toast.error(errorMessage(err, 'Failed to load adjustment requests'));
    } finally {
      setLoading(false);
    }
  }, [page, selectedStatus]);

  useEffect(() => {
    fetchAdjustments();
  }, [fetchAdjustments]);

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

  const loadAdjustment = async (id: string) => {
    const { data } = await api.get(`/inventory/adjustment-requests/${id}`);
    const adjustment = unwrap<AdjustmentRequest>(data);
    if (!adjustment?.id) throw new Error('The server returned an invalid adjustment response.');
    return adjustment;
  };

  const viewAdjustment = async (adjustment: AdjustmentRequest) => {
    setSelectedAdjustment(adjustment);
    setShowDetailModal(true);
    setLoadingDetails(true);
    try {
      setSelectedAdjustment(await loadAdjustment(adjustment.id));
    } catch (err: any) {
      toast.error(errorMessage(err, 'Failed to load adjustment details'));
    } finally {
      setLoadingDetails(false);
    }
  };

  const onCreateAdjustment = async (values: AdjustmentForm) => {
    const payload = {
      warehouseId: values.warehouseId,
      reason: values.reason.trim(),
      items: values.items.map((item) => ({
        productId: item.productId,
        locationId: item.locationId,
        delta: item.delta.trim(),
      })),
    };
    setSubmitting(true);
    try {
      await api.post('/inventory/adjustment-requests', payload);
      toast.success('Draft adjustment request created');
      setShowCreateModal(false);
      form.reset({
        warehouseId: '',
        reason: '',
        items: [{ productId: '', locationId: '', delta: '' }],
      });
      await fetchAdjustments();
    } catch (err: any) {
      const fieldErrors = err?.response?.data?.errors;
      if (Array.isArray(fieldErrors)) {
        fieldErrors.forEach((item: any) => {
          if (item.field === 'warehouseId' || item.field === 'reason') {
            form.setError(item.field, { message: item.message });
          }
          const itemField = item.field?.match(/^items\.(\d+)\.(productId|locationId|delta)$/);
          if (itemField) {
            const fieldPath = `items.${Number(itemField[1])}.${itemField[2]}` as `items.${number}.${'productId' | 'locationId' | 'delta'}`;
            form.setError(fieldPath, { message: item.message });
          }
        });
      }
      toast.error(errorMessage(err, 'Failed to create adjustment request'));
    } finally {
      setSubmitting(false);
    }
  };

  const runAction = async (adjustment: AdjustmentRequest, action: AdjustmentAction) => {
    if (action === 'cancel' && !window.confirm(`Cancel adjustment ${adjustment.referenceNumber}?`)) return;
    setActioningId(adjustment.id);
    try {
      await api.post(`/inventory/adjustment-requests/${adjustment.id}/${action}`);
      toast.success(actionMessages[action]);
      await fetchAdjustments();
      if (selectedAdjustment?.id === adjustment.id) {
        try {
          setSelectedAdjustment(await loadAdjustment(adjustment.id));
        } catch (err: any) {
          toast.error(errorMessage(err, 'Adjustment action succeeded, but details could not be refreshed'));
        }
      }
    } catch (err: any) {
      toast.error(errorMessage(err, `Failed to ${action} adjustment`));
    } finally {
      setActioningId(null);
    }
  };

  const openCreate = () => {
    form.reset({
      warehouseId: '',
      reason: '',
      items: [{ productId: '', locationId: '', delta: '' }],
    });
    setShowCreateModal(true);
  };

  const columns = [
    { key: 'referenceNumber', header: 'Reference', render: (adjustment: AdjustmentRequest) => adjustment.referenceNumber ?? adjustment.id.slice(0, 8) },
    { key: 'warehouse', header: 'Warehouse', render: (adjustment: AdjustmentRequest) => adjustment.warehouse?.name ?? warehouses.find((warehouse) => warehouse.id === adjustment.warehouseId)?.name ?? adjustment.warehouseId ?? '—' },
    { key: 'reason', header: 'Reason', render: (adjustment: AdjustmentRequest) => adjustment.reason ?? '—' },
    { key: 'status', header: 'Status', render: (adjustment: AdjustmentRequest) => <span className={`badge ${statusBadges[adjustment.status]}`}>{adjustment.status}</span> },
    { key: 'createdAt', header: 'Created', render: (adjustment: AdjustmentRequest) => adjustment.createdAt ? new Date(adjustment.createdAt).toLocaleDateString() : '—' },
    {
      key: 'actions',
      header: 'Actions',
      render: (adjustment: AdjustmentRequest) => (
        <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
          <button type="button" className="btn-secondary btn-sm" onClick={() => viewAdjustment(adjustment)} title="View adjustment details"><Eye size={13} /> Details</button>
          {adjustment.status === 'DRAFT' && (
            <button type="button" className="btn-primary btn-sm" disabled={actioningId === adjustment.id} onClick={() => runAction(adjustment, 'submit')}>
              <ArrowUpRight size={13} /> Submit
            </button>
          )}
          {adjustment.status === 'SUBMITTED' && (
            <button type="button" className="btn-primary btn-sm" disabled={actioningId === adjustment.id} onClick={() => runAction(adjustment, 'approve')}>
              <CheckCircle size={13} /> Approve
            </button>
          )}
          {adjustment.status === 'APPROVED' && (
            <button type="button" className="btn-primary btn-sm" disabled={actioningId === adjustment.id} onClick={() => runAction(adjustment, 'post')}>
              <CheckCircle size={13} /> Post
            </button>
          )}
          {['DRAFT', 'SUBMITTED', 'APPROVED'].includes(adjustment.status) && (
            <button type="button" className="btn-danger btn-sm" disabled={actioningId === adjustment.id} onClick={() => runAction(adjustment, 'cancel')} title="Cancel adjustment">
              <Ban size={13} />
            </button>
          )}
        </div>
      ),
    },
  ];

  const detailItems = selectedAdjustment ? selectedAdjustment.items ?? selectedAdjustment.lines ?? [] : [];
  const canGoNext = totalPages !== null ? page < totalPages : adjustments.length === PAGE_SIZE;

  return (
    <DashboardLayout title="Inventory Adjustments">
      <div className="page-header">
        <div>
          <h1 className="page-title">Inventory Adjustment Requests</h1>
          <p className="page-subtitle">Stage signed stock deltas for review, approval, and ledger posting</p>
        </div>
        <button type="button" className="btn-primary" onClick={openCreate}><Plus size={16} /> New Adjustment Request</button>
      </div>

      <div className="card">
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center', marginBottom: 14 }}>
          <select
            className="form-input"
            style={{ width: 220 }}
            value={selectedStatus}
            aria-label="Filter adjustment requests by status"
            onChange={(event) => { setSelectedStatus(event.target.value); setPage(1); }}
          >
            <option value="">All statuses</option>
            {statuses.map((status) => <option key={status} value={status}>{status}</option>)}
          </select>
          <span style={{ color: '#64748b', fontSize: 12.5 }}>
            {totalItems ?? adjustments.length} requests — Page {page}{totalPages !== null ? ` of ${totalPages}` : ''}
          </span>
        </div>
        <DataTable columns={columns as never} data={adjustments as never} loading={loading} emptyMessage="No adjustment requests found" />
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
          {page > 1 && <button type="button" className="btn-secondary" disabled={loading} onClick={() => setPage((current) => current - 1)}>Previous</button>}
          {canGoNext && <button type="button" className="btn-secondary" disabled={loading} onClick={() => setPage((current) => current + 1)}>Next</button>}
        </div>
      </div>

      <Modal
        isOpen={showCreateModal}
        onClose={() => !submitting && setShowCreateModal(false)}
        title="Create Draft Adjustment"
        size="lg"
        footer={
          <>
            <button type="button" className="btn-secondary" disabled={submitting} onClick={() => setShowCreateModal(false)}>Cancel</button>
            <button type="submit" form="adjustment-form" className="btn-primary" disabled={submitting || loadingResources}>
              {submitting ? 'Creating…' : 'Create Draft Request'}
            </button>
          </>
        }
      >
        <form id="adjustment-form" onSubmit={form.handleSubmit(onCreateAdjustment)}>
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
              <input
                className="form-input"
                maxLength={1000}
                placeholder="e.g. Audit variance, damage write-off"
                {...form.register('reason', { required: 'A reason is required', maxLength: 1000 })}
              />
              {form.formState.errors.reason && <p style={{ color: '#ef4444', fontSize: 12 }}>{form.formState.errors.reason.message}</p>}
            </div>
          </div>
          <p style={{ color: '#64748b', fontSize: 12, marginBottom: 12 }}>
            Enter a signed, non-zero delta for each product and location. Positive values add stock; negative values reduce it. Posting updates the inventory ledger.
          </p>
          {fields.map((field, index) => (
            <div key={field.id} style={{ display: 'grid', gridTemplateColumns: '1.4fr 1.1fr 130px 40px', gap: 8, marginBottom: 8 }}>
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
              <div>
                <input
                  inputMode="decimal"
                  className="form-input"
                  placeholder="Delta (+/-)"
                  {...form.register(`items.${index}.delta`, {
                    required: 'Delta is required',
                    pattern: { value: deltaPattern, message: 'Enter a signed number with up to 3 decimal places' },
                    validate: (value) => Number(value) !== 0 || 'Delta cannot be zero',
                  })}
                />
                {form.formState.errors.items?.[index]?.delta && <p style={{ color: '#ef4444', fontSize: 12 }}>{form.formState.errors.items[index]?.delta?.message}</p>}
              </div>
              <button type="button" className="btn-danger btn-sm" disabled={fields.length === 1} onClick={() => remove(index)} aria-label="Remove item">×</button>
            </div>
          ))}
          <button type="button" className="btn-secondary btn-sm" onClick={() => append({ productId: '', locationId: '', delta: '' })}>
            <Plus size={13} /> Add Item
          </button>
        </form>
      </Modal>

      <Modal isOpen={showDetailModal} onClose={() => setShowDetailModal(false)} title="Adjustment Details" size="lg">
        {selectedAdjustment && (
          <div>
            {loadingDetails && <p style={{ color: '#64748b', fontSize: 12 }}>Loading adjustment details…</p>}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 16 }}>
              <p><strong>Reference:</strong> {selectedAdjustment.referenceNumber ?? selectedAdjustment.id}</p>
              <p><strong>Status:</strong> {selectedAdjustment.status}</p>
              <p><strong>Warehouse:</strong> {selectedAdjustment.warehouse?.name ?? warehouses.find((warehouse) => warehouse.id === selectedAdjustment.warehouseId)?.name ?? selectedAdjustment.warehouseId ?? '—'}</p>
              <p><strong>Created:</strong> {selectedAdjustment.createdAt ? new Date(selectedAdjustment.createdAt).toLocaleString() : '—'}</p>
              <p style={{ gridColumn: '1/-1' }}><strong>Reason:</strong> {selectedAdjustment.reason}</p>
            </div>
            <DataTable
              columns={[
                { header: 'Product', accessor: (item: AdjustmentRequest['lines'][number]) => item.product?.name ?? products.find((product) => product.id === item.productId)?.name ?? item.productId },
                { header: 'Location', accessor: (item: AdjustmentRequest['lines'][number]) => item.location?.name ?? item.locationId ?? '—' },
                { header: 'Delta', accessor: (item: AdjustmentRequest['lines'][number]) => (
                  <span style={{ color: item.delta.startsWith('-') ? '#dc2626' : '#059669', fontWeight: 600 }}>{item.delta}</span>
                ) },
              ]}
              data={detailItems as never}
              loading={loadingDetails}
              emptyMessage="No adjustment items"
            />
          </div>
        )}
      </Modal>
    </DashboardLayout>
  );
}
