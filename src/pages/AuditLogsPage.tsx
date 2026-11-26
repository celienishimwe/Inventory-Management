import React, { FormEvent, useCallback, useEffect, useState } from 'react';
import { Search, Eye, RotateCcw } from 'lucide-react';
import { toast } from 'react-toastify';
import DashboardLayout from '../components/DashboardLayout';
import DataTable from '../components/DataTable';
import Modal from '../components/Modal';
import api from '../lib/api';
import { AuditLog } from '../types';

const PAGE_SIZE = 20;

interface PageMeta {
  totalItems?: number;
  totalPages?: number;
}

function getErrorMessage(error: unknown, fallback: string): string {
  if (!error || typeof error !== 'object') return fallback;
  const response = (error as { response?: { data?: { message?: string; errors?: { field?: string; message?: string }[] } } }).response?.data;
  if (Array.isArray(response?.errors) && response.errors.length > 0) {
    return response.errors.map((item) => item.field ? `${item.field}: ${item.message}` : item.message).join('; ');
  }
  return response?.message ?? (error as { message?: string }).message ?? fallback;
}

function getObject(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function getString(...values: unknown[]): string | undefined {
  return values.find((value): value is string => typeof value === 'string' && value.trim().length > 0);
}

function normalizeAuditLog(value: unknown): AuditLog {
  const record = getObject(value) ?? {};
  const actor = getObject(record.actor) ?? getObject(record.user) ?? getObject(record.performedBy) ?? getObject(record.createdBy);
  const action = getString(record.action, record.event, record.operation) ?? '';
  const rawEntity = getString(record.entity, record.entityType, record.resourceType, record.targetType, record.model)
    ?? action.split(/[.:/]/)[0];
  const entity = rawEntity
    ? rawEntity.replace(/[_-]/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())
    : '';
  const actorName = getString(actor?.fullName, actor?.name, actor?.displayName, record.actorName, record.userName, record.performedByName, record.actor, record.performedBy, record.user);
  const actorEmail = getString(actor?.email, actor?.emailAddress, record.actorEmail, record.userEmail, record.performedByEmail);
  const actorId = getString(actor?.id, record.actorId, record.actorUserId, record.userId, record.performedById, record.performedByUserId, record.createdById) ?? '';
  const changes = getObject(record.changes) ?? getObject(record.changeSet) ?? getObject(record.details);

  return {
    id: getString(record.id, record.auditLogId) ?? '',
    action,
    entity,
    entityId: getString(record.entityId, record.recordId, record.targetId, record.resourceId) ?? '',
    userId: actorId,
    userEmail: actorEmail,
    actorName,
    changes,
    createdAt: getString(record.createdAt, record.timestamp, record.occurredAt) ?? '',
  };
}

function getRecord(response: unknown): { rows: AuditLog[]; meta?: PageMeta } {
  if (!response || typeof response !== 'object') return { rows: [] };
  const body = response as Record<string, unknown>;
  const data = body.data;
  const payload = data && typeof data === 'object' && !Array.isArray(data)
    ? data as Record<string, unknown>
    : undefined;
  const candidates = [
    Array.isArray(data) ? data : undefined,
    Array.isArray(payload?.items) ? payload.items : undefined,
    Array.isArray(payload?.auditLogs) ? payload.auditLogs : undefined,
    Array.isArray(payload?.logs) ? payload.logs : undefined,
    Array.isArray(payload?.data) ? payload.data : undefined,
  ];
  const rows = candidates.find((candidate) => candidate !== undefined) ?? (Array.isArray(data) ? data : []);
  const meta = body.meta ?? payload?.meta;
  return { rows: rows as AuditLog[], meta: meta as PageMeta | undefined };
}

function formatTimestamp(value: string): string {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

export default function AuditLogsPage() {
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState<number | null>(null);
  const [totalItems, setTotalItems] = useState<number | null>(null);
  const [selectedLog, setSelectedLog] = useState<AuditLog | null>(null);

  const fetchAuditLogs = useCallback(async () => {
    setLoading(true);
    try {
      const params: Record<string, string | number> = { page, pageSize: PAGE_SIZE };
      if (search) params.search = search;
      const { data: response } = await api.get('/audit-logs', { params });
      const result = getRecord(response);
      setLogs(result.rows.map(normalizeAuditLog));
      setTotalPages(typeof result.meta?.totalPages === 'number' && Number.isInteger(result.meta.totalPages) ? result.meta.totalPages : null);
      setTotalItems(typeof result.meta?.totalItems === 'number' && Number.isInteger(result.meta.totalItems) ? result.meta.totalItems : null);
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, 'Failed to load organization audit logs'));
    } finally {
      setLoading(false);
    }
  }, [page, search]);

  useEffect(() => { fetchAuditLogs(); }, [fetchAuditLogs]);

  const submitSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPage(1);
    setSearch(searchInput.trim());
  };

  const clearSearch = () => {
    setSearchInput('');
    setSearch('');
    setPage(1);
  };

  const columns = [
    {
      key: 'action',
      header: 'Action',
      render: (log: AuditLog) => <span className="badge badge-info">{log.action || '—'}</span>,
    },
    { key: 'entity', header: 'Record type', render: (log: AuditLog) => log.entity || '—' },
    {
      key: 'entityId',
      header: 'Record ID',
      render: (log: AuditLog) => log.entityId
        ? <code style={{ fontSize: 11, color: '#64748b' }}>{log.entityId}</code>
        : '—',
    },
    { key: 'actor', header: 'Performed by', render: (log: AuditLog) => log.actorName || log.userEmail || log.userId || '—' },
    { key: 'createdAt', header: 'Recorded at', render: (log: AuditLog) => formatTimestamp(log.createdAt) },
    {
      key: 'details',
      header: '',
      render: (log: AuditLog) => (
        <button type="button" className="btn-secondary btn-sm" onClick={() => setSelectedLog(log)}>
          <Eye size={14} /> Details
        </button>
      ),
    },
  ];

  const canGoNext = totalPages !== null ? page < totalPages : logs.length === PAGE_SIZE;

  return (
    <DashboardLayout title="Audit Logs" hideTopbarTitle>
      <div className="page-header">
        <div>
          <div className="page-title">Audit Logs</div>
          <div className="page-subtitle">Search the immutable activity history for your organization.</div>
        </div>
      </div>
      <div className="card">
        <form onSubmit={submitSearch} style={{ display: 'flex', flexWrap: 'wrap', gap: 10, padding: 16, alignItems: 'center' }}>
          <label className="search-pill" style={{ flex: '1 1 280px', maxWidth: 480 }}>
            <Search size={16} />
            <input aria-label="Search audit logs" placeholder="Search actions, records, or users" value={searchInput} onChange={(event) => setSearchInput(event.target.value)} />
          </label>
          <button type="submit" className="btn-primary" disabled={loading}><Search size={15} /> Search</button>
          {(search || searchInput) && <button type="button" className="btn-secondary" disabled={loading} onClick={clearSearch}><RotateCcw size={14} /> Clear</button>}
        </form>

        <DataTable columns={columns} data={logs} loading={loading} emptyMessage="No audit entries match this search." />

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, padding: 16, flexWrap: 'wrap' }}>
          <span style={{ color: '#64748b', fontSize: 13 }}>
            {totalItems ?? logs.length} audit entries — Page {page}{totalPages !== null ? ` of ${totalPages}` : ''}
          </span>
          <div style={{ display: 'flex', gap: 8 }}>
            {page > 1 && <button type="button" className="btn-secondary" disabled={loading} onClick={() => setPage((current) => current - 1)}>Previous</button>}
            {canGoNext && <button type="button" className="btn-secondary" disabled={loading} onClick={() => setPage((current) => current + 1)}>Next</button>}
          </div>
        </div>
      </div>

      <Modal isOpen={!!selectedLog} onClose={() => setSelectedLog(null)} title="Immutable Audit Entry" size="lg">
        {selectedLog && (
          <div style={{ display: 'grid', gap: 14 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
              <div><div className="form-label">Action</div><span className="badge badge-info">{selectedLog.action || '—'}</span></div>
              <div><div className="form-label">Record type</div><div>{selectedLog.entity || '—'}</div></div>
              <div><div className="form-label">Record ID</div><code style={{ fontSize: 12 }}>{selectedLog.entityId || '—'}</code></div>
              <div><div className="form-label">Performed by</div><div>{selectedLog.actorName || selectedLog.userEmail || selectedLog.userId || '—'}</div></div>
              <div><div className="form-label">Recorded at</div><div>{formatTimestamp(selectedLog.createdAt)}</div></div>
            </div>
            <div>
              <div className="form-label">Recorded changes</div>
              <pre style={{ margin: 0, padding: 14, maxHeight: 320, overflow: 'auto', borderRadius: 8, background: '#f8fafc', border: '1px solid #e2e8f0', fontSize: 12, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                {selectedLog.changes ? JSON.stringify(selectedLog.changes, null, 2) : 'No change details were provided for this entry.'}
              </pre>
            </div>
            <p style={{ margin: 0, color: '#64748b', fontSize: 12 }}>Audit entries are read-only and cannot be changed or deleted.</p>
          </div>
        )}
      </Modal>
    </DashboardLayout>
  );
}
