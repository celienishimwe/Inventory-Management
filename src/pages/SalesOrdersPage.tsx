import React, { useCallback, useEffect, useRef, useState } from 'react';
import DashboardLayout from '../components/DashboardLayout';
import DataTable from '../components/DataTable';
import Modal from '../components/Modal';
import { Ban, CheckCircle, CreditCard, Eye, Plus, Send } from 'lucide-react';
import { useFieldArray, useForm } from 'react-hook-form';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'react-toastify';
import api from '../lib/api';
import { Customer, CustomerPayment, Delivery, DeliveryStatus, Product, SalesOrder, SalesOrderLine, SalesOrderStatus, Warehouse } from '../types';

type SalesView = 'orders' | 'outstanding';
type OrderAction = 'confirm' | 'reserve' | 'cancel';

interface SalesOrderForm {
  customerId: string;
  warehouseId: string;
  deliveryAddress: string;
  estimatedDeliveryAt: string;
  notes: string;
  lines: { productId: string; quantity: string }[];
}

interface DispatchForm {
  items: { productId: string; quantity: string }[];
}

interface PaymentForm {
  amount: string;
  method: string;
  reference: string;
}

interface DeliveryForm {
  status: DeliveryStatus;
  deliveryAddress: string;
  carrier: string;
  driverName: string;
  driverPhone: string;
  trackingReference: string;
  estimatedDeliveryAt: string;
  proofOfDelivery: string;
}

interface OutstandingRow {
  id?: string;
  salesOrderId?: string;
  referenceNumber?: string;
  customer?: Customer;
  customerName?: string;
  status?: SalesOrderStatus;
  totalAmount?: string;
  paidAmount?: string;
  amountPaid?: string;
  outstandingAmount?: string;
  outstanding?: string;
  balance?: string;
  currency?: string;
  createdAt?: string;
}

interface ReportFilters {
  from: string;
  to: string;
}

const PAGE_SIZE = 20;
const quantityPattern = /^\d{1,16}(?:\.\d{1,3})?$/;
const moneyPattern = /^\d{1,16}(?:\.\d{1,4})?$/;
const statuses: SalesOrderStatus[] = [
  'DRAFT',
  'CONFIRMED',
  'RESERVED',
  'PARTIALLY_FULFILLED',
  'FULFILLED',
  'COMPLETED',
  'CANCELLED',
];
const deliveryStatuses: DeliveryStatus[] = ['IN_TRANSIT', 'DELIVERED', 'FAILED'];
const statusBadges: Record<SalesOrderStatus, string> = {
  DRAFT: 'badge-gray',
  CONFIRMED: 'badge-info',
  RESERVED: 'badge-teal',
  PARTIALLY_FULFILLED: 'badge-warning',
  FULFILLED: 'badge-success',
  COMPLETED: 'badge-success',
  CANCELLED: 'badge-danger',
};

function extractRows<T>(body: any): T[] {
  const candidates = [
    body?.data?.data,
    body?.data?.items,
    body?.data?.orders,
    body?.data?.balances,
    body?.items,
    body?.orders,
    body?.balances,
    body?.data,
    body,
  ];
  return candidates.find(Array.isArray) ?? [];
}

function unwrap<T>(body: any): T {
  return (body?.data?.data ?? body?.data ?? body) as T;
}

function getOrderLines(order: SalesOrder): SalesOrderLine[] {
  const value = order as SalesOrder & { items?: SalesOrderLine[] };
  return value.items ?? order.lines ?? [];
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

function dateTimeStart(value: string): string {
  return new Date(`${value}T00:00:00`).toISOString();
}

function dateTimeEnd(value: string): string {
  return new Date(`${value}T23:59:59.999`).toISOString();
}

function dateTimeLocalValue(value?: string): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 16);
}

function dispatchedQuantity(line: SalesOrderLine): number {
  const extended = line as SalesOrderLine & { shippedQuantity?: string };
  return Number(line.dispatchedQuantity ?? line.fulfilledQuantity ?? extended.shippedQuantity ?? 0);
}

function remainingQuantity(line: SalesOrderLine): number {
  const value = Number(line.remainingQuantity);
  return Number.isFinite(value) ? value : Math.max(0, Number(line.quantity) - dispatchedQuantity(line));
}

