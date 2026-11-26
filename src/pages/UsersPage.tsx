import React, { useCallback, useEffect, useState } from 'react';
import { Edit2, Plus, Search } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { toast } from 'react-toastify';
import DashboardLayout from '../components/DashboardLayout';
import DataTable from '../components/DataTable';
import Modal from '../components/Modal';
import api from '../lib/api';
import { OrgUser, Role } from '../types';

type MembershipStatus = 'ACTIVE' | 'SUSPENDED' | 'INVITED';

interface UserForm {
  fullName: string;
  email: string;
  temporaryPassword: string;
  roleId: string;
  status: MembershipStatus;
}

interface PageMeta {
  totalItems?: number;
  totalPages?: number;
}

const PAGE_SIZE = 20;
const membershipStatuses: MembershipStatus[] = ['ACTIVE', 'SUSPENDED', 'INVITED'];

function getPayload(response: unknown): unknown {
  if (!response || typeof response !== 'object') return response;
  const outer = response as Record<string, unknown>;
  const data = outer.data;
  if (!data || typeof data !== 'object') return data ?? response;
  const nested = data as Record<string, unknown>;
  return nested.data ?? data;
}

function getRows<T>(payload: unknown): T[] {
  if (Array.isArray(payload)) return payload as T[];
  if (!payload || typeof payload !== 'object') return [];
  const value = payload as Record<string, unknown>;
  if (Array.isArray(value.items)) return value.items as T[];
  if (Array.isArray(value.data)) return value.data as T[];
  if (Array.isArray(value.roles)) return value.roles as T[];
  if (Array.isArray(value.users)) return value.users as T[];
  return [];
}

