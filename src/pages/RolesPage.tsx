import React, { useCallback, useEffect, useState } from 'react';
import { Edit2, Plus, Shield, Trash2, X } from 'lucide-react';
import { useFieldArray, useForm } from 'react-hook-form';
import { toast } from 'react-toastify';
import DashboardLayout from '../components/DashboardLayout';
import DataTable from '../components/DataTable';
import Modal from '../components/Modal';
import ConfirmModal from '../components/ConfirmModal';
import api from '../lib/api';
import { Role } from '../types';

interface RoleForm {
  name: string;
  description: string;
  duties: { value: string }[];
  permissions: string[];
}

interface PermissionOption {
  value: string;
  label: string;
  description?: string;
}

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
  if (Array.isArray(value.roles)) return value.roles as T[];
  if (Array.isArray(value.items)) return value.items as T[];
  if (Array.isArray(value.data)) return value.data as T[];
  return [];
}

function getString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function normalizeRole(input: Role): Role {
  return {
    ...input,
    duties: Array.isArray(input.duties) ? input.duties.map(getString).filter(Boolean) : [],
    permissions: Array.isArray(input.permissions)
      ? input.permissions.map((permission) => {
          if (typeof permission === 'string') return permission;
          if (!permission || typeof permission !== 'object') return '';
          const item = permission as unknown as Record<string, unknown>;
          return getString(item.key ?? item.code ?? item.name ?? item.id);
        }).filter(Boolean)
      : [],
  };
}

function normalizePermissions(input: unknown): PermissionOption[] {
  if (!Array.isArray(input)) return [];
  return input.flatMap((permission): PermissionOption[] => {
    if (typeof permission === 'string' && permission) return [{ value: permission, label: permission }];
    if (!permission || typeof permission !== 'object') return [];
    const item = permission as Record<string, unknown>;
    const value = getString(item.key ?? item.code ?? item.permission ?? item.id ?? item.name);
    if (!value) return [];
    return [{
      value,
      label: getString(item.label ?? item.title ?? item.name) || value,
      description: getString(item.description) || undefined,
    }];
  });
}

function getErrorMessage(error: unknown, fallback: string): string {
  if (!error || typeof error !== 'object') return fallback;
  const response = (error as { response?: { data?: { message?: string; errors?: { field?: string; message?: string }[] } } }).response?.data;
  if (Array.isArray(response?.errors) && response.errors.length > 0) {
    return response.errors.map((item) => item.field ? `${item.field}: ${item.message}` : item.message).join('; ');
  }
  return response?.message ?? (error as { message?: string }).message ?? fallback;
}

