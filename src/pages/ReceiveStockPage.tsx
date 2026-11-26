import React, { useState, useEffect, useRef } from 'react';
import DashboardLayout from '../components/DashboardLayout';
import Modal from '../components/Modal';
import { Plus, PackageCheck, Send, SlidersHorizontal } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { toast } from 'react-toastify';
import api from '../lib/api';
import { Product, Warehouse } from '../types';

type InventoryAction = 'RECEIVE' | 'ISSUE' | 'IMMEDIATE_ADJ';

interface InventoryActionForm {
  warehouseId: string;
  locationId: string;
  productId: string;
  quantity: string;
  unitCost: string;
  reason: string;
}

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

const quantityPattern = /^\d{1,16}(?:\.\d{1,3})?$/;
const signedQuantityPattern = /^-?\d{1,16}(?:\.\d{1,3})?$/;
const moneyPattern = /^\d{1,16}(?:\.\d{1,4})?$/;

export default function ReceiveStockPage() {
  const [activeTab, setActiveTab] = useState<InventoryAction>('RECEIVE');
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [showModal, setShowModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const lastRequest = useRef<{ fingerprint: string; key: string } | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    formState: { errors },
  } = useForm<InventoryActionForm>({
    defaultValues: {
      warehouseId: '',
      locationId: '',
      productId: '',
      quantity: '',
      unitCost: '',
      reason: '',
    },
  });
  const selectedWarehouseId = watch('warehouseId');
  const selectedWarehouse = warehouses.find((warehouse) => warehouse.id === selectedWarehouseId);

  useEffect(() => {
    api.get('/warehouses')
      .then(({ data }) => setWarehouses(extractList<Warehouse>(data)))
      .catch((err) => toast.error(extractErrorMessage(err, 'Failed to load warehouses')));
    api.get('/products', { params: { page: 1, pageSize: 100 } })
      .then(({ data }) => setProducts(extractList<Product>(data)))
      .catch((err) => toast.error(extractErrorMessage(err, 'Failed to load products')));
  }, []);

  const onSubmit = async (form: InventoryActionForm) => {
    const endpoint = activeTab === 'RECEIVE'
      ? '/inventory/receive'
      : activeTab === 'ISSUE'
        ? '/inventory/issue'
        : '/inventory/adjustments';
    const payload: Record<string, string> = {
      productId: form.productId,
      warehouseId: form.warehouseId,
      quantity: form.quantity.trim(),
    };
    if (form.locationId) payload.locationId = form.locationId;
    if (activeTab === 'RECEIVE') payload.unitCost = form.unitCost.trim();
    if (form.reason.trim()) payload.reason = form.reason.trim();

    const fingerprint = `${endpoint}:${JSON.stringify(payload)}`;
    setSubmitting(true);
    try {
      if (lastRequest.current?.fingerprint !== fingerprint) {
        lastRequest.current = { fingerprint, key: crypto.randomUUID() };
      }
      await api.post(endpoint, payload, {
        headers: { 'Idempotency-Key': lastRequest.current.key },
      });
      toast.success(
        activeTab === 'RECEIVE'
          ? 'Stock received and weighted-average cost updated'
          : activeTab === 'ISSUE'
            ? 'Stock issued successfully'
            : 'Immediate stock adjustment posted'
      );
      lastRequest.current = null;
      setShowModal(false);
      reset();
    } catch (err: any) {
      if (err?.response && err.response.status < 500) {
        lastRequest.current = null;
      }
      toast.error(extractErrorMessage(err, 'Inventory operation failed'));
    } finally {
      setSubmitting(false);
    }
  };

  const openAction = (action: InventoryAction) => {
    setActiveTab(action);
    reset({
      warehouseId: '',
      locationId: '',
      productId: '',
      quantity: '',
      unitCost: '',
      reason: '',
    });
    setShowModal(true);
  };

  const title = activeTab === 'RECEIVE'
    ? 'Receive Stock'
    : activeTab === 'ISSUE'
      ? 'Issue Stock'
      : 'Immediate Adjustment';

  return (
    <DashboardLayout title="Inventory Operations">
      <div className="page-header">
        <div>
          <h1 className="page-title">Stock Movements & Operations</h1>
          <p className="page-subtitle">Receive stock, issue available inventory, or post an immediate reasoned adjustment</p>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 20 }}>
        <div className="card" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
          <div>
            <div style={{ width: 48, height: 48, borderRadius: 12, background: '#e0f7f6', color: '#0f766e', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 14 }}>
              <PackageCheck size={24} />
            </div>
            <h3 style={{ fontSize: 16, fontWeight: 700, color: '#163140', marginBottom: 6 }}>Receive Stock</h3>
            <p style={{ fontSize: 13, color: '#64748b', lineHeight: 1.5, marginBottom: 20 }}>
              Receive one product into a warehouse and update its weighted-average cost.
            </p>
          </div>
          <button type="button" className="btn-primary" onClick={() => openAction('RECEIVE')}>
            <Plus size={15} /> Receive Stock
          </button>
        </div>

        <div className="card" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
          <div>
            <div style={{ width: 48, height: 48, borderRadius: 12, background: '#e0f2fe', color: '#0369a1', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 14 }}>
              <Send size={24} />
            </div>
            <h3 style={{ fontSize: 16, fontWeight: 700, color: '#163140', marginBottom: 6 }}>Issue Stock</h3>
            <p style={{ fontSize: 13, color: '#64748b', lineHeight: 1.5, marginBottom: 20 }}>
              Issue available stock without reducing inventory below confirmed reservations.
            </p>
          </div>
          <button type="button" className="btn-secondary" onClick={() => openAction('ISSUE')}>
            <Send size={15} /> Issue Stock
          </button>
        </div>

        <div className="card" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
          <div>
            <div style={{ width: 48, height: 48, borderRadius: 12, background: '#fef3c7', color: '#b45309', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 14 }}>
              <SlidersHorizontal size={24} />
            </div>
            <h3 style={{ fontSize: 16, fontWeight: 700, color: '#163140', marginBottom: 6 }}>Immediate Adjustment</h3>
            <p style={{ fontSize: 13, color: '#64748b', lineHeight: 1.5, marginBottom: 20 }}>
              Post a signed quantity correction with a reason for authorized users.
            </p>
          </div>
          <button type="button" className="btn-secondary" onClick={() => openAction('IMMEDIATE_ADJ')}>
            <SlidersHorizontal size={15} /> Post Adjustment
          </button>
        </div>
      </div>

      <Modal
        isOpen={showModal}
        onClose={() => !submitting && setShowModal(false)}
        title={`${title} — One Product`}
        size="md"
        footer={
          <>
            <button type="button" className="btn-secondary" disabled={submitting} onClick={() => setShowModal(false)}>
              Cancel
            </button>
            <button type="submit" form="inv-action-form" className="btn-primary" disabled={submitting}>
              {submitting ? 'Submitting…' : 'Submit'}
            </button>
          </>
        }
      >
        <form id="inv-action-form" onSubmit={handleSubmit(onSubmit)}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, marginBottom: 16 }}>
            <div>
              <label className="form-label">Warehouse *</label>
              <select
                className="form-input"
                {...register('warehouseId', {
                  required: 'Warehouse is required',
                  onChange: () => setValue('locationId', ''),
                })}
              >
                <option value="">Select warehouse</option>
                {warehouses.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}
              </select>
              {errors.warehouseId && <p style={{ color: '#ef4444', fontSize: 12, marginTop: 4 }}>{errors.warehouseId.message}</p>}
            </div>
            <div>
              <label className="form-label">Location</label>
              <select className="form-input" disabled={!selectedWarehouse} {...register('locationId')}>
                <option value="">Use warehouse default location</option>
                {selectedWarehouse?.locations?.map((location) => (
                  <option key={location.id} value={location.id}>{location.name}</option>
                ))}
              </select>
            </div>
            <div style={{ gridColumn: '1/-1' }}>
              <label className="form-label">Product *</label>
              <select className="form-input" {...register('productId', { required: 'Product is required' })}>
                <option value="">Select product</option>
                {products.map((product) => <option key={product.id} value={product.id}>{product.name} ({product.sku})</option>)}
              </select>
              {errors.productId && <p style={{ color: '#ef4444', fontSize: 12, marginTop: 4 }}>{errors.productId.message}</p>}
            </div>
            <div>
              <label className="form-label">Quantity *</label>
              <input
                className="form-input"
                inputMode="decimal"
                placeholder={activeTab === 'IMMEDIATE_ADJ' ? 'Positive or negative' : 'Positive quantity'}
                {...register('quantity', {
                  required: 'Quantity is required',
                  validate: (value) => {
                    const pattern = activeTab === 'IMMEDIATE_ADJ' ? signedQuantityPattern : quantityPattern;
                    if (!pattern.test(value.trim())) return 'Enter a quantity with up to 3 decimal places';
                    if (activeTab === 'IMMEDIATE_ADJ' && Number(value) === 0) return 'Adjustment quantity cannot be zero';
                    if (activeTab !== 'IMMEDIATE_ADJ' && Number(value) <= 0) return 'Quantity must be greater than zero';
                    return true;
                  },
                })}
              />
              {errors.quantity && <p style={{ color: '#ef4444', fontSize: 12, marginTop: 4 }}>{errors.quantity.message}</p>}
            </div>
            {activeTab === 'RECEIVE' && (
              <div>
                <label className="form-label">Unit Cost *</label>
                <input
                  className="form-input"
                  inputMode="decimal"
                  placeholder="Cost per unit"
                  {...register('unitCost', {
                    required: 'Unit cost is required for stock receipt',
                    pattern: { value: moneyPattern, message: 'Enter a valid cost with up to 4 decimal places' },
                  })}
                />
                {errors.unitCost && <p style={{ color: '#ef4444', fontSize: 12, marginTop: 4 }}>{errors.unitCost.message}</p>}
              </div>
            )}
            <div style={{ gridColumn: '1/-1' }}>
              <label className="form-label">Reason {activeTab === 'IMMEDIATE_ADJ' ? '*' : '(optional)'}</label>
              <input
                className="form-input"
                maxLength={500}
                placeholder={activeTab === 'IMMEDIATE_ADJ' ? 'Reason for this correction' : 'Optional note'}
                {...register('reason', {
                  required: activeTab === 'IMMEDIATE_ADJ' ? 'Reason is required for adjustments' : false,
                  maxLength: { value: 500, message: 'Maximum 500 characters' },
                  validate: (value) => activeTab !== 'IMMEDIATE_ADJ' || value.trim().length > 0 || 'Reason is required for adjustments',
                })}
              />
              {errors.reason && <p style={{ color: '#ef4444', fontSize: 12, marginTop: 4 }}>{errors.reason.message}</p>}
            </div>
          </div>
        </form>
      </Modal>
    </DashboardLayout>
  );
}
