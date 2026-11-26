import React, { useCallback, useEffect, useRef, useState } from 'react';
import DashboardLayout from '../components/DashboardLayout';
import DataTable from '../components/DataTable';
import Modal from '../components/Modal';
import { Ban, CheckCircle, Eye, PackageCheck, Plus, Send } from 'lucide-react';
import { useFieldArray, useForm } from 'react-hook-form';
import { toast } from 'react-toastify';
import api from '../lib/api';
import { Product, Transfer, TransferLine, TransferStatus, Warehouse } from '../types';

type TransferAction = 'submit' | 'approve' | 'dispatch' | 'cancel';

interface TransferForm {
  sourceWarehouseId: string;
  destinationWarehouseId: string;
  items: { productId: string; quantity: string }[];
}

interface ReceiveForm {
  items: { transferItemId: string; quantity: string }[];
}

const PAGE_SIZE = 20;
const quantityPattern = /^\d{1,16}(?:\.\d{1,3})?$/;
const statuses: TransferStatus[] = [
  'DRAFT',
  'SUBMITTED',
  'APPROVED',
  'IN_TRANSIT',
  'PARTIALLY_RECEIVED',
  'RECEIVED',
  'CANCELLED',
];
const statusBadges: Record<TransferStatus, string> = {
  DRAFT: 'badge-gray',
  SUBMITTED: 'badge-info',
  APPROVED: 'badge-teal',
  IN_TRANSIT: 'badge-warning',
  PARTIALLY_RECEIVED: 'badge-warning',
  RECEIVED: 'badge-success',
  CANCELLED: 'badge-danger',
};
const actionMessages: Record<TransferAction, string> = {
  submit: 'Transfer submitted for approval',
  approve: 'Transfer approved',
  dispatch: 'Transfer dispatched; source stock was deducted',
  cancel: 'Transfer cancelled',
};

function extractRows<T>(body: any): T[] {
  const candidates = [
    body?.data?.data,
    body?.data?.items,
    body?.data?.transfers,
    body?.items,
    body?.transfers,
    body?.data,
    body,
  ];
  return candidates.find(Array.isArray) ?? [];
}

function unwrap<T>(body: any): T {
  return (body?.data?.data ?? body?.data ?? body) as T;
}

function getTransferItems(transfer: Transfer): TransferLine[] {
  return transfer.items ?? transfer.lines ?? [];
}

function receivedQuantity(line: TransferLine): number {
  const extended = line as TransferLine & { receivedQty?: string };
  return Number(line.receivedQuantity ?? extended.receivedQty ?? 0);
}