export default function SalesOrdersPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const view: SalesView = searchParams.get('view') === 'outstanding' ? 'outstanding' : 'orders';
  const [orders, setOrders] = useState<SalesOrder[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(true);
  const [loadingOutstanding, setLoadingOutstanding] = useState(false);
  const [loadingResources, setLoadingResources] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [actioningId, setActioningId] = useState<string | null>(null);
  const [selectedStatus, setSelectedStatus] = useState('');
  const [selectedWarehouse, setSelectedWarehouse] = useState('');
  const [page, setPage] = useState(1);
  const [outstandingPage, setOutstandingPage] = useState(1);
  const [totalPages, setTotalPages] = useState<number | null>(null);
  const [totalItems, setTotalItems] = useState<number | null>(null);
  const [outstandingRows, setOutstandingRows] = useState<OutstandingRow[]>([]);
  const [outstandingTotalPages, setOutstandingTotalPages] = useState<number | null>(null);
  const [outstandingTotalItems, setOutstandingTotalItems] = useState<number | null>(null);
  const [outstandingTotal, setOutstandingTotal] = useState<string | null>(null);
  const [outstandingOrderCount, setOutstandingOrderCount] = useState<number | null>(null);
  const [reportFilters, setReportFilters] = useState<ReportFilters>({ from: '', to: '' });
  const [appliedReportFilters, setAppliedReportFilters] = useState<ReportFilters>({ from: '', to: '' });
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [selectedOrder, setSelectedOrder] = useState<SalesOrder | null>(null);
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [payments, setPayments] = useState<CustomerPayment[]>([]);
  const [loadingPayments, setLoadingPayments] = useState(false);
  const [deliveries, setDeliveries] = useState<Delivery[]>([]);
  const [loadingDeliveries, setLoadingDeliveries] = useState(false);
  const [editingDelivery, setEditingDelivery] = useState<Delivery | null>(null);
  const [updatingDelivery, setUpdatingDelivery] = useState(false);
  const [dispatchOrder, setDispatchOrder] = useState<SalesOrder | null>(null);
  const [dispatching, setDispatching] = useState(false);
  const [paymentOrder, setPaymentOrder] = useState<SalesOrder | null>(null);
  const [recordingPayment, setRecordingPayment] = useState(false);
  const [showDetailModal, setShowDetailModal] = useState(false);
  const [showDispatchModal, setShowDispatchModal] = useState(false);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const idempotencyRequest = useRef<{ fingerprint: string; key: string } | null>(null);

  const orderForm = useForm<SalesOrderForm>({
    defaultValues: {
      customerId: '',
      warehouseId: '',
      deliveryAddress: '',
      estimatedDeliveryAt: '',
      notes: '',
      lines: [{ productId: '', quantity: '' }],
    },
  });
  const orderFields = useFieldArray({ control: orderForm.control, name: 'lines' });
  const dispatchForm = useForm<DispatchForm>({ defaultValues: { items: [] } });
  const dispatchFields = useFieldArray({ control: dispatchForm.control, name: 'items' });
  const paymentForm = useForm<PaymentForm>({
    defaultValues: { amount: '', method: 'CASH', reference: '' },
  });
  const deliveryForm = useForm<DeliveryForm>({
    defaultValues: {
      status: 'IN_TRANSIT',
      deliveryAddress: '',
      carrier: '',
      driverName: '',
      driverPhone: '',
      trackingReference: '',
      estimatedDeliveryAt: '',
      proofOfDelivery: '',
    },
  });

  const fetchOrders = useCallback(async () => {
    setLoadingOrders(true);
    try {
      const params: Record<string, string | number> = { page, pageSize: PAGE_SIZE };
      if (selectedStatus) params.status = selectedStatus;
      if (selectedWarehouse) params.warehouseId = selectedWarehouse;
      const { data: body } = await api.get('/sales-orders', { params });
      const result = body?.data ?? body;
      setOrders(extractRows<SalesOrder>(result));
      const meta = body?.meta ?? result?.meta;
      setTotalPages(Number.isInteger(meta?.totalPages) ? meta.totalPages : null);
      setTotalItems(Number.isInteger(meta?.totalItems) ? meta.totalItems : null);
    } catch (err: any) {
      toast.error(errorMessage(err, 'Failed to load sales orders'));
    } finally {
      setLoadingOrders(false);
    }
  }, [page, selectedStatus, selectedWarehouse]);

  const fetchOutstanding = useCallback(async () => {
    setLoadingOutstanding(true);
    try {
      const params: Record<string, string | number> = { page: outstandingPage, pageSize: PAGE_SIZE };
      if (appliedReportFilters.from) params.from = dateTimeStart(appliedReportFilters.from);
      if (appliedReportFilters.to) params.to = dateTimeEnd(appliedReportFilters.to);
      const { data: body } = await api.get('/reports/customer-outstanding', { params });
      const result = body?.data ?? body;
      setOutstandingRows(extractRows<OutstandingRow>(result));
      const meta = body?.meta ?? result?.meta;
      const summary = result?.summary ?? body?.summary ?? meta;
      setOutstandingTotalPages(Number.isInteger(meta?.totalPages) ? meta.totalPages : null);
      setOutstandingTotalItems(Number.isInteger(meta?.totalItems) ? meta.totalItems : null);
      const total = result?.totalOutstanding ?? summary?.totalOutstanding ?? meta?.totalOutstanding;
      const count = result?.orderCount ?? summary?.orderCount ?? meta?.orderCount;
      setOutstandingTotal(total === undefined || total === null ? null : String(total));
      setOutstandingOrderCount(Number.isFinite(Number(count)) ? Number(count) : null);
    } catch (err: any) {
      toast.error(errorMessage(err, 'Failed to load customer outstanding balances'));
    } finally {
      setLoadingOutstanding(false);
    }
  }, [outstandingPage, appliedReportFilters]);

  useEffect(() => {
    if (view === 'orders') fetchOrders();
  }, [fetchOrders, view]);

  useEffect(() => {
    if (view === 'outstanding') fetchOutstanding();
  }, [fetchOutstanding, view]);

  useEffect(() => {
    const loadResources = async () => {
      const results = await Promise.allSettled([
        api.get('/customers', { params: { page: 1, pageSize: 100 } }),
        api.get('/warehouses'),
        api.get('/products', { params: { page: 1, pageSize: 100, active: true } }),
      ]);
      if (results[0].status === 'fulfilled') setCustomers(extractRows<Customer>(results[0].value.data));
      else toast.error(errorMessage(results[0].reason, 'Failed to load customers'));
      if (results[1].status === 'fulfilled') setWarehouses(extractRows<Warehouse>(results[1].value.data));
      else toast.error(errorMessage(results[1].reason, 'Failed to load warehouses'));
      if (results[2].status === 'fulfilled') setProducts(extractRows<Product>(results[2].value.data));
      else toast.error(errorMessage(results[2].reason, 'Failed to load products'));
      setLoadingResources(false);
    };
    loadResources();
  }, []);

  const getIdempotencyKey = (endpoint: string, payload: unknown) => {
    const fingerprint = `${endpoint}:${JSON.stringify(payload ?? {})}`;
    if (idempotencyRequest.current?.fingerprint !== fingerprint) {
      idempotencyRequest.current = { fingerprint, key: crypto.randomUUID() };
    }
    return idempotencyRequest.current.key;
  };

  const refreshCurrentOrder = async (id: string) => {
    const { data } = await api.get(`/sales-orders/${id}`);
    return unwrap<SalesOrder>(data);
  };

  const refreshPayments = async (id: string) => {
    setLoadingPayments(true);
    try {
      const { data } = await api.get(`/sales-orders/${id}/payments`);
      setPayments(extractRows<CustomerPayment>(data));
    } catch (err: any) {
      toast.error(errorMessage(err, 'Failed to load payment history'));
    } finally {
      setLoadingPayments(false);
    }
  };

  const refreshDeliveries = async (id: string) => {
    setLoadingDeliveries(true);
    try {
      const { data } = await api.get(`/sales-orders/${id}/deliveries`);
      setDeliveries(extractRows<Delivery>(data));
    } catch (err: any) {
      toast.error(errorMessage(err, 'Failed to load delivery history'));
    } finally {
      setLoadingDeliveries(false);
    }
  };

  const openDetails = async (order: SalesOrder) => {
    setSelectedOrder(order);
    setPayments([]);
    setDeliveries([]);
    setEditingDelivery(null);
    setShowDetailModal(true);
    setLoadingDetails(true);
    try {
      const fresh = await refreshCurrentOrder(order.id);
      setSelectedOrder(fresh);
      await Promise.all([refreshPayments(order.id), refreshDeliveries(order.id)]);
    } catch (err: any) {
      toast.error(errorMessage(err, 'Failed to load sales order details'));
    } finally {
      setLoadingDetails(false);
    }
  };

  const openDeliveryEditor = (delivery: Delivery) => {
    setEditingDelivery(delivery);
    deliveryForm.reset({
      status: delivery.status,
      deliveryAddress: delivery.deliveryAddress ?? '',
      carrier: delivery.carrier ?? '',
      driverName: delivery.driverName ?? '',
      driverPhone: delivery.driverPhone ?? '',
      trackingReference: delivery.trackingReference ?? '',
      estimatedDeliveryAt: dateTimeLocalValue(delivery.estimatedDeliveryAt),
      proofOfDelivery: delivery.proofOfDelivery ?? '',
    });
  };

  const onUpdateDelivery = async (form: DeliveryForm) => {
    if (!selectedOrder || !editingDelivery) return;
    const payload: Record<string, string> = {};
    if (form.status !== editingDelivery.status) payload.status = form.status;
    const textFields: Array<keyof Pick<DeliveryForm, 'deliveryAddress' | 'carrier' | 'driverName' | 'driverPhone' | 'trackingReference' | 'proofOfDelivery'>> = [
      'deliveryAddress',
      'carrier',
      'driverName',
      'driverPhone',
      'trackingReference',
      'proofOfDelivery',
    ];
    textFields.forEach((field) => {
      const currentValue = editingDelivery[field] ?? '';
      if (form[field].trim() !== currentValue) payload[field] = form[field].trim();
    });
    const currentEta = dateTimeLocalValue(editingDelivery.estimatedDeliveryAt);
    if (form.estimatedDeliveryAt && form.estimatedDeliveryAt !== currentEta) {
      payload.estimatedDeliveryAt = new Date(form.estimatedDeliveryAt).toISOString();
    }
    if (Object.keys(payload).length === 0) {
      toast.info('No delivery details have changed');
      return;
    }

    setUpdatingDelivery(true);
    try {
      await api.patch(`/sales-orders/${selectedOrder.id}/deliveries/${editingDelivery.id}`, payload);
      toast.success('Delivery details updated');
      setDeliveries((current) => current.map((delivery) => (
        delivery.id === editingDelivery.id ? { ...delivery, ...payload } : delivery
      )));
      setEditingDelivery(null);
      await refreshDeliveries(selectedOrder.id);
    } catch (err: any) {
      toast.error(errorMessage(err, 'Failed to update delivery details'));
    } finally {
      setUpdatingDelivery(false);
    }
  };

  const onCreateOrder = async (form: SalesOrderForm) => {
    const payload: Record<string, unknown> = {
      customerId: form.customerId,
      warehouseId: form.warehouseId,
      items: form.lines.map(({ productId, quantity }) => ({ productId, quantity: quantity.trim() })),
    };
    if (form.deliveryAddress.trim()) payload.deliveryAddress = form.deliveryAddress.trim();
    if (form.notes.trim()) payload.notes = form.notes.trim();
    if (form.estimatedDeliveryAt) payload.estimatedDeliveryAt = new Date(form.estimatedDeliveryAt).toISOString();

    setSubmitting(true);
    try {
      await api.post('/sales-orders', payload);
      toast.success('Draft sales order created');
      setShowCreateModal(false);
      orderForm.reset();
      await fetchOrders();
    } catch (err: any) {
      const fieldErrors = err?.response?.data?.errors;
      if (Array.isArray(fieldErrors)) {
        fieldErrors.forEach((item: any) => {
          if (item.field === 'customerId' || item.field === 'warehouseId' || item.field === 'notes' || item.field === 'deliveryAddress' || item.field === 'estimatedDeliveryAt') {
            orderForm.setError(item.field, { message: item.message });
          }
          const itemField = item.field?.match(/^items\.(\d+)\.(productId|quantity)$/);
          if (itemField) {
            orderForm.setError(`lines.${itemField[1]}.${itemField[2] === 'productId' ? 'productId' : 'quantity'}`, { message: item.message });
          }
        });
      }
      toast.error(errorMessage(err, 'Failed to create sales order'));
    } finally {
      setSubmitting(false);
    }
  };

  const runOrderAction = async (order: SalesOrder, action: OrderAction) => {
    if (action === 'cancel' && !window.confirm(`Cancel sales order ${order.referenceNumber}? Remaining reservations will be released.`)) return;
    const endpoint = `/sales-orders/${order.id}/${action}`;
    const body = undefined;
    setActioningId(order.id);
    try {
      const config = action === 'reserve' || action === 'cancel'
        ? { headers: { 'Idempotency-Key': getIdempotencyKey(endpoint, body) } }
        : undefined;
      await api.post(endpoint, body, config);
      idempotencyRequest.current = null;
      const messages: Record<OrderAction, string> = {
        confirm: 'Sales order confirmed',
        reserve: 'Inventory reserved for sales order',
        cancel: 'Sales order cancelled and remaining reservations released',
      };
      toast.success(messages[action]);
      await fetchOrders();
    } catch (err: any) {
      if (err?.response && err.response.status < 500) idempotencyRequest.current = null;
      toast.error(errorMessage(err, `Failed to ${action} sales order`));
    } finally {
      setActioningId(null);
    }
  };

  const openDispatch = (order: SalesOrder) => {
    setDispatchOrder(order);
    dispatchForm.reset({
      items: getOrderLines(order).map((line) => ({ productId: line.productId, quantity: '' })),
    });
    setShowDispatchModal(true);
  };

  const onDispatch = async (form: DispatchForm) => {
    if (!dispatchOrder) return;
    const items = form.items
      .filter((item) => item.quantity.trim() !== '')
      .map((item) => ({ productId: item.productId, quantity: item.quantity.trim() }));
    if (!items.length) {
      toast.error('Enter a quantity for at least one order item');
      return;
    }
    const endpoint = `/sales-orders/${dispatchOrder.id}/dispatch`;
    const payload = { items };
    setDispatching(true);
    try {
      await api.post(endpoint, payload, {
        headers: { 'Idempotency-Key': getIdempotencyKey(endpoint, payload) },
      });
      idempotencyRequest.current = null;
      toast.success('Dispatch recorded');
      setShowDispatchModal(false);
      await fetchOrders();
      if (selectedOrder?.id === dispatchOrder.id) {
        try {
          setSelectedOrder(await refreshCurrentOrder(dispatchOrder.id));
        } catch (err: any) {
          toast.error(errorMessage(err, 'Dispatch succeeded, but order details could not be refreshed'));
        }
      }
    } catch (err: any) {
      if (err?.response && err.response.status < 500) idempotencyRequest.current = null;
      toast.error(errorMessage(err, 'Failed to dispatch sales order'));
    } finally {
      setDispatching(false);
    }
  };

  const openPayment = (order: SalesOrder) => {
    setPaymentOrder(order);
    paymentForm.reset({ amount: '', method: 'CASH', reference: '' });
    setShowPaymentModal(true);
  };

  const onRecordPayment = async (form: PaymentForm) => {
    if (!paymentOrder) return;
    const endpoint = `/sales-orders/${paymentOrder.id}/payments`;
    const payload = {
      amount: form.amount.trim(),
      method: form.method.trim().toUpperCase(),
      ...(form.reference.trim() ? { reference: form.reference.trim() } : {}),
    };
    setRecordingPayment(true);
    try {
      await api.post(endpoint, payload, {
        headers: { 'Idempotency-Key': getIdempotencyKey(endpoint, payload) },
      });
      idempotencyRequest.current = null;
      toast.success('Customer payment recorded');
      setShowPaymentModal(false);
      await fetchOrders();
      if (view === 'outstanding') await fetchOutstanding();
      if (selectedOrder?.id === paymentOrder.id) await refreshPayments(paymentOrder.id);
    } catch (err: any) {
      if (err?.response && err.response.status < 500) idempotencyRequest.current = null;
      toast.error(errorMessage(err, 'Failed to record payment'));
    } finally {
      setRecordingPayment(false);
    }
  };

  const applyReportFilters = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (reportFilters.from && reportFilters.to && reportFilters.from > reportFilters.to) {
      toast.error('The start date must be on or before the end date');
      return;
    }
    setOutstandingPage(1);
    setAppliedReportFilters({ ...reportFilters });
  };

  const orderColumns = [
    { key: 'referenceNumber', header: 'Reference', render: (order: SalesOrder) => order.referenceNumber ?? order.id.slice(0, 8) },
    { key: 'customer', header: 'Customer', render: (order: SalesOrder) => order.customer?.name ?? customers.find((customer) => customer.id === order.customerId)?.name ?? '—' },
    { key: 'warehouse', header: 'Warehouse', render: (order: SalesOrder) => order.warehouse?.name ?? warehouses.find((warehouse) => warehouse.id === order.warehouseId)?.name ?? '—' },
    { key: 'status', header: 'Status', render: (order: SalesOrder) => <span className={`badge ${statusBadges[order.status]}`}>{order.status.replace(/_/g, ' ')}</span> },
    { key: 'totalAmount', header: 'Total', render: (order: SalesOrder) => `${order.currency ?? ''} ${order.totalAmount ?? '—'}`.trim() },
    { key: 'createdAt', header: 'Created', render: (order: SalesOrder) => order.createdAt ? new Date(order.createdAt).toLocaleDateString() : '—' },
    {
      key: 'actions',
      header: 'Actions',
      render: (order: SalesOrder) => (
        <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
          <button type="button" className="btn-secondary btn-sm" onClick={() => openDetails(order)} title="View order and payment history">
            <Eye size={13} /> Details
          </button>
          {order.status === 'DRAFT' && (
            <button type="button" className="btn-primary btn-sm" disabled={actioningId === order.id} onClick={() => runOrderAction(order, 'confirm')}>
              <CheckCircle size={13} /> Confirm
            </button>
          )}
          {order.status === 'CONFIRMED' && (
            <button type="button" className="btn-primary btn-sm" disabled={actioningId === order.id} onClick={() => runOrderAction(order, 'reserve')}>
              Reserve
            </button>
          )}
          {['RESERVED', 'PARTIALLY_FULFILLED'].includes(order.status) && (
            <button type="button" className="btn-primary btn-sm" onClick={() => openDispatch(order)}>
              <Send size={13} /> Dispatch
            </button>
          )}
          {order.status !== 'CANCELLED' && (
            <button type="button" className="btn-secondary btn-sm" onClick={() => openPayment(order)}>
              <CreditCard size={13} /> Payment
            </button>
          )}
          {['DRAFT', 'CONFIRMED', 'RESERVED', 'PARTIALLY_FULFILLED'].includes(order.status) && (
            <button type="button" className="btn-danger btn-sm" disabled={actioningId === order.id} onClick={() => runOrderAction(order, 'cancel')} title="Cancel order">
              <Ban size={13} />
            </button>
          )}
        </div>
      ),
    },
  ];

  const outstandingColumns = [
    { key: 'referenceNumber', header: 'Order', render: (row: OutstandingRow) => row.referenceNumber ?? row.salesOrderId ?? row.id ?? '—' },
    { key: 'customer', header: 'Customer', render: (row: OutstandingRow) => row.customer?.name ?? row.customerName ?? '—' },
    { key: 'status', header: 'Status', render: (row: OutstandingRow) => row.status ? <span className={`badge ${statusBadges[row.status]}`}>{row.status.replace(/_/g, ' ')}</span> : '—' },
    { key: 'totalAmount', header: 'Order Total', render: (row: OutstandingRow) => `${row.currency ?? ''} ${row.totalAmount ?? '—'}`.trim() },
    { key: 'paidAmount', header: 'Paid', render: (row: OutstandingRow) => row.paidAmount ?? row.amountPaid ?? '—' },
    { key: 'outstanding', header: 'Outstanding', render: (row: OutstandingRow) => row.outstandingAmount ?? row.outstanding ?? row.balance ?? '—' },
    { key: 'createdAt', header: 'Order Date', render: (row: OutstandingRow) => row.createdAt ? new Date(row.createdAt).toLocaleDateString() : '—' },
  ];

  const orderLines = selectedOrder ? getOrderLines(selectedOrder) : [];
  const canGoNext = totalPages !== null ? page < totalPages : orders.length === PAGE_SIZE;
  const canGoNextOutstanding = outstandingTotalPages !== null
    ? outstandingPage < outstandingTotalPages
    : outstandingRows.length === PAGE_SIZE;
  const selectView = (nextView: SalesView) => {
    const nextParams = new URLSearchParams(searchParams);
    if (nextView === 'outstanding') nextParams.set('view', 'outstanding');
    else nextParams.delete('view');
    setSearchParams(nextParams, { replace: true });
  };

  return (
    <DashboardLayout title="Sales">
      <div className="page-header">
        <div>
          <h1 className="page-title">Sales</h1>
          <p className="page-subtitle">Manage customer orders, fulfillment, payments, and outstanding balances</p>
        </div>
        {view === 'orders' && (
          <button
            type="button"
            className="btn-primary"
            onClick={() => {
              orderForm.reset({
                customerId: '',
                warehouseId: '',
                deliveryAddress: '',
                estimatedDeliveryAt: '',
                notes: '',
                lines: [{ productId: '', quantity: '' }],
              });
              setShowCreateModal(true);
            }}
          >
            <Plus size={16} /> New Sales Order
          </button>
        )}
      </div>

      <div style={{ display: 'flex', gap: 8, marginBottom: 16 }} role="tablist" aria-label="Sales views">
        <button type="button" className={view === 'orders' ? 'btn-primary' : 'btn-secondary'} role="tab" aria-selected={view === 'orders'} onClick={() => selectView('orders')}>
          Sales Orders
        </button>
        <button type="button" className={view === 'outstanding' ? 'btn-primary' : 'btn-secondary'} role="tab" aria-selected={view === 'outstanding'} onClick={() => selectView('outstanding')}>
          Customer Outstanding
        </button>
      </div>

      {view === 'orders' ? (
        <div className="card">
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center', marginBottom: 14 }}>
            <select
              className="form-input"
              style={{ width: 220 }}
              value={selectedStatus}
              aria-label="Filter sales orders by status"
              onChange={(event) => { setSelectedStatus(event.target.value); setPage(1); }}
            >
              <option value="">All statuses</option>
              {statuses.map((status) => <option key={status} value={status}>{status.replace(/_/g, ' ')}</option>)}
            </select>
            <select
              className="form-input"
              style={{ width: 240 }}
              value={selectedWarehouse}
              aria-label="Filter sales orders by warehouse"
              onChange={(event) => { setSelectedWarehouse(event.target.value); setPage(1); }}
            >
              <option value="">All warehouses</option>
              {warehouses.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}
            </select>
            <span style={{ color: '#64748b', fontSize: 12.5 }}>
              {totalItems ?? orders.length} orders — Page {page}{totalPages !== null ? ` of ${totalPages}` : ''}
            </span>
          </div>
          <DataTable columns={orderColumns as never} data={orders as never} loading={loadingOrders} emptyMessage="No sales orders found" />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
            {page > 1 && <button type="button" className="btn-secondary" disabled={loadingOrders} onClick={() => setPage((current) => current - 1)}>Previous</button>}
            {canGoNext && <button type="button" className="btn-secondary" disabled={loadingOrders} onClick={() => setPage((current) => current + 1)}>Next</button>}
          </div>
        </div>
      ) : (
        <div className="card">
          <form onSubmit={applyReportFilters} style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'end', marginBottom: 16 }}>
            <div>
              <label className="form-label">From</label>
              <input type="date" className="form-input" value={reportFilters.from} onChange={(event) => setReportFilters((current) => ({ ...current, from: event.target.value }))} />
            </div>
            <div>
              <label className="form-label">To</label>
              <input type="date" className="form-input" value={reportFilters.to} onChange={(event) => setReportFilters((current) => ({ ...current, to: event.target.value }))} />
            </div>
            <button type="submit" className="btn-primary">Apply Filters</button>
          </form>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 14 }}>
            <div style={{ background: '#f8fafc', borderRadius: 8, padding: '10px 14px' }}>
              <div style={{ color: '#64748b', fontSize: 12 }}>Total Outstanding</div>
              <strong>{outstandingTotal ?? '—'}</strong>
            </div>
            <div style={{ background: '#f8fafc', borderRadius: 8, padding: '10px 14px' }}>
              <div style={{ color: '#64748b', fontSize: 12 }}>Open Orders</div>
              <strong>{outstandingOrderCount ?? outstandingTotalItems ?? '—'}</strong>
            </div>
          </div>
          <DataTable columns={outstandingColumns as never} data={outstandingRows as never} loading={loadingOutstanding} emptyMessage="No customer balances are outstanding" />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
            {outstandingPage > 1 && <button type="button" className="btn-secondary" disabled={loadingOutstanding} onClick={() => setOutstandingPage((current) => current - 1)}>Previous</button>}
            {canGoNextOutstanding && <button type="button" className="btn-secondary" disabled={loadingOutstanding} onClick={() => setOutstandingPage((current) => current + 1)}>Next</button>}
          </div>
        </div>
      )}

      <Modal
        isOpen={showCreateModal}
        onClose={() => !submitting && setShowCreateModal(false)}
        title="Create Draft Sales Order"
        size="lg"
        footer={
          <>
            <button type="button" className="btn-secondary" disabled={submitting} onClick={() => setShowCreateModal(false)}>Cancel</button>
            <button type="submit" form="sales-order-form" className="btn-primary" disabled={submitting || loadingResources}>
              {submitting ? 'Creating…' : 'Create Draft Order'}
            </button>
          </>
        }
      >
        <form id="sales-order-form" onSubmit={orderForm.handleSubmit(onCreateOrder)}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, marginBottom: 16 }}>
            <div>
              <label className="form-label">Customer *</label>
              <select className="form-input" {...orderForm.register('customerId', { required: 'Customer is required' })}>
                <option value="">Select customer</option>
                {customers.map((customer) => <option key={customer.id} value={customer.id}>{customer.name}</option>)}
              </select>
              {orderForm.formState.errors.customerId && <p style={{ color: '#ef4444', fontSize: 12 }}>{orderForm.formState.errors.customerId.message}</p>}
            </div>
            <div>
              <label className="form-label">Warehouse *</label>
              <select className="form-input" {...orderForm.register('warehouseId', { required: 'Warehouse is required' })}>
                <option value="">Select warehouse</option>
                {warehouses.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}
              </select>
              {orderForm.formState.errors.warehouseId && <p style={{ color: '#ef4444', fontSize: 12 }}>{orderForm.formState.errors.warehouseId.message}</p>}
            </div>
            <div>
              <label className="form-label">Estimated Delivery</label>
              <input type="datetime-local" className="form-input" {...orderForm.register('estimatedDeliveryAt')} />
            </div>
            <div>
              <label className="form-label">Delivery Address</label>
              <input className="form-input" maxLength={500} {...orderForm.register('deliveryAddress', { maxLength: 500 })} />
            </div>
          </div>
          <p style={{ color: '#64748b', fontSize: 12, marginBottom: 12 }}>
            Prices, tax, and discounts are calculated and snapshotted by the server. This form does not submit price overrides or discounts.
          </p>
          <div style={{ marginBottom: 10, fontWeight: 700, fontSize: 13, color: '#1e293b' }}>Order Items</div>
          {orderFields.fields.map((field, index) => (
            <div key={field.id} style={{ display: 'grid', gridTemplateColumns: '1.6fr 120px 40px', gap: 8, marginBottom: 8 }}>
              <div>
                <select className="form-input" {...orderForm.register(`lines.${index}.productId`, { required: 'Select a product' })}>
                  <option value="">Select product</option>
                  {products.map((product) => <option key={product.id} value={product.id}>{product.name} ({product.sku})</option>)}
                </select>
                {orderForm.formState.errors.lines?.[index]?.productId && <p style={{ color: '#ef4444', fontSize: 12 }}>{orderForm.formState.errors.lines[index]?.productId?.message}</p>}
              </div>
              <div>
                <input
                  inputMode="decimal"
                  className="form-input"
                  placeholder="Quantity"
                  {...orderForm.register(`lines.${index}.quantity`, {
                    required: 'Quantity is required',
                    pattern: { value: quantityPattern, message: 'Enter a quantity with up to 3 decimal places' },
                    validate: (value) => Number(value) > 0 || 'Quantity must be greater than zero',
                  })}
                />
                {orderForm.formState.errors.lines?.[index]?.quantity && <p style={{ color: '#ef4444', fontSize: 12 }}>{orderForm.formState.errors.lines[index]?.quantity?.message}</p>}
              </div>
              <button type="button" className="btn-danger btn-sm" disabled={orderFields.fields.length === 1} onClick={() => orderFields.remove(index)} aria-label="Remove item">×</button>
            </div>
          ))}
          <button type="button" className="btn-secondary btn-sm" onClick={() => orderFields.append({ productId: '', quantity: '' })}>
            <Plus size={13} /> Add Item
          </button>
          <div style={{ marginTop: 14 }}>
            <label className="form-label">Notes</label>
            <textarea className="form-input" rows={2} maxLength={2000} {...orderForm.register('notes', { maxLength: 2000 })} />
          </div>
        </form>
      </Modal>

      <Modal isOpen={showDetailModal} onClose={() => setShowDetailModal(false)} title="Sales Order Details" size="lg">
        {selectedOrder && (
          <div>
            {loadingDetails && <p style={{ color: '#64748b', fontSize: 12 }}>Loading order details…</p>}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 16 }}>
              <p><strong>Reference:</strong> {selectedOrder.referenceNumber}</p>
              <p><strong>Status:</strong> {selectedOrder.status.replace(/_/g, ' ')}</p>
              <p><strong>Customer:</strong> {selectedOrder.customer?.name ?? customers.find((item) => item.id === selectedOrder.customerId)?.name ?? selectedOrder.customerId}</p>
              <p><strong>Warehouse:</strong> {selectedOrder.warehouse?.name ?? warehouses.find((item) => item.id === selectedOrder.warehouseId)?.name ?? selectedOrder.warehouseId}</p>
              <p><strong>Subtotal:</strong> {selectedOrder.subtotal ?? '—'}</p>
              <p><strong>Tax:</strong> {selectedOrder.taxAmount ?? '—'}</p>
              <p><strong>Discount:</strong> {selectedOrder.discountAmount ?? '—'}</p>
              <p><strong>Total:</strong> {selectedOrder.currency ?? ''} {selectedOrder.totalAmount}</p>
              <p><strong>Estimated Delivery:</strong> {selectedOrder.estimatedDeliveryAt ? new Date(selectedOrder.estimatedDeliveryAt).toLocaleString() : '—'}</p>
              <p><strong>Delivery Address:</strong> {selectedOrder.deliveryAddress ?? '—'}</p>
              {selectedOrder.notes && <p style={{ gridColumn: '1/-1' }}><strong>Notes:</strong> {selectedOrder.notes}</p>}
            </div>
            <h3 style={{ fontSize: 14, fontWeight: 700, marginBottom: 8 }}>Items</h3>
            <DataTable
              columns={[
                { header: 'Product', accessor: (line: SalesOrderLine) => line.product?.name ?? line.productId },
                { header: 'Ordered', accessor: 'quantity' },
                { header: 'Dispatched', accessor: (line: SalesOrderLine) => line.dispatchedQuantity ?? line.fulfilledQuantity ?? '0' },
                { header: 'Unit Price', accessor: 'unitPrice' },
                { header: 'Line Total', accessor: 'totalPrice' },
              ]}
              data={orderLines as never}
              loading={loadingDetails}
              emptyMessage="No order items"
            />
            <h3 style={{ fontSize: 14, fontWeight: 700, margin: '18px 0 8px' }}>Payment History</h3>
            <DataTable
              columns={[
                { header: 'Date', accessor: (payment: CustomerPayment) => payment.createdAt ? new Date(payment.createdAt).toLocaleString() : '—' },
                { header: 'Amount', accessor: (payment: CustomerPayment) => `${selectedOrder.currency ?? ''} ${payment.amount}`.trim() },
                { header: 'Method', accessor: (payment: CustomerPayment) => payment.method },
                { header: 'Reference', accessor: (payment: CustomerPayment) => payment.reference ?? '—' },
              ]}
              data={payments as never}
              loading={loadingPayments}
              emptyMessage="No payments recorded"
            />
            <h3 style={{ fontSize: 14, fontWeight: 700, margin: '18px 0 8px' }}>Delivery History</h3>
            <DataTable
              columns={[
                { header: 'Status', accessor: (delivery: Delivery) => (
                  <span className={`badge ${delivery.status === 'DELIVERED' ? 'badge-success' : delivery.status === 'FAILED' ? 'badge-danger' : 'badge-warning'}`}>
                    {delivery.status.replace(/_/g, ' ')}
                  </span>
                ) },
                { header: 'Carrier / Driver', accessor: (delivery: Delivery) => [delivery.carrier, delivery.driverName].filter(Boolean).join(' / ') || '—' },
                { header: 'Tracking', accessor: (delivery: Delivery) => delivery.trackingReference ?? '—' },
                { header: 'ETA', accessor: (delivery: Delivery) => delivery.estimatedDeliveryAt ? new Date(delivery.estimatedDeliveryAt).toLocaleString() : '—' },
                { header: 'Proof', accessor: (delivery: Delivery) => delivery.proofOfDelivery ?? '—' },
                { header: 'Updated', accessor: (delivery: Delivery) => delivery.updatedAt ? new Date(delivery.updatedAt).toLocaleString() : delivery.createdAt ? new Date(delivery.createdAt).toLocaleString() : '—' },
                { header: 'Action', accessor: (delivery: Delivery) => delivery.status === 'DELIVERED'
                  ? <span style={{ color: '#64748b', fontSize: 12 }}>Terminal</span>
                  : <button type="button" className="btn-secondary btn-sm" onClick={() => openDeliveryEditor(delivery)}>Update</button> },
              ]}
              data={deliveries as never}
              loading={loadingDeliveries}
              emptyMessage="No shipments recorded for this order yet"
            />
            {editingDelivery && editingDelivery.status !== 'DELIVERED' && (
              <form
                onSubmit={deliveryForm.handleSubmit(onUpdateDelivery)}
                style={{ marginTop: 16, padding: 14, background: '#f8fafc', borderRadius: 8 }}
              >
                <h4 style={{ fontSize: 13, fontWeight: 700, marginBottom: 12 }}>
                  Update Shipment — {editingDelivery.trackingReference ?? editingDelivery.id}
                </h4>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                  <div>
                    <label className="form-label">Delivery Status</label>
                    <select className="form-input" {...deliveryForm.register('status')}>
                      {deliveryStatuses.map((status) => <option key={status} value={status}>{status.replace(/_/g, ' ')}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="form-label">Carrier</label>
                    <input className="form-input" maxLength={120} {...deliveryForm.register('carrier')} />
                  </div>
                  <div>
                    <label className="form-label">Driver Name</label>
                    <input className="form-input" maxLength={120} {...deliveryForm.register('driverName')} />
                  </div>
                  <div>
                    <label className="form-label">Driver Phone</label>
                    <input className="form-input" type="tel" maxLength={40} {...deliveryForm.register('driverPhone')} />
                  </div>
                  <div>
                    <label className="form-label">Tracking Reference</label>
                    <input className="form-input" maxLength={120} {...deliveryForm.register('trackingReference')} />
                  </div>
                  <div>
                    <label className="form-label">Estimated Delivery</label>
                    <input type="datetime-local" className="form-input" {...deliveryForm.register('estimatedDeliveryAt')} />
                  </div>
                  <div style={{ gridColumn: '1/-1' }}>
                    <label className="form-label">Delivery Address</label>
                    <input className="form-input" maxLength={500} {...deliveryForm.register('deliveryAddress')} />
                  </div>
                  <div style={{ gridColumn: '1/-1' }}>
                    <label className="form-label">Proof of Delivery URL</label>
                    <input type="url" className="form-input" maxLength={2048} {...deliveryForm.register('proofOfDelivery')} />
                  </div>
                </div>
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
                  <button type="button" className="btn-secondary" disabled={updatingDelivery} onClick={() => setEditingDelivery(null)}>Cancel</button>
                  <button type="submit" className="btn-primary" disabled={updatingDelivery}>
                    {updatingDelivery ? 'Saving…' : 'Save Delivery'}
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </Modal>

      <Modal
        isOpen={showDispatchModal}
        onClose={() => !dispatching && setShowDispatchModal(false)}
        title={`Dispatch Order — ${dispatchOrder?.referenceNumber ?? ''}`}
        size="lg"
        footer={
          <>
            <button type="button" className="btn-secondary" disabled={dispatching} onClick={() => setShowDispatchModal(false)}>Cancel</button>
            <button type="submit" form="dispatch-form" className="btn-primary" disabled={dispatching}>
              {dispatching ? 'Dispatching…' : 'Record Dispatch'}
            </button>
          </>
        }
      >
        <form id="dispatch-form" onSubmit={dispatchForm.handleSubmit(onDispatch)}>
          <p style={{ color: '#64748b', fontSize: 12, marginBottom: 12 }}>
            Enter only the quantities being dispatched now. Each submission is idempotent and can record a partial dispatch.
          </p>
          {dispatchFields.fields.map((field, index) => {
            const line = dispatchOrder ? getOrderLines(dispatchOrder).find((item) => item.productId === field.productId) : undefined;
            const remaining = line ? remainingQuantity(line) : 0;
            return (
              <div key={field.id} style={{ display: 'grid', gridTemplateColumns: '1fr 150px', gap: 10, alignItems: 'center', marginBottom: 10 }}>
                <div>
                  <strong>{line?.product?.name ?? line?.productId ?? field.productId}</strong>
                  <div style={{ color: '#64748b', fontSize: 12 }}>
                    Ordered {line?.quantity ?? '—'}{line?.dispatchedQuantity ? ` · Already dispatched ${line.dispatchedQuantity}` : ''}
                  </div>
                </div>
                <div>
                  <input
                    inputMode="decimal"
                    className="form-input"
                    placeholder={`Remaining ${remaining}`}
                    {...dispatchForm.register(`items.${index}.quantity`, {
                      pattern: { value: quantityPattern, message: 'Enter a valid quantity' },
                      validate: (value) => !value || (Number(value) > 0 && Number(value) <= remaining) || `Enter a quantity from 0 to ${remaining}`,
                    })}
                  />
                  {dispatchForm.formState.errors.items?.[index]?.quantity && <p style={{ color: '#ef4444', fontSize: 12 }}>{dispatchForm.formState.errors.items[index]?.quantity?.message}</p>}
                </div>
              </div>
            );
          })}
        </form>
      </Modal>

      <Modal
        isOpen={showPaymentModal}
        onClose={() => !recordingPayment && setShowPaymentModal(false)}
        title={`Record Payment — ${paymentOrder?.referenceNumber ?? ''}`}
        size="md"
        footer={
          <>
            <button type="button" className="btn-secondary" disabled={recordingPayment} onClick={() => setShowPaymentModal(false)}>Cancel</button>
            <button type="submit" form="payment-form" className="btn-primary" disabled={recordingPayment}>
              {recordingPayment ? 'Recording…' : 'Record Payment'}
            </button>
          </>
        }
      >
        <form id="payment-form" onSubmit={paymentForm.handleSubmit(onRecordPayment)}>
          <p style={{ color: '#64748b', fontSize: 12, marginBottom: 12 }}>
            Record a full or partial payment. The API rejects overpayments and protects this request with an idempotency key.
          </p>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div>
              <label className="form-label">Amount *</label>
              <input
                inputMode="decimal"
                className="form-input"
                {...paymentForm.register('amount', {
                  required: 'Amount is required',
                  pattern: { value: moneyPattern, message: 'Enter a valid amount with up to 4 decimal places' },
                  validate: (value) => Number(value) > 0 || 'Amount must be greater than zero',
                })}
              />
              {paymentForm.formState.errors.amount && <p style={{ color: '#ef4444', fontSize: 12 }}>{paymentForm.formState.errors.amount.message}</p>}
            </div>
            <div>
              <label className="form-label">Method *</label>
              <input className="form-input" maxLength={40} {...paymentForm.register('method', { required: 'Payment method is required' })} />
              {paymentForm.formState.errors.method && <p style={{ color: '#ef4444', fontSize: 12 }}>{paymentForm.formState.errors.method.message}</p>}
            </div>
            <div style={{ gridColumn: '1/-1' }}>
              <label className="form-label">Reference</label>
              <input className="form-input" maxLength={120} {...paymentForm.register('reference')} />
            </div>
          </div>
        </form>
      </Modal>
    </DashboardLayout>
  );
}
