import React, { useEffect, useState, useCallback } from 'react';
import DashboardLayout from '../components/DashboardLayout';
import DataTable from '../components/DataTable';
import Modal from '../components/Modal';
import { Plus, Eye } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { toast } from 'react-toastify';
import api from '../lib/api';
import { InventoryBalance, Warehouse } from '../types';

interface WarehouseForm {
  name: string;
  code: string;
  address: string;
}

function extractErrorMessage(err: any, fallback: string): string {
  const response = err?.response?.data;
  if (Array.isArray(response?.errors) && response.errors.length > 0) {
    return response.errors
      .map((error: any) => error.field ? `${error.field}: ${error.message}` : error.message ?? JSON.stringify(error))
      .join('; ');
  }
  if (typeof response?.message === 'string') return response.message;
  if (typeof response?.error === 'string') return response.error;
  return err?.message ?? fallback;
}

function extractList<T>(response: any): T[] {
  if (Array.isArray(response)) return response;
  if (Array.isArray(response?.data)) return response.data;
  if (Array.isArray(response?.data?.data)) return response.data.data;
  if (Array.isArray(response?.data?.items)) return response.data.items;
  return [];
}

export default function WarehousesPage() {
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [selectedWarehouse, setSelectedWarehouse] = useState<Warehouse | null>(null);
  const [warehouseStock, setWarehouseStock] = useState<InventoryBalance[]>([]);
  const [loadingStock, setLoadingStock] = useState(false);
  const [showStockModal, setShowStockModal] = useState(false);

  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors },
  } = useForm<WarehouseForm>({
    defaultValues: { name: '', code: '', address: '' },
  });

  const fetchWarehouses = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/warehouses');
      setWarehouses(extractList<Warehouse>(data));
    } catch (err: any) {
      toast.error(extractErrorMessage(err, 'Failed to load warehouses'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchWarehouses();
  }, [fetchWarehouses]);

  const openCreate = () => {
    reset({ name: '', code: '', address: '' });
    setShowCreateModal(true);
  };

  const onSubmit = async (form: WarehouseForm) => {
    setSubmitting(true);
    try {
      await api.post('/warehouses', {
        name: form.name.trim(),
        code: form.code.trim(),
        address: form.address.trim() || null,
      });
      toast.success('Warehouse created with its MAIN location');
      setShowCreateModal(false);
      reset({ name: '', code: '', address: '' });
      await fetchWarehouses();
    } catch (err: any) {
      const fieldErrors = err?.response?.data?.errors;
      if (Array.isArray(fieldErrors)) {
        fieldErrors.forEach((fieldError: any) => {
          if (fieldError.field === 'name' || fieldError.field === 'code' || fieldError.field === 'address') {
            setError(fieldError.field, { message: fieldError.message });
          }
        });
      }
      toast.error(extractErrorMessage(err, 'Failed to create warehouse'));
    } finally {
      setSubmitting(false);
    }
  };

  const openWarehouseStock = async (warehouse: Warehouse) => {
    setSelectedWarehouse(warehouse);
    setWarehouseStock([]);
    setShowStockModal(true);
    setLoadingStock(true);
    try {
      const { data } = await api.get(`/warehouses/${warehouse.id}/stock`);
      setWarehouseStock(extractList<InventoryBalance>(data));
    } catch (err: any) {
      toast.error(extractErrorMessage(err, 'Failed to load warehouse stock'));
    } finally {
      setLoadingStock(false);
    }
  };

  const warehouseColumns = [
    { key: 'name', header: 'Warehouse Name' },
    { key: 'code', header: 'Code' },
    { key: 'address', header: 'Address', render: (warehouse: Warehouse) => warehouse.address || '—' },
    {
      key: 'locations',
      header: 'Locations',
      render: (warehouse: Warehouse) => warehouse.locations?.map((location) => location.name).join(', ') || '—',
    },
    {
      key: 'createdAt',
      header: 'Created',
      render: (warehouse: Warehouse) => warehouse.createdAt ? new Date(warehouse.createdAt).toLocaleDateString() : '—',
    },
    {
      key: 'actions',
      header: '',
      width: '110px',
      render: (warehouse: Warehouse) => (
        <button
          type="button"
          className="btn-secondary btn-sm"
          onClick={() => openWarehouseStock(warehouse)}
          title="View warehouse stock"
        >
          <Eye size={14} /> Stock
        </button>
      ),
    },
  ];

  const stockColumns = [
    {
      key: 'product',
      header: 'Product',
      render: (balance: InventoryBalance) => balance.product?.name ?? balance.productId,
    },
    {
      key: 'sku',
      header: 'SKU',
      render: (balance: InventoryBalance) => balance.product?.sku ?? '—',
    },
    {
      key: 'location',
      header: 'Location',
      render: (balance: InventoryBalance) => (
        balance.location?.name
        ?? selectedWarehouse?.locations?.find((location) => location.id === balance.locationId)?.name
        ?? balance.locationId
        ?? '—'
      ),
    },
    { key: 'onHand', header: 'On Hand' },
    { key: 'reserved', header: 'Reserved' },
    { key: 'available', header: 'Available' },
  ];

  return (
    <DashboardLayout title="Warehouses">
      <div className="page-header">
        <div>
          <div className="page-title">Warehouses</div>
          <div className="page-subtitle">Manage storage locations</div>
        </div>
        <button type="button" className="btn-primary" onClick={openCreate}>
          <Plus size={16} /> Add Warehouse
        </button>
      </div>

      <div className="card">
        <DataTable
          columns={warehouseColumns as never}
          data={warehouses as never}
          loading={loading}
          emptyMessage="No warehouses found"
        />
      </div>

      <Modal
        isOpen={showCreateModal}
        onClose={() => !submitting && setShowCreateModal(false)}
        title="Create Warehouse"
        size="sm"
        footer={
          <>
            <button type="button" className="btn-secondary" disabled={submitting} onClick={() => setShowCreateModal(false)}>
              Cancel
            </button>
            <button type="submit" form="warehouse-form" className="btn-primary" disabled={submitting}>
              {submitting ? 'Creating…' : 'Create Warehouse'}
            </button>
          </>
        }
      >
        <form id="warehouse-form" onSubmit={handleSubmit(onSubmit)}>
          <div style={{ marginBottom: 14 }}>
            <label className="form-label">Name *</label>
            <input
              className="form-input"
              maxLength={120}
              {...register('name', {
                required: 'Warehouse name is required',
                maxLength: { value: 120, message: 'Maximum 120 characters' },
                validate: (value) => value.trim().length > 0 || 'Warehouse name is required',
              })}
            />
            {errors.name && <p style={{ color: '#ef4444', fontSize: 12, marginTop: 4 }}>{errors.name.message}</p>}
          </div>
          <div style={{ marginBottom: 14 }}>
            <label className="form-label">Code *</label>
            <input
              className="form-input"
              maxLength={30}
              {...register('code', {
                required: 'Warehouse code is required',
                maxLength: { value: 30, message: 'Maximum 30 characters' },
                validate: (value) => value.trim().length > 0 || 'Warehouse code is required',
              })}
            />
            {errors.code && <p style={{ color: '#ef4444', fontSize: 12, marginTop: 4 }}>{errors.code.message}</p>}
          </div>
          <div>
            <label className="form-label">Address</label>
            <textarea
              className="form-input"
              rows={2}
              maxLength={500}
              {...register('address', { maxLength: { value: 500, message: 'Maximum 500 characters' } })}
            />
            {errors.address && <p style={{ color: '#ef4444', fontSize: 12, marginTop: 4 }}>{errors.address.message}</p>}
          </div>
        </form>
      </Modal>

      <Modal
        isOpen={showStockModal}
        onClose={() => setShowStockModal(false)}
        title={`${selectedWarehouse?.name ?? 'Warehouse'} Stock`}
        size="lg"
      >
        <DataTable
          columns={stockColumns as never}
          data={warehouseStock as never}
          loading={loadingStock}
          emptyMessage="No stock found in this warehouse"
        />
      </Modal>
    </DashboardLayout>
  );
}
