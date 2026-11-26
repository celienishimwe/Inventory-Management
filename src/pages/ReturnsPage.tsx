import React, { useCallback, useEffect, useState } from 'react';
import DashboardLayout from '../components/DashboardLayout';
import DataTable from '../components/DataTable';
import Modal from '../components/Modal';
import { Ban, CheckCircle, Eye, Plus } from 'lucide-react';
import { useFieldArray, useForm } from 'react-hook-form';
import { toast } from 'react-toastify';
import api from '../lib/api';
import {
  Product,
  PurchaseOrder,
  PurchaseOrderLine,
  Return as InventoryReturn,
  ReturnStatus,
  ReturnType,
  ReturnLine,
  SalesOrder,
  SalesOrderLine,
  Warehouse,
} from '../types';

type ReturnAction = 'submit' | 'approve' | 'post' | 'cancel';

interface ReturnForm {
  type: ReturnType;
  referenceId: string;
  warehouseId: string;
  reason: string;
  items: { productId: string; locationId: string; quantity: string }[];
}

const PAGE_SIZE = 20;
const quantityPattern = /^\d{1,16}(?:\.\d{1,3})?$/;
const statuses: ReturnStatus[] = ['DRAFT', 'SUBMITTED', 'APPROVED', 'POSTED', 'CANCELLED', 'REVERSED'];
const statusBadges: Record<ReturnStatus, string> = {
  DRAFT: 'badge-gray',
  SUBMITTED: 'badge-info',
  APPROVED: 'badge-teal',
  POSTED: 'badge-success',
  CANCELLED: 'badge-danger',
  REVERSED: 'badge-danger',
};
const actionMessages: Record<ReturnAction, string> = {
  submit: 'Return submitted for approval',
  approve: 'Return approved',
  post: 'Return posted to the inventory ledger',
  cancel: 'Return cancelled',
};

function extractRows<T>(body: any): T[] {
  const candidates = [
    body?.data?.data,
    body?.data?.items,
    body?.data?.returns,
    body?.items,
    body?.returns,
    body?.data,
    body,
  ];
  return candidates.find(Array.isArray) ?? [];
}

function unwrap<T>(body: any): T {
  return (body?.data?.data ?? body?.data ?? body) as T;
}

function getReturnItems(returnRecord: InventoryReturn): ReturnLine[] {
  return returnRecord.items ?? returnRecord.lines ?? [];
}