export default function RolesPage() {
  const [roles, setRoles] = useState<Role[]>([]);
  const [permissionCatalog, setPermissionCatalog] = useState<PermissionOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingRole, setEditingRole] = useState<Role | null>(null);
  const [roleToDelete, setRoleToDelete] = useState<Role | null>(null);
  const [deletingRole, setDeletingRole] = useState(false);
  const { register, control, handleSubmit, reset, watch, formState: { errors } } = useForm<RoleForm>({
    defaultValues: { name: '', description: '', duties: [{ value: '' }], permissions: [] },
  });
  const { fields, append, remove } = useFieldArray({ control, name: 'duties' });
  const selectedPermissions = watch('permissions') ?? [];

  const fetchRoles = useCallback(async () => {
    setLoading(true);
    try {
      const { data: response } = await api.get('/roles');
      const payload = getPayload(response);
      const currentRoles = getRows<Role>(payload).map(normalizeRole);
      const body = payload && typeof payload === 'object' ? payload as Record<string, unknown> : {};
      const outerData = response && typeof response === 'object'
        ? (response as Record<string, unknown>).data as Record<string, unknown> | undefined
        : undefined;
      const explicitCatalog = normalizePermissions(
        body.permissionCatalog ?? body.availablePermissions ?? body.permissions
          ?? outerData?.permissionCatalog ?? outerData?.availablePermissions,
      );
      const rolePermissions: PermissionOption[] = currentRoles.flatMap((role) => role.permissions.map((permission) => ({ value: permission, label: permission })));
      const catalog = new Map<string, PermissionOption>();
      [...rolePermissions, ...explicitCatalog].forEach((permission) => {
        if (!catalog.has(permission.value) || permission.description) catalog.set(permission.value, permission);
      });
      setRoles(currentRoles);
      setPermissionCatalog(Array.from(catalog.values()).sort((a, b) => a.label.localeCompare(b.label)));
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, 'Failed to load roles and permissions'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchRoles(); }, [fetchRoles]);

  const openCreate = () => {
    setEditingRole(null);
    reset({ name: '', description: '', duties: [{ value: '' }], permissions: [] });
    setModalOpen(true);
  };

  const openEdit = (role: Role) => {
    if (role.isCustom !== true) return;
    setEditingRole(role);
    reset({
      name: role.name,
      description: role.description ?? '',
      duties: role.duties?.length ? role.duties.map((value) => ({ value })) : [{ value: '' }],
      permissions: role.permissions ?? [],
    });
    setModalOpen(true);
  };

  const onSubmit = async (form: RoleForm) => {
    const duties = form.duties.map((duty) => duty.value.trim()).filter(Boolean);
    if (duties.length === 0) {
      toast.error('Add at least one duty for this role');
      return;
    }
    const payload = {
      name: form.name.trim(),
      description: form.description.trim(),
      duties,
      permissions: form.permissions ?? [],
    };
    setSaving(true);
    try {
      if (editingRole) {
        await api.patch(`/roles/${editingRole.id}`, payload);
        toast.success('Custom role updated');
      } else {
        await api.post('/roles', payload);
        toast.success('Custom role created');
      }
      setModalOpen(false);
      await fetchRoles();
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, 'Failed to save role'));
    } finally {
      setSaving(false);
    }
  };

  const confirmDeleteRole = async () => {
    if (!roleToDelete) return;
    setDeletingRole(true);
    try {
      await api.delete(`/roles/${roleToDelete.id}`);
      toast.success('Custom role deleted');
      setRoleToDelete(null);
      await fetchRoles();
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, 'Failed to delete custom role'));
    } finally {
      setDeletingRole(false);
    }
  };

  const columns = [
    {
      header: 'Role',
      accessor: (role: Role) => (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
          <Shield size={16} color="#193849" />
          <span>{role.name}</span>
          <span className={`badge ${role.isCustom ? 'badge-info' : 'badge-gray'}`}>{role.isCustom ? 'Custom' : 'System'}</span>
        </div>
      ),
    },
    { header: 'Description', accessor: (role: Role) => role.description || '—' },
    {
      header: 'Duties',
      accessor: (role: Role) => role.duties?.length ? role.duties.join('; ') : '—',
    },
    {
      header: 'Permissions',
      accessor: (role: Role) => (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
          {role.permissions.length
            ? role.permissions.map((permission) => <span key={permission} className="badge badge-info">{permission}</span>)
            : <span className="badge badge-gray">No permissions</span>}
        </div>
      ),
    },
    {
      header: 'Actions',
      accessor: (role: Role) => role.isCustom === true ? (
        <div style={{ display: 'flex', gap: 6 }}>
          <button type="button" className="btn-primary btn-sm" onClick={() => openEdit(role)}><Edit2 size={13} /> Edit</button>
          <button type="button" className="btn-danger btn-sm" aria-label={`Delete ${role.name}`} onClick={() => setRoleToDelete(role)}><Trash2 size={13} /></button>
        </div>
      ) : <span style={{ color: '#64748b', fontSize: 12 }}>Protected</span>,
    },
  ];

  return (
    <DashboardLayout title="Role Permissions">
      <div className="page-header">
        <div>
          <h1 className="page-title">Roles &amp; Permissions</h1>
          <p className="page-subtitle">Review operational duties and permission sets, and manage custom roles.</p>
        </div>
        <button type="button" className="btn-primary" onClick={openCreate}><Plus size={16} /> Create Custom Role</button>
      </div>

      <div className="card">
        <DataTable columns={columns} data={roles} loading={loading} emptyMessage="No roles are available for this organization." />
      </div>

      <Modal
        isOpen={modalOpen}
        onClose={() => !saving && setModalOpen(false)}
        title={editingRole ? 'Edit Custom Role' : 'Create Custom Role'}
        size="lg"
        footer={
          <>
            <button type="button" className="btn-secondary" disabled={saving} onClick={() => setModalOpen(false)}>Cancel</button>
            <button className="btn-primary" form="role-form" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save Role'}</button>
          </>
        }
      >
        <form id="role-form" onSubmit={handleSubmit(onSubmit)}>
          <div style={{ display: 'grid', gap: 14 }}>
            <div>
              <label className="form-label">Role name *</label>
              <input className="form-input" placeholder="e.g. Inventory Auditor" {...register('name', { required: 'Role name is required' })} />
              {errors.name && <small style={{ color: '#b91c1c' }}>{errors.name.message}</small>}
            </div>
            <div>
              <label className="form-label">Description</label>
              <textarea className="form-input" rows={2} placeholder="Summarize this role's scope." {...register('description')} />
            </div>
            <div>
              <label className="form-label">Duties *</label>
              <div style={{ display: 'grid', gap: 8 }}>
                {fields.map((field, index) => (
                  <div key={field.id} style={{ display: 'flex', gap: 8 }}>
                    <input className="form-input" aria-label={`Duty ${index + 1}`} placeholder="Describe an operational duty" {...register(`duties.${index}.value`)} />
                    <button type="button" className="btn-secondary" aria-label={`Remove duty ${index + 1}`} disabled={fields.length === 1} onClick={() => remove(index)}><X size={15} /></button>
                  </div>
                ))}
                <button type="button" className="btn-secondary" style={{ justifySelf: 'start' }} onClick={() => append({ value: '' })}><Plus size={14} /> Add duty</button>
              </div>
            </div>
            <div>
              <label className="form-label">Permissions</label>
              {permissionCatalog.length > 0 ? (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: 8, maxHeight: 260, overflowY: 'auto', padding: 12, border: '1px solid #e2e8f0', borderRadius: 8 }}>
                  {permissionCatalog.map((permission) => (
                    <label key={permission.value} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 13, cursor: 'pointer' }}>
                      <input type="checkbox" value={permission.value} {...register('permissions')} />
                      <span>
                        <strong>{permission.label}</strong>
                        {permission.description && <span style={{ display: 'block', color: '#64748b' }}>{permission.description}</span>}
                      </span>
                    </label>
                  ))}
                </div>
              ) : (
                <p style={{ color: '#64748b', fontSize: 13, margin: 0 }}>The API did not return a permission catalog. Existing role permissions are unavailable for selection.</p>
              )}
              {selectedPermissions.length > 0 && <small style={{ color: '#64748b' }}>{selectedPermissions.length} permission{selectedPermissions.length === 1 ? '' : 's'} selected</small>}
            </div>
          </div>
        </form>
      </Modal>

      <ConfirmModal
        isOpen={!!roleToDelete}
        onClose={() => !deletingRole && setRoleToDelete(null)}
        onConfirm={confirmDeleteRole}
        title="Delete Custom Role"
        message="Only unassigned custom roles can be deleted. Built-in roles are protected."
        itemName={roleToDelete?.name}
        confirmLabel="Delete Role"
        cancelLabel="Cancel"
        loading={deletingRole}
        danger
      />
    </DashboardLayout>
  );
}
