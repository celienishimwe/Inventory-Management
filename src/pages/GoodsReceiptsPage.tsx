import React, { useEffect, useState, useCallback } from 'react';
import DashboardLayout from '../components/DashboardLayout';
import DataTable from '../components/DataTable';
import Modal from '../components/Modal';
import { CheckCircle, Eye } from 'lucide-react';
import api from '../lib/api';
import { toast } from 'react-toastify';
import { GoodsReceipt, GoodsReceiptLine } from '../types';

const PAGE_SIZE = 20;

function extractErrorMessage(err: any, fallback: string): string {
  const response = err?.response?.data;
  if (Array.isArray(response?.errors) && response.errors.length > 0) {
    return response.errors
      .map((error: any) => error.field ? `${error.field}: ${error.message}` : error.message ?? JSON.stringify(error))
      .join('; ');
  }
  return response?.message ?? err?.message ?? fallback;
}

function unwrap<T>(response: any): T {
  return (response?.data?.data ?? response?.data ?? response) as T;
}

function extractList<T>(response: any): T[] {
  if (Array.isArray(response)) return response;
  if (Array.isArray(response?.data)) return response.data;
  if (Array.isArray(response?.data?.data)) return response.data.data;
  if (Array.isArray(response?.data?.items)) return response.data.items;
  return [];
}

function receiptItems(receipt: GoodsReceipt): GoodsReceiptLine[] {
  return receipt.items ?? receipt.lines ?? [];
}

