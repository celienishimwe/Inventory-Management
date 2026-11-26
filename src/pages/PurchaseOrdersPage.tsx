import React, { useEffect, useState, useCallback } from 'react';
import DashboardLayout from '../components/DashboardLayout';
import DataTable from '../components/DataTable';
import Modal from '../components/Modal';
import { Plus, Eye, CheckCircle, XCircle, Ban, PackageCheck } from 'lucide-react';
import { useForm, useFieldArray } from 'react-hook-form';
import { toast } from 'react-toastify';
import api from '../lib/api';
import { Product, PurchaseOrder, PurchaseOrderLine, PurchaseOrderStatus, Supplier, Warehouse } from '../types';

type PurchaseOrderAction = 'submit' | 'approve' | 'reject' | 'cancel';

interface POForm {
  supplierId: string;
  warehouseId: string;
  procurementType: 'LOCAL' | 'IMPORT';
  expectedAt: string;
  currency: string;
  exchangeRate: string;
  freightCost: string;
  customsCost: string;
  insuranceCost: string;
  otherLandedCost: string;
  originCountry: string;
  shipmentReference: string;
  incoterm: string;
  notes: string;
  items: { productId: string; quantity: string; unitCost: string }[];
}

interface ReceiptForm {
  invoiceNumber: string;
  deliveryNote: string;
  items: {
    purchaseOrderItemId: string;
    quantity: string;
    locationId: string;
    unitCost: string;
    batchNumber: string;
    expiryDate: string;
  }[];
}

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
const statusBadge: Record<PurchaseOrderStatus, string> = {
  DRAFT: 'badge-gray',
  SUBMITTED: 'badge-info',
  APPROVED: 'badge-success',
  PARTIALLY_RECEIVED: 'badge-warning',
  FULLY_RECEIVED: 'badge-teal',
  CANCELLED: 'badge-danger',
  REJECTED: 'badge-danger',
  CLOSED: 'badge-gray',
};
const quantityPattern = /^\d{1,16}(?:\.\d{1,3})?$/;
const moneyPattern = /^\d{1,16}(?:\.\d{1,4})?$/;
const exchangeRatePattern = /^\d{1,12}(?:\.\d{1,8})?$/;
const actionSuccessMessages: Record<PurchaseOrderAction, string> = {
  submit: 'submitted',
  approve: 'approved',
  reject: 'rejected',
  cancel: 'cancelled',
};

function extractList<T>(response: any): T[] {
  if (Array.isArray(response)) return response;
  if (Array.isArray(response?.data)) return response.data;
  if (Array.isArray(response?.data?.data)) return response.data.data;
  if (Array.isArray(response?.data?.items)) return response.data.items;
  return [];
}

function unwrap<T>(response: any): T {
  return (response?.data?.data ?? response?.data ?? response) as T;
}

function getOrderItems(order: PurchaseOrder): PurchaseOrderLine[] {
  return order.items ?? order.lines ?? [];
}

function getErrorMessage(err: any, fallback: string): string {
  const response = err?.response?.data;
  if (Array.isArray(response?.errors) && response.errors.length > 0) {
    return response.errors
      .map((error: any) => error.field ? `${error.field}: ${error.message}` : error.message ?? JSON.stringify(error))
      .join('; ');
  }
  return response?.message ?? err?.message ?? fallback;
}

function toDateTime(value: string): string | undefined {
  return value ? new Date(value).toISOString() : undefined;
}