function getObject(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function getString(...values: unknown[]): string | undefined {
  return values.find((value): value is string => typeof value === 'string' && value.trim().length > 0);
}

function normalizeOrgUser(value: unknown): OrgUser {
  const record = getObject(value) ?? {};
  const membership = getObject(record.membership) ?? getObject(record.organizationMembership) ?? record;
  const person = getObject(record.user) ?? getObject(membership.user) ?? getObject(record.profile) ?? getObject(record.account) ?? record;
  const role = getObject(record.role) ?? getObject(membership.role);
  const fullName = getString(person.fullName, person.name, record.userFullName, record.fullName, record.name);
  const email = getString(person.email, person.emailAddress, record.userEmail, record.email) ?? '';
  return {
    ...record,
    id: getString(person.id, record.userId, membership.userId, membership.id, record.id) ?? '',
    email,
    fullName,
    firstName: getString(person.firstName, record.firstName),
    lastName: getString(person.lastName, record.lastName),
    roleId: getString(membership.roleId, record.roleId, role?.id),
    role: role as Role | undefined,
    status: (getString(membership.status, record.status) ?? 'ACTIVE') as OrgUser['status'],
    isOwner: person.isOwner === true || record.isOwner === true || /\bOWNER\b/i.test(String(role?.name ?? '')),
    createdAt: getString(membership.createdAt, record.createdAt),
  };
}

function getMeta(response: unknown, payload: unknown): PageMeta | undefined {
  const outer = response as Record<string, unknown> | null;
  const nested = outer?.data as Record<string, unknown> | undefined;
  const body = payload as Record<string, unknown> | null;
  return (outer?.meta ?? nested?.meta ?? body?.meta) as PageMeta | undefined;
}

function getErrorMessage(error: unknown, fallback: string): string {
  if (!error || typeof error !== 'object') return fallback;
  const response = (error as { response?: { data?: { message?: string; errors?: { field?: string; message?: string }[] } } }).response?.data;
  if (Array.isArray(response?.errors) && response.errors.length > 0) {
    return response.errors.map((item) => item.field ? `${item.field}: ${item.message}` : item.message).join('; ');
  }
  return response?.message ?? (error as { message?: string }).message ?? fallback;
}

function getUserName(user: OrgUser): string {
  return user.fullName || [user.firstName, user.lastName].filter(Boolean).join(' ') || user.email || '—';
}

function isOwner(user: OrgUser): boolean {
  return user.isOwner === true || /\bOWNER\b/i.test(user.role?.name ?? '');
}

export default function UsersPage() {
  const [users, setUsers] = useState<OrgUser[]>([]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<OrgUser | null>(null);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<MembershipStatus | ''>('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState<number | null>(null);
  const [totalItems, setTotalItems] = useState<number | null>(null);
  const { register, handleSubmit, reset, formState: { errors } } = useForm<UserForm>({
    defaultValues: { fullName: '', email: '', temporaryPassword: '', roleId: '', status: 'ACTIVE' },
  });

  const fetchUsers = useCallback(async () => {
    setLoading(true);
    try {
      const params: Record<string, string | number> = { page, pageSize: PAGE_SIZE };
      if (search.trim()) params.search = search.trim();
      if (status) params.status = status;
      const { data: response } = await api.get('/users', { params });
      const payload = getPayload(response);
      const rows = getRows<unknown>(payload).map(normalizeOrgUser);
      const meta = getMeta(response, payload);
      setUsers(rows);
      setTotalPages(typeof meta?.totalPages === 'number' && Number.isInteger(meta.totalPages) ? meta.totalPages : null);
      setTotalItems(typeof meta?.totalItems === 'number' && Number.isInteger(meta.totalItems) ? meta.totalItems : null);
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, 'Failed to load organization users'));
    } finally {
      setLoading(false);
    }
  }, [page, search, status]);

  const fetchRoles = useCallback(async () => {
    try {
      const { data: response } = await api.get('/roles');
      setRoles(getRows<Role>(getPayload(response)));
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, 'Failed to load available roles'));
    }
  }, []);

  useEffect(() => { fetchUsers(); }, [fetchUsers]);
  useEffect(() => { fetchRoles(); }, [fetchRoles]);

  const openCreate = () => {
    setEditing(null);
    reset({ fullName: '', email: '', temporaryPassword: '', roleId: '', status: 'ACTIVE' });
    setShowModal(true);
  };

  const openEdit = (user: OrgUser) => {
    if (isOwner(user)) return;
    setEditing(user);
    reset({
      fullName: getUserName(user),
      email: user.email,
      temporaryPassword: '',
      roleId: user.roleId ?? user.role?.id ?? '',
      status: user.status,
    });
    setShowModal(true);
  };

  const onSubmit = async (form: UserForm) => {
    setSaving(true);
    try {
      if (editing) {
        await api.patch(`/users/${editing.id}`, { status: form.status, roleId: form.roleId });
        toast.success('Membership updated');
      } else {
        await api.post('/users', {
          fullName: form.fullName.trim(),
          email: form.email.trim(),
          temporaryPassword: form.temporaryPassword,
          roleId: form.roleId,
        });
        toast.success('Staff account created. The user must change the temporary password before using organization features.');
      }
      setShowModal(false);
      await fetchUsers();
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, 'Failed to save organization user'));
    } finally {
      setSaving(false);
    }
  };

  const assignableRoles = roles.filter((role) => !/\bOWNER\b/i.test(role.name));
  const columns = [
    { key: 'name', header: 'Name', render: (user: OrgUser) => getUserName(user) },
    { key: 'email', header: 'Email', render: (user: OrgUser) => user.email || '—' },
    { key: 'role', header: 'Role', render: (user: OrgUser) => user.role?.name ?? roles.find((role) => role.id === user.roleId)?.name ?? '—' },
    {
      key: 'status',
      header: 'Status',
      render: (user: OrgUser) => (
        <span className={`badge ${user.status === 'ACTIVE' ? 'badge-success' : user.status === 'INVITED' ? 'badge-info' : 'badge-warning'}`}>
          {user.status}
        </span>
      ),
    },
    {
      key: 'createdAt',
      header: 'Joined',
      render: (user: OrgUser) => user.createdAt ? new Date(user.createdAt).toLocaleDateString() : '—',
    },
    {
      key: 'actions',
      header: '',
      render: (user: OrgUser) => isOwner(user)
        ? <span className="badge badge-info">Protected owner</span>
        : <button type="button" className="btn-primary btn-sm" aria-label={`Edit ${getUserName(user)}`} onClick={() => openEdit(user)}><Edit2 size={13} /> Manage</button>,
    },
  ];
  const canGoNext = totalPages !== null ? page < totalPages : users.length === PAGE_SIZE;

  return (
    <DashboardLayout title="Users" hideTopbarTitle>
      <div className="page-header">
        <div>
          <div className="page-title">Users</div>
          <div className="page-subtitle">Manage organization memberships, access roles, and account status.</div>
        </div>
        <button type="button" className="btn-primary" onClick={openCreate}><Plus size={16} /> Add Staff User</button>
      </div>

      <div className="card">
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, padding: 16, alignItems: 'center' }}>
          <label className="search-pill" style={{ flex: '1 1 260px', maxWidth: 420 }}>
            <Search size={16} />
            <input aria-label="Search users" placeholder="Search name or email" value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} />
          </label>
          <select aria-label="Filter by membership status" className="form-input" style={{ width: 190 }} value={status} onChange={(event) => { setStatus(event.target.value as MembershipStatus | ''); setPage(1); }}>
            <option value="">All statuses</option>
            {membershipStatuses.map((value) => <option key={value} value={value}>{value}</option>)}
          </select>
        </div>
        <DataTable columns={columns} data={users} loading={loading} emptyMessage="No organization users match these filters." />
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, padding: 16, flexWrap: 'wrap' }}>
          <span style={{ color: '#64748b', fontSize: 13 }}>
            {totalItems ?? users.length} users — Page {page}{totalPages !== null ? ` of ${totalPages}` : ''}
          </span>
          <div style={{ display: 'flex', gap: 8 }}>
            {page > 1 && <button type="button" className="btn-secondary" disabled={loading} onClick={() => setPage((current) => current - 1)}>Previous</button>}
            {canGoNext && <button type="button" className="btn-secondary" disabled={loading} onClick={() => setPage((current) => current + 1)}>Next</button>}
          </div>
        </div>
      </div>

      <Modal
        isOpen={showModal}
        onClose={() => !saving && setShowModal(false)}
        title={editing ? 'Update Membership' : 'Create Staff Account'}
        footer={
          <>
            <button type="button" className="btn-secondary" disabled={saving} onClick={() => setShowModal(false)}>Cancel</button>
            <button className="btn-primary" form="user-form" type="submit" disabled={saving}>{saving ? 'Saving…' : editing ? 'Save Membership' : 'Create User'}</button>
          </>
        }
      >
        <form id="user-form" onSubmit={handleSubmit(onSubmit)}>
          <div style={{ display: 'grid', gap: 14 }}>
            <div>
              <label className="form-label">Full name *</label>
              <input className="form-input" autoComplete="name" {...register('fullName', { required: 'Full name is required' })} />
              {errors.fullName && <small style={{ color: '#b91c1c' }}>{errors.fullName.message}</small>}
            </div>
            <div>
              <label className="form-label">Email *</label>
              <input type="email" className="form-input" autoComplete="email" disabled={!!editing} {...register('email', { required: 'Email is required' })} />
              {errors.email && <small style={{ color: '#b91c1c' }}>{errors.email.message}</small>}
            </div>
            {!editing && (
              <div>
                <label className="form-label">Temporary password *</label>
                <input type="password" className="form-input" autoComplete="new-password" {...register('temporaryPassword', { required: 'A temporary password is required', minLength: { value: 8, message: 'Use at least 8 characters' } })} />
                <small style={{ color: '#64748b' }}>The staff member must change this password before using organization features.</small>
                {errors.temporaryPassword && <small style={{ display: 'block', color: '#b91c1c' }}>{errors.temporaryPassword.message}</small>}
              </div>
            )}
            <div>
              <label className="form-label">Operational role *</label>
              <select className="form-input" {...register('roleId', { required: 'Select a role' })}>
                <option value="">Select role</option>
                {assignableRoles.map((role) => <option key={role.id} value={role.id}>{role.name}</option>)}
              </select>
              {errors.roleId && <small style={{ color: '#b91c1c' }}>{errors.roleId.message}</small>}
            </div>
            {editing && (
              <div>
                <label className="form-label">Membership status *</label>
                <select className="form-input" {...register('status', { required: 'Select a membership status' })}>
                  {membershipStatuses.map((value) => <option key={value} value={value}>{value}</option>)}
                </select>
                {errors.status && <small style={{ color: '#b91c1c' }}>{errors.status.message}</small>}
              </div>
            )}
          </div>
        </form>
      </Modal>
    </DashboardLayout>
  );
}