export default function GoodsReceiptsPage() {
  const [receipts, setReceipts] = useState<GoodsReceipt[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState<number | null>(null);
  const [totalItems, setTotalItems] = useState<number | null>(null);
  const [selectedReceipt, setSelectedReceipt] = useState<GoodsReceipt | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [postingId, setPostingId] = useState<string | null>(null);
  const [showDetailModal, setShowDetailModal] = useState(false);

  const fetchReceipts = useCallback(async () => {
    try {
      const { data: response } = await api.get('/goods-receipts', { params: { page, pageSize: PAGE_SIZE } });
      const result = response?.data ?? response;
      const rows = extractList<GoodsReceipt>(response);
      const meta = response?.meta ?? result?.meta;
      setReceipts(Array.isArray(rows) ? rows : []);
      setTotalPages(Number.isInteger(meta?.totalPages) ? meta.totalPages : null);
      setTotalItems(Number.isInteger(meta?.totalItems) ? meta.totalItems : null);
    } catch (err: any) {
      toast.error(extractErrorMessage(err, 'Failed to load goods receipts'));
    } finally {
      setLoading(false);
    }
  }, [page]);

  useEffect(() => {
    fetchReceipts();
  }, [fetchReceipts]);

  const viewReceipt = async (receipt: GoodsReceipt) => {
    setSelectedReceipt(receipt);
    setShowDetailModal(true);
    setLoadingDetail(true);
    try {
      const { data } = await api.get(`/goods-receipts/${receipt.id}`);
      setSelectedReceipt(unwrap<GoodsReceipt>(data));
    } catch (err: any) {
      toast.error(extractErrorMessage(err, 'Failed to load receipt details'));
    } finally {
      setLoadingDetail(false);
    }
  };

  const postReceipt = async (receipt: GoodsReceipt) => {
    setPostingId(receipt.id);
    try {
      await api.post(`/goods-receipts/${receipt.id}/post`);
      toast.success('Goods receipt posted to inventory');
      setLoading(true);
      await fetchReceipts();
      if (selectedReceipt?.id === receipt.id) {
        setSelectedReceipt({ ...selectedReceipt, status: 'POSTED' });
      }
    } catch (err: any) {
      toast.error(extractErrorMessage(err, 'Failed to post goods receipt'));
    } finally {
      setPostingId(null);
    }
  };

  const lines = selectedReceipt ? receiptItems(selectedReceipt) : [];
  const canGoNext = totalPages !== null ? page < totalPages : receipts.length === PAGE_SIZE;

  return (
    <DashboardLayout title="Goods Receipts">
      <div className="page-header">
        <div>
          <h1 className="page-title">Goods Receipts</h1>
          <p className="page-subtitle">Review draft receipts, then post verified quantities to inventory</p>
        </div>
      </div>

      <div className="card">
        <div style={{ color: '#64748b', fontSize: 12.5, marginBottom: 12 }}>
          {totalItems ?? receipts.length} receipts — Page {page}{totalPages !== null ? ` of ${totalPages}` : ''}
        </div>
        <DataTable
          columns={[
            { header: 'Receipt ID', accessor: (receipt: GoodsReceipt) => receipt.id },
            { header: 'Purchase Order', accessor: (receipt: GoodsReceipt) => receipt.purchaseOrder?.referenceNumber ?? receipt.purchaseOrderId },
            { header: 'Invoice', accessor: (receipt: GoodsReceipt) => receipt.invoiceNumber ?? '—' },
            { header: 'Delivery Note', accessor: (receipt: GoodsReceipt) => receipt.deliveryNote ?? '—' },
            { header: 'Date', accessor: (receipt: GoodsReceipt) => {
              const date = receipt.createdAt ?? receipt.receivedAt;
              return date ? new Date(date).toLocaleDateString() : '—';
            }},
            {
              header: 'Status',
              accessor: (receipt: GoodsReceipt) => (
                <span className={`badge ${receipt.status === 'POSTED' ? 'badge-success' : 'badge-warning'}`}>
                  {receipt.status}
                </span>
              ),
            },
            {
              header: 'Actions',
              accessor: (receipt: GoodsReceipt) => (
                <div style={{ display: 'flex', gap: 6 }}>
                  <button type="button" className="btn-secondary btn-sm" onClick={() => viewReceipt(receipt)} title="View receipt">
                    <Eye size={14} /> View
                  </button>
                  {receipt.status === 'DRAFT' && (
                    <button
                      type="button"
                      className="btn-primary btn-sm"
                      disabled={postingId === receipt.id}
                      onClick={() => postReceipt(receipt)}
                    >
                      <CheckCircle size={14} /> {postingId === receipt.id ? 'Posting…' : 'Post'}
                    </button>
                  )}
                </div>
              ),
            },
          ]}
          data={receipts as never}
          loading={loading}
          emptyMessage="No goods receipts found"
        />
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 12, gap: 8 }}>
          {page > 1 && <button type="button" className="btn-secondary" disabled={loading} onClick={() => { setLoading(true); setPage((current) => current - 1); }}>Previous</button>}
          {canGoNext && <button type="button" className="btn-secondary" disabled={loading} onClick={() => { setLoading(true); setPage((current) => current + 1); }}>Next</button>}
        </div>
      </div>

      <Modal
        isOpen={showDetailModal}
        onClose={() => setShowDetailModal(false)}
        title="Goods Receipt Details"
        size="lg"
      >
        {selectedReceipt && (
          <div>
            {loadingDetail && <p style={{ color: '#64748b', fontSize: 12 }}>Loading receipt details…</p>}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 16 }}>
              <p><strong>Receipt ID:</strong> {selectedReceipt.id}</p>
              <p><strong>Purchase Order:</strong> {selectedReceipt.purchaseOrder?.referenceNumber ?? selectedReceipt.purchaseOrderId}</p>
              <p><strong>Status:</strong> {selectedReceipt.status}</p>
              <p><strong>Invoice:</strong> {selectedReceipt.invoiceNumber ?? '—'}</p>
              <p><strong>Delivery Note:</strong> {selectedReceipt.deliveryNote ?? '—'}</p>
              <p><strong>Created:</strong> {selectedReceipt.createdAt ? new Date(selectedReceipt.createdAt).toLocaleString() : '—'}</p>
            </div>
            <DataTable
              columns={[
                { header: 'Product', accessor: (line: GoodsReceiptLine) => line.product?.name ?? line.productId ?? line.purchaseOrderItemId ?? '—' },
                { header: 'Quantity', accessor: 'quantity' },
                { header: 'Unit Cost', accessor: (line: GoodsReceiptLine) => line.unitCost ?? '—' },
                { header: 'Location', accessor: (line: GoodsReceiptLine) => line.locationId ?? '—' },
                { header: 'Batch', accessor: (line: GoodsReceiptLine) => line.batchNumber ?? '—' },
                { header: 'Expiry', accessor: (line: GoodsReceiptLine) => line.expiryDate ? new Date(line.expiryDate).toLocaleDateString() : '—' },
              ]}
              data={lines as never}
              loading={loadingDetail}
              emptyMessage="No receipt items"
            />
          </div>
        )}
      </Modal>
    </DashboardLayout>
  );
}