function getSourceItems(source: SalesOrder | PurchaseOrder): Array<SalesOrderLine | PurchaseOrderLine> {
  const value = source as SalesOrder & PurchaseOrder & {
    items?: Array<SalesOrderLine | PurchaseOrderLine>;
  };
  return value.items ?? source.lines ?? [];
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

export default function ReturnsPage() {
  const [returns, setReturns] = useState<InventoryReturn[]>([]);
  const [salesOrders, setSalesOrders] = useState<SalesOrder[]>([]);
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [sourceItems, setSourceItems] = useState<Array<SalesOrderLine | PurchaseOrderLine>>([]);
  const [loading, setLoading] = useState(true);
  const [loadingResources, setLoadingResources] = useState(true);
  const [loadingSource, setLoadingSource] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [actioningId, setActioningId] = useState<string | null>(null);
  const [selectedType, setSelectedType] = useState('');
  const [selectedStatus, setSelectedStatus] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState<number | null>(null);
  const [totalItems, setTotalItems] = useState<number | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showDetailModal, setShowDetailModal] = useState(false);
  const [selectedReturn, setSelectedReturn] = useState<InventoryReturn | null>(null);
  const [loadingDetails, setLoadingDetails] = useState(false);

  const returnForm = useForm<ReturnForm>({
    defaultValues: {
      type: 'CUSTOMER',
      referenceId: '',
      warehouseId: '',
      reason: '',
      items: [{ productId: '', locationId: '', quantity: '' }],
    },
  });
  const { setValue } = returnForm;
  const returnFields = useFieldArray({ control: returnForm.control, name: 'items' });
  const { append, fields, remove, replace } = returnFields;
  const returnType = returnForm.watch('type');
  const referenceId = returnForm.watch('referenceId');
  const warehouseId = returnForm.watch('warehouseId');
  const selectedWarehouse = warehouses.find((warehouse) => warehouse.id === warehouseId);
  const linkedOrders = returnType === 'CUSTOMER' ? salesOrders : purchaseOrders;

  const fetchReturns = useCallback(async () => {
    setLoading(true);
    try {
      const params: Record<string, string | number> = { page, pageSize: PAGE_SIZE };
      if (selectedType) params.type = selectedType;
      if (selectedStatus) params.status = selectedStatus;
      const { data: body } = await api.get('/returns', { params });
      const result = body?.data ?? body;
      setReturns(extractRows<InventoryReturn>(result));
      const meta = body?.meta ?? result?.meta;
      setTotalPages(Number.isInteger(meta?.totalPages) ? meta.totalPages : null);
      setTotalItems(Number.isInteger(meta?.totalItems) ? meta.totalItems : null);
    } catch (err: any) {
      toast.error(errorMessage(err, 'Failed to load returns'));
    } finally {
      setLoading(false);
    }
  }, [page, selectedType, selectedStatus]);

  useEffect(() => {
    fetchReturns();
  }, [fetchReturns]);

  useEffect(() => {
    const loadResources = async () => {
      const results = await Promise.allSettled([
        api.get('/sales-orders', { params: { page: 1, pageSize: 100, status: 'FULFILLED' } }),
        api.get('/sales-orders', { params: { page: 1, pageSize: 100, status: 'COMPLETED' } }),
        api.get('/purchase-orders', { params: { page: 1, pageSize: 100, status: 'PARTIALLY_RECEIVED' } }),
        api.get('/purchase-orders', { params: { page: 1, pageSize: 100, status: 'FULLY_RECEIVED' } }),
        api.get('/warehouses'),
        api.get('/products', { params: { page: 1, pageSize: 100, active: true } }),
      ]);
      if (results[0].status === 'fulfilled' && results[1].status === 'fulfilled') {
        const combined = [
          ...extractRows<SalesOrder>(results[0].value.data),
          ...extractRows<SalesOrder>(results[1].value.data),
        ];
        setSalesOrders(Array.from(new Map(combined.map((order) => [order.id, order])).values()));
      } else {
        const failed = results[0].status === 'rejected' ? results[0].reason : (results[1] as PromiseRejectedResult).reason;
        toast.error(errorMessage(failed, 'Failed to load eligible customer sales orders'));
      }
      if (results[2].status === 'fulfilled' && results[3].status === 'fulfilled') {
        const combined = [
          ...extractRows<PurchaseOrder>(results[2].value.data),
          ...extractRows<PurchaseOrder>(results[3].value.data),
        ];
        setPurchaseOrders(Array.from(new Map(combined.map((order) => [order.id, order])).values()));
      } else {
        const failed = results[2].status === 'rejected' ? results[2].reason : (results[3] as PromiseRejectedResult).reason;
        toast.error(errorMessage(failed, 'Failed to load eligible supplier purchase orders'));
      }
      if (results[4].status === 'fulfilled') setWarehouses(extractRows<Warehouse>(results[4].value.data));
      else toast.error(errorMessage(results[4].reason, 'Failed to load warehouses'));
      if (results[5].status === 'fulfilled') setProducts(extractRows<Product>(results[5].value.data));
      else toast.error(errorMessage(results[5].reason, 'Failed to load products'));
      setLoadingResources(false);
    };
    loadResources();
  }, []);

  useEffect(() => {
    if (!referenceId) {
      setSourceItems([]);
      return;
    }
    let active = true;
    const endpoint = returnType === 'CUSTOMER' ? `/sales-orders/${referenceId}` : `/purchase-orders/${referenceId}`;
    setLoadingSource(true);
    api.get(endpoint)
      .then(({ data }) => {
        if (!active) return;
        const source = unwrap<SalesOrder | PurchaseOrder>(data);
        setSourceItems(getSourceItems(source));
        if (source.warehouseId) setValue('warehouseId', source.warehouseId, { shouldValidate: true });
        replace([{ productId: '', locationId: '', quantity: '' }]);
      })
      .catch((err) => {
        if (active) toast.error(errorMessage(err, 'Failed to load source order items'));
      })
      .finally(() => {
        if (active) setLoadingSource(false);
      });
    return () => { active = false; };
  }, [referenceId, returnType, replace, setValue]);

  const loadReturn = async (id: string) => {
    const { data } = await api.get(`/returns/${id}`);
    const record = unwrap<InventoryReturn>(data);
    if (!record?.id) throw new Error('The server returned an invalid return response.');
    return record;
  };

  const viewReturn = async (returnRecord: InventoryReturn) => {
    setSelectedReturn(returnRecord);
    setShowDetailModal(true);
    setLoadingDetails(true);
    try {
      setSelectedReturn(await loadReturn(returnRecord.id));
    } catch (err: any) {
      toast.error(errorMessage(err, 'Failed to load return details'));
    } finally {
      setLoadingDetails(false);
    }
  };

  const onCreateReturn = async (form: ReturnForm) => {
    const payload: Record<string, unknown> = {
      type: form.type,
      warehouseId: form.warehouseId,
      reason: form.reason.trim(),
      items: form.items.map((item) => ({
        productId: item.productId,
        locationId: item.locationId,
        quantity: item.quantity.trim(),
      })),
    };
    if (form.type === 'CUSTOMER') payload.salesOrderId = form.referenceId;
    else payload.purchaseOrderId = form.referenceId;

    setSubmitting(true);
    try {
      await api.post('/returns', payload);
      toast.success('Draft return created');
      setShowCreateModal(false);
      returnForm.reset({
        type: 'CUSTOMER',
        referenceId: '',
        warehouseId: '',
        reason: '',
        items: [{ productId: '', locationId: '', quantity: '' }],
      });
      setSourceItems([]);
      await fetchReturns();
    } catch (err: any) {
      const fieldErrors = err?.response?.data?.errors;
      if (Array.isArray(fieldErrors)) {
        fieldErrors.forEach((item: any) => {
          if (item.field === 'type' || item.field === 'warehouseId' || item.field === 'salesOrderId' || item.field === 'purchaseOrderId' || item.field === 'reason') {
            if (item.field === 'salesOrderId' || item.field === 'purchaseOrderId') {
              returnForm.setError('referenceId', { message: item.message });
            } else {
              returnForm.setError(item.field, { message: item.message });
            }
          }
          const itemField = item.field?.match(/^items\.(\d+)\.(productId|locationId|quantity)$/);
          if (itemField) {
            const fieldPath = `items.${Number(itemField[1])}.${itemField[2]}` as `items.${number}.${'productId' | 'locationId' | 'quantity'}`;
            returnForm.setError(fieldPath, { message: item.message });
          }
        });
      }
      toast.error(errorMessage(err, 'Failed to create return'));
    } finally {
      setSubmitting(false);
    }
  };

  const runAction = async (returnRecord: InventoryReturn, action: ReturnAction) => {
    if (action === 'cancel' && !window.confirm(`Cancel return ${returnRecord.referenceNumber}?`)) return;
    setActioningId(returnRecord.id);
    try {
      await api.post(`/returns/${returnRecord.id}/${action}`);
      toast.success(actionMessages[action]);
      await fetchReturns();
      if (selectedReturn?.id === returnRecord.id) {
        try {
          setSelectedReturn(await loadReturn(returnRecord.id));
        } catch (err: any) {
          toast.error(errorMessage(err, 'Return action succeeded, but details could not be refreshed'));
        }
      }
    } catch (err: any) {
      toast.error(errorMessage(err, `Failed to ${action} return`));
    } finally {
      setActioningId(null);
    }
  };

  const openCreate = () => {
    returnForm.reset({
      type: 'CUSTOMER',
      referenceId: '',
      warehouseId: '',
      reason: '',
      items: [{ productId: '', locationId: '', quantity: '' }],
    });
    setSourceItems([]);
    setShowCreateModal(true);
  };

  const columns = [
    { key: 'referenceNumber', header: 'Reference', render: (returnRecord: InventoryReturn) => returnRecord.referenceNumber ?? returnRecord.id.slice(0, 8) },
    { key: 'type', header: 'Type', render: (returnRecord: InventoryReturn) => <span className={`badge ${returnRecord.type === 'CUSTOMER' ? 'badge-info' : 'badge-teal'}`}>{returnRecord.type}</span> },
    { key: 'source', header: 'Linked Order', render: (returnRecord: InventoryReturn) => returnRecord.type === 'CUSTOMER'
      ? returnRecord.salesOrder?.referenceNumber ?? returnRecord.salesOrderId ?? '—'
      : returnRecord.purchaseOrder?.referenceNumber ?? returnRecord.purchaseOrderId ?? '—' },
    { key: 'status', header: 'Status', render: (returnRecord: InventoryReturn) => <span className={`badge ${statusBadges[returnRecord.status]}`}>{returnRecord.status}</span> },
    { key: 'reason', header: 'Reason', render: (returnRecord: InventoryReturn) => returnRecord.reason ?? '—' },
    { key: 'createdAt', header: 'Created', render: (returnRecord: InventoryReturn) => returnRecord.createdAt ? new Date(returnRecord.createdAt).toLocaleDateString() : '—' },
    {
      key: 'actions',
      header: 'Actions',
      render: (returnRecord: InventoryReturn) => (
        <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
          <button type="button" className="btn-secondary btn-sm" onClick={() => viewReturn(returnRecord)} title="View return"><Eye size={13} /> Details</button>
          {returnRecord.status === 'DRAFT' && (
            <button type="button" className="btn-primary btn-sm" disabled={actioningId === returnRecord.id} onClick={() => runAction(returnRecord, 'submit')}>
              <CheckCircle size={13} /> Submit
            </button>
          )}
          {returnRecord.status === 'SUBMITTED' && (
            <button type="button" className="btn-primary btn-sm" disabled={actioningId === returnRecord.id} onClick={() => runAction(returnRecord, 'approve')}>Approve</button>
          )}
          {returnRecord.status === 'APPROVED' && (
            <button type="button" className="btn-primary btn-sm" disabled={actioningId === returnRecord.id} onClick={() => runAction(returnRecord, 'post')}>Post</button>
          )}
          {['DRAFT', 'SUBMITTED', 'APPROVED'].includes(returnRecord.status) && (
            <button type="button" className="btn-danger btn-sm" disabled={actioningId === returnRecord.id} onClick={() => runAction(returnRecord, 'cancel')} title="Cancel return">
              <Ban size={13} />
            </button>
          )}
        </div>
      ),
    },
  ];

  const detailsItems = selectedReturn ? getReturnItems(selectedReturn) : [];
  const canGoNext = totalPages !== null ? page < totalPages : returns.length === PAGE_SIZE;

  return (
    <DashboardLayout title="Returns">
      <div className="page-header">
        <div>
          <h1 className="page-title">Returns</h1>
          <p className="page-subtitle">Manage customer and supplier returns with review and inventory posting</p>
        </div>
        <button type="button" className="btn-primary" onClick={openCreate}><Plus size={16} /> New Return</button>
      </div>

      <div className="card">
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center', marginBottom: 14 }}>
          <select
            className="form-input"
            style={{ width: 200 }}
            value={selectedType}
            aria-label="Filter returns by type"
            onChange={(event) => { setSelectedType(event.target.value); setPage(1); }}
          >
            <option value="">All return types</option>
            <option value="CUSTOMER">Customer</option>
            <option value="SUPPLIER">Supplier</option>
          </select>
          <select
            className="form-input"
            style={{ width: 220 }}
            value={selectedStatus}
            aria-label="Filter returns by status"
            onChange={(event) => { setSelectedStatus(event.target.value); setPage(1); }}
          >
            <option value="">All statuses</option>
            {statuses.map((status) => <option key={status} value={status}>{status}</option>)}
          </select>
          <span style={{ color: '#64748b', fontSize: 12.5 }}>
            {totalItems ?? returns.length} returns — Page {page}{totalPages !== null ? ` of ${totalPages}` : ''}
          </span>
        </div>
        <DataTable columns={columns as never} data={returns as never} loading={loading} emptyMessage="No returns found" />
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
          {page > 1 && <button type="button" className="btn-secondary" disabled={loading} onClick={() => setPage((current) => current - 1)}>Previous</button>}
          {canGoNext && <button type="button" className="btn-secondary" disabled={loading} onClick={() => setPage((current) => current + 1)}>Next</button>}
        </div>
      </div>

      <Modal
        isOpen={showCreateModal}
        onClose={() => !submitting && setShowCreateModal(false)}
        title="Create Draft Return"
        size="lg"
        footer={
          <>
            <button type="button" className="btn-secondary" disabled={submitting} onClick={() => setShowCreateModal(false)}>Cancel</button>
            <button type="submit" form="return-form" className="btn-primary" disabled={submitting || loadingResources}>
              {submitting ? 'Creating…' : 'Create Draft Return'}
            </button>
          </>
        }
      >
        <form id="return-form" onSubmit={returnForm.handleSubmit(onCreateReturn)}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, marginBottom: 16 }}>
            <div>
              <label className="form-label">Return Type *</label>
              <select
                className="form-input"
                {...returnForm.register('type', {
                  onChange: () => {
                    returnForm.setValue('referenceId', '');
                    returnForm.setValue('warehouseId', '');
                    replace([{ productId: '', locationId: '', quantity: '' }]);
                    setSourceItems([]);
                  },
                })}
              >
                <option value="CUSTOMER">Customer Return</option>
                <option value="SUPPLIER">Supplier Return</option>
              </select>
            </div>
            <div>
              <label className="form-label">{returnType === 'CUSTOMER' ? 'Fulfilled Sales Order *' : 'Received Purchase Order *'}</label>
              <select className="form-input" {...returnForm.register('referenceId', { required: 'A source order is required' })}>
                <option value="">Select source order</option>
                {linkedOrders.map((order) => (
                  <option key={order.id} value={order.id}>
                    {order.referenceNumber ?? order.id} · {order.status.replace(/_/g, ' ')}
                  </option>
                ))}
              </select>
              {returnForm.formState.errors.referenceId && <p style={{ color: '#ef4444', fontSize: 12 }}>{returnForm.formState.errors.referenceId.message}</p>}
            </div>
            <div>
              <label className="form-label">Warehouse *</label>
              <select className="form-input" {...returnForm.register('warehouseId', { required: 'Warehouse is required' })}>
                <option value="">Select warehouse</option>
                {warehouses.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name} ({warehouse.code})</option>)}
              </select>
              {returnForm.formState.errors.warehouseId && <p style={{ color: '#ef4444', fontSize: 12 }}>{returnForm.formState.errors.warehouseId.message}</p>}
            </div>
            <div style={{ gridColumn: '1/-1' }}>
              <label className="form-label">Reason *</label>
              <textarea className="form-input" rows={2} maxLength={1000} {...returnForm.register('reason', { required: 'A return reason is required', maxLength: 1000 })} />
              {returnForm.formState.errors.reason && <p style={{ color: '#ef4444', fontSize: 12 }}>{returnForm.formState.errors.reason.message}</p>}
            </div>
          </div>
          <p style={{ color: '#64748b', fontSize: 12, marginBottom: 12 }}>
            Customer returns must reference a fulfilled sale; supplier returns must reference a received purchase. Only one source order is sent.
          </p>
          <h3 style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>Return Items</h3>
          {loadingSource && <p style={{ color: '#64748b', fontSize: 12 }}>Loading eligible source items…</p>}
          {fields.map((field, index) => (
            <div key={field.id} style={{ display: 'grid', gridTemplateColumns: '1.4fr 1.1fr 110px 40px', gap: 8, marginBottom: 8 }}>
              <div>
                <select
                  className="form-input"
                  {...returnForm.register(`items.${index}.productId`, { required: 'Select a source order product' })}
                  disabled={!referenceId || loadingSource}
                >
                  <option value="">Select source product</option>
                  {sourceItems.map((item, itemIndex) => (
                    <option key={`${item.id}-${itemIndex}`} value={item.productId}>
                      {item.product?.name ?? products.find((product) => product.id === item.productId)?.name ?? item.productId} · source qty {item.quantity}
                    </option>
                  ))}
                </select>
                {returnForm.formState.errors.items?.[index]?.productId && <p style={{ color: '#ef4444', fontSize: 12 }}>{returnForm.formState.errors.items[index]?.productId?.message}</p>}
              </div>
              <div>
                <select
                  className="form-input"
                  {...returnForm.register(`items.${index}.locationId`, { required: 'Select a stock location' })}
                  disabled={!warehouseId}
                >
                  <option value="">Select location</option>
                  {selectedWarehouse?.locations?.map((location) => <option key={location.id} value={location.id}>{location.name}</option>)}
                </select>
                {returnForm.formState.errors.items?.[index]?.locationId && <p style={{ color: '#ef4444', fontSize: 12 }}>{returnForm.formState.errors.items[index]?.locationId?.message}</p>}
              </div>
              <div>
                <input
                  inputMode="decimal"
                  className="form-input"
                  placeholder="Quantity"
                  {...returnForm.register(`items.${index}.quantity`, {
                    required: 'Quantity is required',
                    pattern: { value: quantityPattern, message: 'Enter a quantity with up to 3 decimal places' },
                    validate: (value) => Number(value) > 0 || 'Quantity must be greater than zero',
                  })}
                />
                {returnForm.formState.errors.items?.[index]?.quantity && <p style={{ color: '#ef4444', fontSize: 12 }}>{returnForm.formState.errors.items[index]?.quantity?.message}</p>}
              </div>
              <button type="button" className="btn-danger btn-sm" disabled={fields.length === 1} onClick={() => remove(index)} aria-label="Remove item">×</button>
            </div>
          ))}
          <button type="button" className="btn-secondary btn-sm" onClick={() => append({ productId: '', locationId: '', quantity: '' })}>
            <Plus size={13} /> Add Item
          </button>
        </form>
      </Modal>

      <Modal isOpen={showDetailModal} onClose={() => setShowDetailModal(false)} title="Return Details" size="lg">
        {selectedReturn && (
          <div>
            {loadingDetails && <p style={{ color: '#64748b', fontSize: 12 }}>Loading return details…</p>}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 16 }}>
              <p><strong>Reference:</strong> {selectedReturn.referenceNumber}</p>
              <p><strong>Type:</strong> {selectedReturn.type}</p>
              <p><strong>Status:</strong> {selectedReturn.status}</p>
              <p><strong>Warehouse:</strong> {selectedReturn.warehouse?.name ?? warehouses.find((warehouse) => warehouse.id === selectedReturn.warehouseId)?.name ?? selectedReturn.warehouseId ?? '—'}</p>
              <p><strong>Linked Order:</strong> {selectedReturn.type === 'CUSTOMER'
                ? selectedReturn.salesOrder?.referenceNumber ?? selectedReturn.salesOrderId ?? '—'
                : selectedReturn.purchaseOrder?.referenceNumber ?? selectedReturn.purchaseOrderId ?? '—'}</p>
              <p><strong>Created:</strong> {selectedReturn.createdAt ? new Date(selectedReturn.createdAt).toLocaleString() : '—'}</p>
              <p style={{ gridColumn: '1/-1' }}><strong>Reason:</strong> {selectedReturn.reason ?? '—'}</p>
            </div>
            <DataTable
              columns={[
                { header: 'Product', accessor: (item: ReturnLine) => item.product?.name ?? products.find((product) => product.id === item.productId)?.name ?? item.productId },
                { header: 'Location', accessor: (item: ReturnLine) => item.location?.name ?? item.locationId ?? '—' },
                { header: 'Quantity', accessor: 'quantity' },
              ]}
              data={detailsItems as never}
              loading={loadingDetails}
              emptyMessage="No return items"
            />
          </div>
        )}
      </Modal>
    </DashboardLayout>
  );
}