function remainingQuantity(line: TransferLine): number {
  const explicitRemaining = Number(line.remainingQuantity);
  if (Number.isFinite(explicitRemaining)) return explicitRemaining;
  return Math.max(0, Number(line.quantity) - receivedQuantity(line));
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

export default function TransfersPage() {
  const [transfers, setTransfers] = useState<Transfer[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingResources, setLoadingResources] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [actioningId, setActioningId] = useState<string | null>(null);
  const [receiving, setReceiving] = useState(false);
  const [selectedStatus, setSelectedStatus] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState<number | null>(null);
  const [totalItems, setTotalItems] = useState<number | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showDetailModal, setShowDetailModal] = useState(false);
  const [showReceiveModal, setShowReceiveModal] = useState(false);
  const [selectedTransfer, setSelectedTransfer] = useState<Transfer | null>(null);
  const [receiveTransfer, setReceiveTransfer] = useState<Transfer | null>(null);
  const [loadingDetails, setLoadingDetails] = useState(false);
  const idempotencyRequest = useRef<{ fingerprint: string; key: string } | null>(null);

  const transferForm = useForm<TransferForm>({
    defaultValues: {
      sourceWarehouseId: '',
      destinationWarehouseId: '',
      items: [{ productId: '', quantity: '' }],
    },
  });
  const transferFields = useFieldArray({ control: transferForm.control, name: 'items' });
  const receiveForm = useForm<ReceiveForm>({ defaultValues: { items: [] } });
  const receiveFields = useFieldArray({ control: receiveForm.control, name: 'items' });

  const fetchTransfers = useCallback(async () => {
    setLoading(true);
    try {
      const params: Record<string, string | number> = { page, pageSize: PAGE_SIZE };
      if (selectedStatus) params.status = selectedStatus;
      const { data: body } = await api.get('/inventory/transfers', { params });
      const result = body?.data ?? body;
      setTransfers(extractRows<Transfer>(result));
      const meta = body?.meta ?? result?.meta;
      setTotalPages(Number.isInteger(meta?.totalPages) ? meta.totalPages : null);
      setTotalItems(Number.isInteger(meta?.totalItems) ? meta.totalItems : null);
    } catch (err: any) {
      toast.error(errorMessage(err, 'Failed to load transfers'));
    } finally {
      setLoading(false);
    }
  }, [page, selectedStatus]);

  useEffect(() => {
    fetchTransfers();
  }, [fetchTransfers]);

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

  const getIdempotencyKey = (endpoint: string, payload: unknown) => {
    const fingerprint = `${endpoint}:${JSON.stringify(payload ?? {})}`;
    if (idempotencyRequest.current?.fingerprint !== fingerprint) {
      idempotencyRequest.current = { fingerprint, key: crypto.randomUUID() };
    }
    return idempotencyRequest.current.key;
  };

  const loadTransfer = async (id: string) => {
    const { data } = await api.get(`/inventory/transfers/${id}`);
    const transfer = unwrap<Transfer>(data);
    if (!transfer?.id) throw new Error('The server returned an invalid transfer response.');
    return transfer;
  };

  const viewTransfer = async (transfer: Transfer) => {
    setSelectedTransfer(transfer);
    setShowDetailModal(true);
    setLoadingDetails(true);
    try {
      setSelectedTransfer(await loadTransfer(transfer.id));
    } catch (err: any) {
      toast.error(errorMessage(err, 'Failed to load transfer details'));
    } finally {
      setLoadingDetails(false);
    }
  };

  const onCreateTransfer = async (form: TransferForm) => {
    if (form.sourceWarehouseId === form.destinationWarehouseId) {
      transferForm.setError('destinationWarehouseId', { message: 'Choose a different destination warehouse' });
      return;
    }
    const payload = {
      sourceWarehouseId: form.sourceWarehouseId,
      destinationWarehouseId: form.destinationWarehouseId,
      items: form.items.map((item) => ({ productId: item.productId, quantity: item.quantity.trim() })),
    };
    setSubmitting(true);
    try {
      await api.post('/inventory/transfers', payload);
      toast.success('Draft transfer created');
      setShowCreateModal(false);
      transferForm.reset({
        sourceWarehouseId: '',
        destinationWarehouseId: '',
        items: [{ productId: '', quantity: '' }],
      });
      await fetchTransfers();
    } catch (err: any) {
      const fieldErrors = err?.response?.data?.errors;
      if (Array.isArray(fieldErrors)) {
        fieldErrors.forEach((item: any) => {
          if (item.field === 'sourceWarehouseId' || item.field === 'destinationWarehouseId') {
            transferForm.setError(item.field, { message: item.message });
          }
          const itemField = item.field?.match(/^items\.(\d+)\.(productId|quantity)$/);
          if (itemField) {
            const fieldPath = `items.${Number(itemField[1])}.${itemField[2]}` as `items.${number}.${'productId' | 'quantity'}`;
            transferForm.setError(fieldPath, { message: item.message });
          }
        });
      }
      toast.error(errorMessage(err, 'Failed to create transfer'));
    } finally {
      setSubmitting(false);
    }
  };

  const runAction = async (transfer: Transfer, action: TransferAction) => {
    if (action === 'cancel' && !window.confirm(`Cancel transfer ${transfer.referenceNumber}?`)) return;
    const endpoint = `/inventory/transfers/${transfer.id}/${action}`;
    setActioningId(transfer.id);
    try {
      const config = action === 'dispatch'
        ? { headers: { 'Idempotency-Key': getIdempotencyKey(endpoint, {}) } }
        : undefined;
      await api.post(endpoint, undefined, config);
      idempotencyRequest.current = null;
      toast.success(actionMessages[action]);
      await fetchTransfers();
      if (selectedTransfer?.id === transfer.id) {
        try {
          setSelectedTransfer(await loadTransfer(transfer.id));
        } catch (err: any) {
          toast.error(errorMessage(err, 'Transfer action succeeded, but details could not be refreshed'));
        }
      }
    } catch (err: any) {
      if (err?.response && err.response.status < 500) idempotencyRequest.current = null;
      toast.error(errorMessage(err, `Failed to ${action} transfer`));
    } finally {
      setActioningId(null);
    }
  };

  const openReceive = async (transfer: Transfer) => {
    setLoadingDetails(true);
    try {
      const fresh = await loadTransfer(transfer.id);
      setReceiveTransfer(fresh);
      receiveForm.reset({
        items: getTransferItems(fresh).map((item) => ({ transferItemId: item.id, quantity: '' })),
      });
      setShowReceiveModal(true);
    } catch (err: any) {
      toast.error(errorMessage(err, 'Failed to load transfer items'));
    } finally {
      setLoadingDetails(false);
    }
  };

  const onReceive = async (form: ReceiveForm) => {
    if (!receiveTransfer) return;
    const items = form.items
      .filter((item) => item.quantity.trim() !== '')
      .map((item) => ({ transferItemId: item.transferItemId, quantity: item.quantity.trim() }));
    if (!items.length) {
      toast.error('Enter a received quantity for at least one item');
      return;
    }
    const endpoint = `/inventory/transfers/${receiveTransfer.id}/receive`;
    const payload = { items };
    setReceiving(true);
    try {
      await api.post(endpoint, payload, {
        headers: { 'Idempotency-Key': getIdempotencyKey(endpoint, payload) },
      });
      idempotencyRequest.current = null;
      toast.success('Transfer quantities received into the destination warehouse');
      setShowReceiveModal(false);
      await fetchTransfers();
      try {
        const fresh = await loadTransfer(receiveTransfer.id);
        setSelectedTransfer((current) => current?.id === fresh.id ? fresh : current);
      } catch (err: any) {
        toast.error(errorMessage(err, 'Receipt succeeded, but transfer details could not be refreshed'));
      }
    } catch (err: any) {
      if (err?.response && err.response.status < 500) idempotencyRequest.current = null;
      toast.error(errorMessage(err, 'Failed to receive transfer quantities'));
    } finally {
      setReceiving(false);
    }
  };

  const columns = [
    { key: 'referenceNumber', header: 'Reference', render: (transfer: Transfer) => transfer.referenceNumber ?? transfer.id.slice(0, 8) },
    { key: 'source', header: 'From', render: (transfer: Transfer) => transfer.sourceWarehouse?.name ?? warehouses.find((warehouse) => warehouse.id === transfer.sourceWarehouseId)?.name ?? transfer.sourceWarehouseId },
    { key: 'destination', header: 'To', render: (transfer: Transfer) => transfer.destinationWarehouse?.name ?? warehouses.find((warehouse) => warehouse.id === transfer.destinationWarehouseId)?.name ?? transfer.destinationWarehouseId },
    { key: 'status', header: 'Status', render: (transfer: Transfer) => <span className={`badge ${statusBadges[transfer.status]}`}>{transfer.status.replace(/_/g, ' ')}</span> },
    { key: 'createdAt', header: 'Created', render: (transfer: Transfer) => transfer.createdAt ? new Date(transfer.createdAt).toLocaleDateString() : '—' },
    {
      key: 'actions',
      header: 'Actions',
      render: (transfer: Transfer) => (
        <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
          <button type="button" className="btn-secondary btn-sm" onClick={() => viewTransfer(transfer)} title="View transfer details"><Eye size={13} /> Details</button>
          {transfer.status === 'DRAFT' && (
            <button type="button" className="btn-primary btn-sm" disabled={actioningId === transfer.id} onClick={() => runAction(transfer, 'submit')}>
              <CheckCircle size={13} /> Submit
            </button>
          )}
          {transfer.status === 'SUBMITTED' && (
            <button type="button" className="btn-primary btn-sm" disabled={actioningId === transfer.id} onClick={() => runAction(transfer, 'approve')}>Approve</button>
          )}
          {transfer.status === 'APPROVED' && (
            <button type="button" className="btn-primary btn-sm" disabled={actioningId === transfer.id} onClick={() => runAction(transfer, 'dispatch')}>
              <Send size={13} /> Dispatch
            </button>
          )}
          {['IN_TRANSIT', 'PARTIALLY_RECEIVED'].includes(transfer.status) && (
            <button type="button" className="btn-primary btn-sm" disabled={loadingDetails} onClick={() => openReceive(transfer)}>
              <PackageCheck size={13} /> Receive
            </button>
          )}
          {['DRAFT', 'SUBMITTED', 'APPROVED'].includes(transfer.status) && (
            <button type="button" className="btn-danger btn-sm" disabled={actioningId === transfer.id} onClick={() => runAction(transfer, 'cancel')} title="Cancel transfer">
              <Ban size={13} />
            </button>
          )}
        </div>
      ),
    },
  ];

  const transferItems = selectedTransfer ? getTransferItems(selectedTransfer) : [];
  const canGoNext = totalPages !== null ? page < totalPages : transfers.length === PAGE_SIZE;

  return (
    <DashboardLayout title="Transfers">
      <div className="page-header">
        <div>
          <h1 className="page-title">Inventory Transfers</h1>
          <p className="page-subtitle">Move stock between warehouses with approval, dispatch, and partial receipt tracking</p>
        </div>
        <button
          type="button"
          className="btn-primary"
          onClick={() => {
            transferForm.reset({
              sourceWarehouseId: '',
              destinationWarehouseId: '',
              items: [{ productId: '', quantity: '' }],
            });
            setShowCreateModal(true);
          }}
        >
          <Plus size={16} /> New Transfer
        </button>
      </div>

      <div className="card">
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center', marginBottom: 14 }}>
          <select
            className="form-input"
            style={{ width: 240 }}
            value={selectedStatus}
            aria-label="Filter transfers by status"
            onChange={(event) => { setSelectedStatus(event.target.value); setPage(1); }}
          >
            <option value="">All statuses</option>
            {statuses.map((status) => <option key={status} value={status}>{status.replace(/_/g, ' ')}</option>)}
          </select>
          <span style={{ color: '#64748b', fontSize: 12.5 }}>
            {totalItems ?? transfers.length} transfers — Page {page}{totalPages !== null ? ` of ${totalPages}` : ''}
          </span>
        </div>
        <DataTable columns={columns as never} data={transfers as never} loading={loading} emptyMessage="No transfers found" />
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
          {page > 1 && <button type="button" className="btn-secondary" disabled={loading} onClick={() => setPage((current) => current - 1)}>Previous</button>}
          {canGoNext && <button type="button" className="btn-secondary" disabled={loading} onClick={() => setPage((current) => current + 1)}>Next</button>}
        </div>
      </div>

      <Modal
        isOpen={showCreateModal}
        onClose={() => !submitting && setShowCreateModal(false)}
        title="Create Draft Transfer"
        size="lg"
        footer={
          <>
            <button type="button" className="btn-secondary" disabled={submitting} onClick={() => setShowCreateModal(false)}>Cancel</button>
            <button type="submit" form="transfer-form" className="btn-primary" disabled={submitting || loadingResources}>
              {submitting ? 'Creating…' : 'Create Draft Transfer'}
            </button>
          </>
        }
      >
        <form id="transfer-form" onSubmit={transferForm.handleSubmit(onCreateTransfer)}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, marginBottom: 16 }}>
            <div>
              <label className="form-label">Source Warehouse *</label>
              <select className="form-input" {...transferForm.register('sourceWarehouseId', { required: 'Source warehouse is required' })}>
                <option value="">Select source</option>
                {warehouses.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name} ({warehouse.code})</option>)}
              </select>
              {transferForm.formState.errors.sourceWarehouseId && <p style={{ color: '#ef4444', fontSize: 12 }}>{transferForm.formState.errors.sourceWarehouseId.message}</p>}
            </div>
            <div>
              <label className="form-label">Destination Warehouse *</label>
              <select className="form-input" {...transferForm.register('destinationWarehouseId', { required: 'Destination warehouse is required' })}>
                <option value="">Select destination</option>
                {warehouses.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name} ({warehouse.code})</option>)}
              </select>
              {transferForm.formState.errors.destinationWarehouseId && <p style={{ color: '#ef4444', fontSize: 12 }}>{transferForm.formState.errors.destinationWarehouseId.message}</p>}
            </div>
          </div>
          <p style={{ color: '#64748b', fontSize: 12, marginBottom: 12 }}>Transfers are created as drafts. Stock moves only after approval and dispatch.</p>
          <h3 style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>Transfer Items</h3>
          {transferFields.fields.map((field, index) => (
            <div key={field.id} style={{ display: 'grid', gridTemplateColumns: '1.6fr 130px 40px', gap: 8, marginBottom: 8 }}>
              <div>
                <select className="form-input" {...transferForm.register(`items.${index}.productId`, { required: 'Select a product' })}>
                  <option value="">Select product</option>
                  {products.map((product) => <option key={product.id} value={product.id}>{product.name} ({product.sku})</option>)}
                </select>
                {transferForm.formState.errors.items?.[index]?.productId && <p style={{ color: '#ef4444', fontSize: 12 }}>{transferForm.formState.errors.items[index]?.productId?.message}</p>}
              </div>
              <div>
                <input
                  inputMode="decimal"
                  className="form-input"
                  placeholder="Quantity"
                  {...transferForm.register(`items.${index}.quantity`, {
                    required: 'Quantity is required',
                    pattern: { value: quantityPattern, message: 'Enter a quantity with up to 3 decimal places' },
                    validate: (value) => Number(value) > 0 || 'Quantity must be greater than zero',
                  })}
                />
                {transferForm.formState.errors.items?.[index]?.quantity && <p style={{ color: '#ef4444', fontSize: 12 }}>{transferForm.formState.errors.items[index]?.quantity?.message}</p>}
              </div>
              <button type="button" className="btn-danger btn-sm" disabled={transferFields.fields.length === 1} onClick={() => transferFields.remove(index)} aria-label="Remove item">×</button>
            </div>
          ))}
          <button type="button" className="btn-secondary btn-sm" onClick={() => transferFields.append({ productId: '', quantity: '' })}>
            <Plus size={13} /> Add Item
          </button>
        </form>
      </Modal>

      <Modal isOpen={showDetailModal} onClose={() => setShowDetailModal(false)} title="Transfer Details" size="lg">
        {selectedTransfer && (
          <div>
            {loadingDetails && <p style={{ color: '#64748b', fontSize: 12 }}>Loading transfer details…</p>}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 16 }}>
              <p><strong>Reference:</strong> {selectedTransfer.referenceNumber ?? selectedTransfer.id}</p>
              <p><strong>Status:</strong> {selectedTransfer.status.replace(/_/g, ' ')}</p>
              <p><strong>From:</strong> {selectedTransfer.sourceWarehouse?.name ?? warehouses.find((warehouse) => warehouse.id === selectedTransfer.sourceWarehouseId)?.name ?? selectedTransfer.sourceWarehouseId}</p>
              <p><strong>To:</strong> {selectedTransfer.destinationWarehouse?.name ?? warehouses.find((warehouse) => warehouse.id === selectedTransfer.destinationWarehouseId)?.name ?? selectedTransfer.destinationWarehouseId}</p>
              <p><strong>Created:</strong> {selectedTransfer.createdAt ? new Date(selectedTransfer.createdAt).toLocaleString() : '—'}</p>
            </div>
            <DataTable
              columns={[
                { header: 'Product', accessor: (item: TransferLine) => item.product?.name ?? products.find((product) => product.id === item.productId)?.name ?? item.productId },
                { header: 'Requested', accessor: 'quantity' },
                { header: 'Received', accessor: (item: TransferLine) => item.receivedQuantity ?? '0' },
                { header: 'Remaining', accessor: (item: TransferLine) => String(remainingQuantity(item)) },
              ]}
              data={transferItems as never}
              loading={loadingDetails}
              emptyMessage="No transfer items"
            />
          </div>
        )}
      </Modal>

      <Modal
        isOpen={showReceiveModal}
        onClose={() => !receiving && setShowReceiveModal(false)}
        title={`Receive Transfer — ${receiveTransfer?.referenceNumber ?? ''}`}
        size="lg"
        footer={
          <>
            <button type="button" className="btn-secondary" disabled={receiving} onClick={() => setShowReceiveModal(false)}>Cancel</button>
            <button type="submit" form="receive-transfer-form" className="btn-primary" disabled={receiving}>
              {receiving ? 'Receiving…' : 'Post Received Quantities'}
            </button>
          </>
        }
      >
        <form id="receive-transfer-form" onSubmit={receiveForm.handleSubmit(onReceive)}>
          <p style={{ color: '#64748b', fontSize: 12, marginBottom: 12 }}>
            Enter only quantities received in this shipment. Remaining quantities can be received later.
          </p>
          {receiveFields.fields.map((field, index) => {
            const item = receiveTransfer ? getTransferItems(receiveTransfer).find((transferItem) => transferItem.id === field.transferItemId) : undefined;
            const remaining = item ? remainingQuantity(item) : 0;
            return (
              <div key={field.id} style={{ display: 'grid', gridTemplateColumns: '1fr 150px', gap: 10, alignItems: 'center', marginBottom: 10 }}>
                <div>
                  <strong>{item?.product?.name ?? products.find((product) => product.id === item?.productId)?.name ?? item?.productId ?? 'Transfer item'}</strong>
                  <div style={{ color: '#64748b', fontSize: 12 }}>
                    Requested {item?.quantity ?? '—'} · Received {item?.receivedQuantity ?? '0'} · Remaining {remaining}
                  </div>
                </div>
                <div>
                  <input
                    inputMode="decimal"
                    className="form-input"
                    placeholder="Receive quantity"
                    {...receiveForm.register(`items.${index}.quantity`, {
                      pattern: { value: quantityPattern, message: 'Enter a valid quantity' },
                      validate: (value) => !value || (Number(value) > 0 && Number(value) <= remaining) || `Enter a quantity from 0 to ${remaining}`,
                    })}
                  />
                  {receiveForm.formState.errors.items?.[index]?.quantity && <p style={{ color: '#ef4444', fontSize: 12 }}>{receiveForm.formState.errors.items[index]?.quantity?.message}</p>}
                </div>
              </div>
            );
          })}
        </form>
      </Modal>
    </DashboardLayout>
  );
}