export default function PurchaseOrdersPage() {
  const [orders, setOrders] = useState<PurchaseOrder[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [baseCurrency, setBaseCurrency] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [actioningId, setActioningId] = useState<string | null>(null);
  const [selectedStatus, setSelectedStatus] = useState('');
  const [selectedSupplier, setSelectedSupplier] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState<number | null>(null);
  const [totalItems, setTotalItems] = useState<number | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [selectedOrder, setSelectedOrder] = useState<PurchaseOrder | null>(null);
  const [loadingOrder, setLoadingOrder] = useState(false);
  const [showOrderModal, setShowOrderModal] = useState(false);
  const [receiptOrder, setReceiptOrder] = useState<PurchaseOrder | null>(null);
  const [creatingReceipt, setCreatingReceipt] = useState(false);
  const [showReceiptModal, setShowReceiptModal] = useState(false);

  const {
    register,
    handleSubmit,
    reset,
    control,
    watch,
    setError,
    formState: { errors },
  } = useForm<POForm>({
    defaultValues: {
      supplierId: '',
      warehouseId: '',
      procurementType: 'LOCAL',
      expectedAt: '',
      currency: '',
      exchangeRate: '',
      freightCost: '',
      customsCost: '',
      insuranceCost: '',
      otherLandedCost: '',
      originCountry: '',
      shipmentReference: '',
      incoterm: '',
      notes: '',
      items: [{ productId: '', quantity: '', unitCost: '' }],
    },
  });
  const { fields, append, remove } = useFieldArray({ control, name: 'items' });
  const procurementType = watch('procurementType');
  const selectedCurrency = watch('currency');

  const receiptForm = useForm<ReceiptForm>({
    defaultValues: {
      invoiceNumber: '',
      deliveryNote: '',
      items: [{ purchaseOrderItemId: '', quantity: '', locationId: '', unitCost: '', batchNumber: '', expiryDate: '' }],
    },
  });
  const receiptFields = useFieldArray({ control: receiptForm.control, name: 'items' });

  const fetchOrders = useCallback(async () => {
    setLoading(true);
    try {
      const params: Record<string, string | number> = { page, pageSize: PAGE_SIZE };
      if (selectedStatus) params.status = selectedStatus;
      if (selectedSupplier) params.supplierId = selectedSupplier;
      const { data: response } = await api.get('/purchase-orders', { params });
      const result = response?.data ?? response;
      const rows = Array.isArray(result) ? result : result?.data ?? [];
      const meta = response?.meta ?? result?.meta;
      setOrders(Array.isArray(rows) ? rows : []);
      setTotalPages(Number.isInteger(meta?.totalPages) ? meta.totalPages : null);
      setTotalItems(Number.isInteger(meta?.totalItems) ? meta.totalItems : null);
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Failed to load purchase orders'));
    } finally {
      setLoading(false);
    }
  }, [page, selectedStatus, selectedSupplier]);

  useEffect(() => {
    fetchOrders();
  }, [fetchOrders]);

  useEffect(() => {
    api.get('/suppliers', { params: { page: 1, pageSize: 100 } })
      .then(({ data }) => setSuppliers(extractList<Supplier>(data)))
      .catch((err) => toast.error(getErrorMessage(err, 'Failed to load suppliers')));
    api.get('/warehouses')
      .then(({ data }) => setWarehouses(extractList<Warehouse>(data)))
      .catch((err) => toast.error(getErrorMessage(err, 'Failed to load warehouses')));
    api.get('/products', { params: { page: 1, pageSize: 100 } })
      .then(({ data }) => setProducts(extractList<Product>(data)))
      .catch((err) => toast.error(getErrorMessage(err, 'Failed to load products')));
    api.get('/organization/settings')
      .then(({ data }) => {
        const settings = unwrap<{ baseCurrency?: string; currency?: string }>(data);
        setBaseCurrency(settings.baseCurrency ?? settings.currency ?? '');
      })
      .catch((err) => toast.error(getErrorMessage(err, 'Failed to load organization currency')));
  }, []);

  const resetPOForm = () => reset({
    supplierId: '',
    warehouseId: '',
    procurementType: 'LOCAL',
    expectedAt: '',
    currency: baseCurrency,
    exchangeRate: '',
    freightCost: '',
    customsCost: '',
    insuranceCost: '',
    otherLandedCost: '',
    originCountry: '',
    shipmentReference: '',
    incoterm: '',
    notes: '',
    items: [{ productId: '', quantity: '', unitCost: '' }],
  });

  const onCreatePO = async (form: POForm) => {
    setSubmitting(true);
    const currency = form.currency.trim().toUpperCase();
    const payload: Record<string, unknown> = {
      supplierId: form.supplierId,
      warehouseId: form.warehouseId,
      procurementType: form.procurementType,
      items: form.items.map((item) => ({
        productId: item.productId,
        quantity: item.quantity.trim(),
        unitCost: item.unitCost.trim(),
      })),
    };
    const expectedAt = toDateTime(form.expectedAt);
    if (expectedAt) payload.expectedAt = expectedAt;
    if (currency) payload.currency = currency;
    if (form.exchangeRate.trim()) payload.exchangeRate = form.exchangeRate.trim();
    if (form.notes.trim()) payload.notes = form.notes.trim();

    if (form.procurementType === 'IMPORT') {
      for (const [field, value] of [
        ['freightCost', form.freightCost],
        ['customsCost', form.customsCost],
        ['insuranceCost', form.insuranceCost],
        ['otherLandedCost', form.otherLandedCost],
        ['originCountry', form.originCountry],
        ['shipmentReference', form.shipmentReference],
        ['incoterm', form.incoterm],
      ]) {
        if (value.trim()) payload[field] = value.trim();
      }
    }

    try {
      await api.post('/purchase-orders', payload);
      toast.success('Draft purchase order created');
      setShowCreateModal(false);
      resetPOForm();
      await fetchOrders();
    } catch (err: any) {
      const fieldErrors = err?.response?.data?.errors;
      if (Array.isArray(fieldErrors)) {
        fieldErrors.forEach((fieldError: any) => {
          if (fieldError.field === 'supplierId' || fieldError.field === 'warehouseId' || fieldError.field === 'currency' || fieldError.field === 'exchangeRate' || fieldError.field === 'notes') {
            setError(fieldError.field, { message: fieldError.message });
          }
          const itemField = fieldError.field?.match(/^items\.(\d+)\.(productId|quantity|unitCost)$/);
          if (itemField) setError(`items.${itemField[1]}.${itemField[2]}` as `items.${number}.${'productId' | 'quantity' | 'unitCost'}`, { message: fieldError.message });
        });
      }
      toast.error(getErrorMessage(err, 'Failed to create purchase order'));
    } finally {
      setSubmitting(false);
    }
  };

  const loadOrder = async (id: string) => {
    const { data } = await api.get(`/purchase-orders/${id}`);
    const order = unwrap<PurchaseOrder>(data);
    if (!order?.id) throw new Error('The server returned an invalid purchase order response.');
    return order;
  };

  const viewOrder = async (order: PurchaseOrder) => {
    setSelectedOrder(order);
    setShowOrderModal(true);
    setLoadingOrder(true);
    try {
      setSelectedOrder(await loadOrder(order.id));
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Failed to load purchase order details'));
    } finally {
      setLoadingOrder(false);
    }
  };

  const doAction = async (id: string, action: PurchaseOrderAction) => {
    setActioningId(id);
    try {
      await api.post(`/purchase-orders/${id}/${action}`);
      toast.success(`Purchase order ${actionSuccessMessages[action]}`);
      await fetchOrders();
    } catch (err: any) {
      toast.error(getErrorMessage(err, `Failed to ${action} purchase order`));
    } finally {
      setActioningId(null);
    }
  };

  const openReceipt = async (order: PurchaseOrder) => {
    setLoadingOrder(true);
    try {
      const detailed = await loadOrder(order.id);
      setReceiptOrder(detailed);
      receiptForm.reset({
        invoiceNumber: '',
        deliveryNote: '',
        items: [{ purchaseOrderItemId: '', quantity: '', locationId: '', unitCost: '', batchNumber: '', expiryDate: '' }],
      });
      setShowReceiptModal(true);
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Failed to load purchase order items'));
    } finally {
      setLoadingOrder(false);
    }
  };

  const onCreateReceipt = async (form: ReceiptForm) => {
    if (!receiptOrder) return;
    setCreatingReceipt(true);
    const payload = {
      ...(form.invoiceNumber.trim() ? { invoiceNumber: form.invoiceNumber.trim() } : {}),
      ...(form.deliveryNote.trim() ? { deliveryNote: form.deliveryNote.trim() } : {}),
      items: form.items.map((item) => ({
        purchaseOrderItemId: item.purchaseOrderItemId,
        quantity: item.quantity.trim(),
        ...(item.locationId ? { locationId: item.locationId } : {}),
        ...(item.unitCost.trim() ? { unitCost: item.unitCost.trim() } : {}),
        ...(item.batchNumber.trim() ? { batchNumber: item.batchNumber.trim() } : {}),
        ...(item.expiryDate ? { expiryDate: toDateTime(item.expiryDate) } : {}),
      })),
    };
    try {
      await api.post(`/purchase-orders/${receiptOrder.id}/receipts`, payload);
      toast.success('Draft goods receipt created');
      setShowReceiptModal(false);
      receiptForm.reset();
      await fetchOrders();
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Failed to create goods receipt'));
    } finally {
      setCreatingReceipt(false);
    }
  };

  const orderColumns = [
    { key: 'referenceNumber', header: 'Reference', render: (order: PurchaseOrder) => order.referenceNumber ?? order.id.slice(0, 8) },
    { key: 'supplier', header: 'Supplier', render: (order: PurchaseOrder) => order.supplier?.name ?? order.supplierId },
    { key: 'warehouse', header: 'Warehouse', render: (order: PurchaseOrder) => order.warehouse?.name ?? order.warehouseId ?? '—' },
    {
      key: 'procurementType',
      header: 'Type',
      render: (order: PurchaseOrder) => <span className="badge badge-info">{order.procurementType ?? order.orderType ?? 'LOCAL'}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      render: (order: PurchaseOrder) => <span className={`badge ${statusBadge[order.status]}`}>{order.status.replace(/_/g, ' ')}</span>,
    },
    { key: 'totalAmount', header: 'Total', render: (order: PurchaseOrder) => `${order.currency ?? baseCurrency} ${order.totalAmount ?? '—'}` },
    { key: 'createdAt', header: 'Created', render: (order: PurchaseOrder) => order.createdAt ? new Date(order.createdAt).toLocaleDateString() : '—' },
    {
      key: 'actions',
      header: 'Actions',
      render: (order: PurchaseOrder) => (
        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
          <button type="button" className="btn-secondary btn-sm" onClick={() => viewOrder(order)} title="View details">
            <Eye size={13} />
          </button>
          {order.status === 'DRAFT' && (
            <button type="button" className="btn-primary btn-sm" disabled={actioningId === order.id} onClick={() => doAction(order.id, 'submit')}>
              <CheckCircle size={13} /> Submit
            </button>
          )}
          {order.status === 'SUBMITTED' && (
            <>
              <button type="button" className="btn-primary btn-sm" disabled={actioningId === order.id} onClick={() => doAction(order.id, 'approve')}>
                <CheckCircle size={13} /> Approve
              </button>
              <button type="button" className="btn-danger btn-sm" disabled={actioningId === order.id} onClick={() => doAction(order.id, 'reject')}>
                <XCircle size={13} /> Reject
              </button>
            </>
          )}
          {['APPROVED', 'PARTIALLY_RECEIVED'].includes(order.status) && (
            <button type="button" className="btn-secondary btn-sm" disabled={loadingOrder} onClick={() => openReceipt(order)}>
              <PackageCheck size={13} /> Receive
            </button>
          )}
          {['DRAFT', 'SUBMITTED', 'APPROVED'].includes(order.status) && (
            <button type="button" className="btn-danger btn-sm" disabled={actioningId === order.id} onClick={() => doAction(order.id, 'cancel')} title="Cancel">
              <Ban size={13} />
            </button>
          )}
        </div>
      ),
    },
  ];

  const orderItems = selectedOrder ? getOrderItems(selectedOrder) : [];
  const receiptItems = receiptOrder ? getOrderItems(receiptOrder) : [];
  const receiptWarehouse = receiptOrder
    ? warehouses.find((warehouse) => warehouse.id === receiptOrder.warehouseId) ?? receiptOrder.warehouse
    : undefined;
  const currencyCode = selectedCurrency.trim().toUpperCase();
  const needsExchangeRate = !!currencyCode && (!baseCurrency || currencyCode !== baseCurrency.toUpperCase());
  const canGoNext = totalPages !== null ? page < totalPages : orders.length === PAGE_SIZE;

  return (
    <DashboardLayout title="Purchase Orders">
      <div className="page-header">
        <div>
          <div className="page-title">Purchase Orders</div>
          <div className="page-subtitle">Create, approve, and receive local or import procurement</div>
        </div>
        <button type="button" className="btn-primary" onClick={() => { resetPOForm(); setShowCreateModal(true); }}>
          <Plus size={16} /> New Purchase Order
        </button>
      </div>

      <div className="card">
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center', marginBottom: 16 }}>
          <select
            className="form-input"
            style={{ width: 220 }}
            value={selectedStatus}
            onChange={(event) => { setSelectedStatus(event.target.value); setPage(1); }}
            aria-label="Filter by status"
          >
            <option value="">All statuses</option>
            {statuses.map((status) => <option key={status} value={status}>{status.replace(/_/g, ' ')}</option>)}
          </select>
          <select
            className="form-input"
            style={{ width: 260 }}
            value={selectedSupplier}
            onChange={(event) => { setSelectedSupplier(event.target.value); setPage(1); }}
            aria-label="Filter by supplier"
          >
            <option value="">All suppliers</option>
            {suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}
          </select>
          <span style={{ color: '#64748b', fontSize: 12.5 }}>
            {totalItems ?? orders.length} orders — Page {page}{totalPages !== null ? ` of ${totalPages}` : ''}
          </span>
        </div>
        <DataTable columns={orderColumns as never} data={orders as never} loading={loading} emptyMessage="No purchase orders found" />
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 12, gap: 8 }}>
          {page > 1 && <button type="button" className="btn-secondary" disabled={loading} onClick={() => setPage((current) => current - 1)}>Previous</button>}
          {canGoNext && <button type="button" className="btn-secondary" disabled={loading} onClick={() => setPage((current) => current + 1)}>Next</button>}
        </div>
      </div>

      <Modal
        isOpen={showCreateModal}
        onClose={() => !submitting && setShowCreateModal(false)}
        title="Create Purchase Order"
        size="lg"
        footer={
          <>
            <button type="button" className="btn-secondary" disabled={submitting} onClick={() => setShowCreateModal(false)}>Cancel</button>
            <button type="submit" form="po-form" className="btn-primary" disabled={submitting}>
              {submitting ? 'Creating…' : 'Create Draft PO'}
            </button>
          </>
        }
      >
        <form id="po-form" onSubmit={handleSubmit(onCreatePO)}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, marginBottom: 16 }}>
            <div>
              <label className="form-label">Supplier *</label>
              <select className="form-input" {...register('supplierId', { required: 'Supplier is required' })}>
                <option value="">Select supplier</option>
                {suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}
              </select>
              {errors.supplierId && <p style={{ color: '#ef4444', fontSize: 12 }}>{errors.supplierId.message}</p>}
            </div>
            <div>
              <label className="form-label">Warehouse *</label>
              <select className="form-input" {...register('warehouseId', { required: 'Warehouse is required' })}>
                <option value="">Select warehouse</option>
                {warehouses.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}
              </select>
              {errors.warehouseId && <p style={{ color: '#ef4444', fontSize: 12 }}>{errors.warehouseId.message}</p>}
            </div>
            <div>
              <label className="form-label">Procurement Type</label>
              <select className="form-input" {...register('procurementType')}>
                <option value="LOCAL">Local</option>
                <option value="IMPORT">Import</option>
              </select>
            </div>
            <div>
              <label className="form-label">Expected At</label>
              <input type="datetime-local" className="form-input" {...register('expectedAt')} />
            </div>
            <div>
              <label className="form-label">Order Currency (3-letter code)</label>
              <input
                className="form-input"
                maxLength={3}
                placeholder={baseCurrency || 'e.g. USD'}
                {...register('currency', {
                  maxLength: { value: 3, message: 'Currency must be exactly 3 letters' },
                  validate: (value) => !value.trim() || /^[A-Za-z]{3}$/.test(value.trim()) || 'Enter a 3-letter currency code',
                })}
              />
              {errors.currency && <p style={{ color: '#ef4444', fontSize: 12 }}>{errors.currency.message}</p>}
            </div>
            {needsExchangeRate && (
              <div>
                <label className="form-label">Exchange Rate *</label>
                <input
                  inputMode="decimal"
                  className="form-input"
                  placeholder="Base currency per order currency"
                  {...register('exchangeRate', {
                    validate: (value) => !needsExchangeRate || (value.trim() !== '' && exchangeRatePattern.test(value.trim())) || 'Enter a valid exchange rate',
                  })}
                />
                {errors.exchangeRate && <p style={{ color: '#ef4444', fontSize: 12 }}>{errors.exchangeRate.message}</p>}
              </div>
            )}
          </div>

          {procurementType === 'IMPORT' && (
            <div style={{ borderTop: '1px solid #e2e8f0', paddingTop: 16, marginBottom: 18 }}>
              <h3 style={{ fontSize: 14, fontWeight: 700, marginBottom: 12 }}>Import & Landed Costs</h3>
              <p style={{ fontSize: 12, color: '#64748b', marginBottom: 12 }}>
                Enter purchase and landed-cost amounts in the order currency. The server calculates totals and allocates landed costs.
              </p>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                {([
                  ['freightCost', 'Freight Cost'],
                  ['customsCost', 'Customs Cost'],
                  ['insuranceCost', 'Insurance Cost'],
                  ['otherLandedCost', 'Other Landed Cost'],
                ] as const).map(([field, label]) => (
                  <div key={field}>
                    <label className="form-label">{label}</label>
                    <input
                      inputMode="decimal"
                      className="form-input"
                      {...register(field, {
                        pattern: { value: moneyPattern, message: 'Enter a non-negative amount with up to 4 decimal places' },
                      })}
                    />
                    {errors[field] && <p style={{ color: '#ef4444', fontSize: 12 }}>{errors[field]?.message}</p>}
                  </div>
                ))}
                <div>
                  <label className="form-label">Origin Country</label>
                  <input className="form-input" maxLength={100} {...register('originCountry', { maxLength: 100 })} />
                </div>
                <div>
                  <label className="form-label">Shipment Reference</label>
                  <input className="form-input" maxLength={100} {...register('shipmentReference', { maxLength: 100 })} />
                </div>
                <div>
                  <label className="form-label">Incoterm</label>
                  <input className="form-input" maxLength={20} placeholder="e.g. FOB" {...register('incoterm', { maxLength: 20 })} />
                </div>
              </div>
            </div>
          )}

          <div style={{ marginBottom: 12, fontWeight: 700, fontSize: 13, color: '#1e293b' }}>Purchase Order Items</div>
          {fields.map((field, index) => (
            <div key={field.id} style={{ display: 'grid', gridTemplateColumns: '1.4fr 110px 130px 40px', gap: 8, marginBottom: 8 }}>
              <select className="form-input" {...register(`items.${index}.productId`, { required: 'Product is required' })}>
                <option value="">Select product</option>
                {products.map((product) => <option key={product.id} value={product.id}>{product.name} ({product.sku})</option>)}
              </select>
              <input
                inputMode="decimal"
                className="form-input"
                placeholder="Quantity"
                {...register(`items.${index}.quantity`, {
                  required: 'Required',
                  pattern: { value: quantityPattern, message: 'Enter a positive quantity with up to 3 decimal places' },
                })}
              />
              <input
                inputMode="decimal"
                className="form-input"
                placeholder="Unit cost"
                {...register(`items.${index}.unitCost`, {
                  required: 'Required',
                  pattern: { value: moneyPattern, message: 'Enter a valid cost with up to 4 decimal places' },
                })}
              />
              <button type="button" className="btn-danger btn-sm" disabled={fields.length === 1} onClick={() => remove(index)}>×</button>
            </div>
          ))}
          <button type="button" className="btn-secondary btn-sm" onClick={() => append({ productId: '', quantity: '', unitCost: '' })}>
            <Plus size={13} /> Add Item
          </button>
          <div style={{ marginTop: 16 }}>
            <label className="form-label">Notes</label>
            <textarea className="form-input" rows={2} maxLength={2000} {...register('notes', { maxLength: 2000 })} />
          </div>
        </form>
      </Modal>

      <Modal
        isOpen={showOrderModal}
        onClose={() => setShowOrderModal(false)}
        title="Purchase Order Details"
        size="lg"
      >
        {selectedOrder && (
          <div>
            {loadingOrder && <p style={{ color: '#64748b', fontSize: 12 }}>Loading purchase order details…</p>}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 16 }}>
              <p><strong>Reference:</strong> {selectedOrder.referenceNumber ?? selectedOrder.id}</p>
              <p><strong>Status:</strong> {selectedOrder.status.replace(/_/g, ' ')}</p>
              <p><strong>Supplier:</strong> {selectedOrder.supplier?.name ?? selectedOrder.supplierId}</p>
              <p><strong>Warehouse:</strong> {selectedOrder.warehouse?.name ?? selectedOrder.warehouseId ?? '—'}</p>
              <p><strong>Type:</strong> {selectedOrder.procurementType ?? selectedOrder.orderType ?? 'LOCAL'}</p>
              <p><strong>Currency:</strong> {selectedOrder.currency ?? baseCurrency ?? '—'}</p>
              <p><strong>Total:</strong> {selectedOrder.totalAmount ?? '—'}</p>
              <p><strong>Expected:</strong> {selectedOrder.expectedAt ? new Date(selectedOrder.expectedAt).toLocaleString() : '—'}</p>
              {selectedOrder.shipmentReference && <p><strong>Shipment:</strong> {selectedOrder.shipmentReference}</p>}
              {selectedOrder.originCountry && <p><strong>Origin:</strong> {selectedOrder.originCountry}</p>}
              {selectedOrder.notes && <p style={{ gridColumn: '1/-1' }}><strong>Notes:</strong> {selectedOrder.notes}</p>}
            </div>
            <h3 style={{ fontSize: 14, fontWeight: 700, marginBottom: 8 }}>Items</h3>
            <DataTable
              columns={[
                { header: 'Product', accessor: (item: PurchaseOrderLine) => item.product?.name ?? item.productId },
                { header: 'Ordered', accessor: 'quantity' },
                { header: 'Received', accessor: (item: PurchaseOrderLine) => item.receivedQuantity ?? '0' },
                { header: 'Unit Cost', accessor: 'unitCost' },
                { header: 'Line Total', accessor: 'totalCost' },
              ]}
              data={orderItems as never}
              loading={loadingOrder}
              emptyMessage="No purchase order items"
            />
          </div>
        )}
      </Modal>

      <Modal
        isOpen={showReceiptModal}
        onClose={() => !creatingReceipt && setShowReceiptModal(false)}
        title={`Create Goods Receipt — ${receiptOrder?.referenceNumber ?? ''}`}
        size="lg"
        footer={
          <>
            <button type="button" className="btn-secondary" disabled={creatingReceipt} onClick={() => setShowReceiptModal(false)}>Cancel</button>
            <button type="submit" form="receipt-form" className="btn-primary" disabled={creatingReceipt}>
              {creatingReceipt ? 'Creating…' : 'Create Draft Receipt'}
            </button>
          </>
        }
      >
        <form id="receipt-form" onSubmit={receiptForm.handleSubmit(onCreateReceipt)}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 16 }}>
            <div>
              <label className="form-label">Invoice Number</label>
              <input className="form-input" maxLength={100} {...receiptForm.register('invoiceNumber', { maxLength: 100 })} />
            </div>
            <div>
              <label className="form-label">Delivery Note</label>
              <input className="form-input" maxLength={100} {...receiptForm.register('deliveryNote', { maxLength: 100 })} />
            </div>
          </div>
          <p style={{ fontSize: 12, color: '#64748b', marginBottom: 10 }}>
            Creating a receipt does not change stock. Post it from Goods Receipts after verification.
          </p>
          {receiptFields.fields.map((field, index) => (
            <div key={field.id} style={{ display: 'grid', gridTemplateColumns: '1.5fr 100px 1.2fr 40px', gap: 8, marginBottom: 10 }}>
              <select
                className="form-input"
                {...receiptForm.register(`items.${index}.purchaseOrderItemId`, { required: 'Purchase order item is required' })}
              >
                <option value="">Select PO item</option>
                {receiptItems.map((item) => (
                  <option key={item.id ?? item.productId} value={item.id ?? ''}>
                    {item.product?.name ?? item.productId} — ordered {item.quantity}
                  </option>
                ))}
              </select>
              <input
                inputMode="decimal"
                className="form-input"
                placeholder="Qty"
                {...receiptForm.register(`items.${index}.quantity`, {
                  required: 'Required',
                  pattern: { value: quantityPattern, message: 'Invalid quantity' },
                })}
              />
              <select className="form-input" {...receiptForm.register(`items.${index}.locationId`)}>
                <option value="">Default location</option>
                {receiptWarehouse?.locations?.map((location) => <option key={location.id} value={location.id}>{location.name}</option>)}
              </select>
              <button type="button" className="btn-danger btn-sm" disabled={receiptFields.fields.length === 1} onClick={() => receiptFields.remove(index)}>×</button>
              <input
                className="form-input"
                placeholder="Unit cost override (optional)"
                {...receiptForm.register(`items.${index}.unitCost`, {
                  pattern: { value: moneyPattern, message: 'Invalid unit cost' },
                })}
              />
              <input className="form-input" maxLength={100} placeholder="Batch number" {...receiptForm.register(`items.${index}.batchNumber`, { maxLength: 100 })} />
              <input type="date" className="form-input" {...receiptForm.register(`items.${index}.expiryDate`)} />
            </div>
          ))}
          <button type="button" className="btn-secondary btn-sm" onClick={() => receiptFields.append({
            purchaseOrderItemId: '',
            quantity: '',
            locationId: '',
            unitCost: '',
            batchNumber: '',
            expiryDate: '',
          })}>
            <Plus size={13} /> Add Receipt Item
          </button>
        </form>
      </Modal>
    </DashboardLayout>
  );
}
