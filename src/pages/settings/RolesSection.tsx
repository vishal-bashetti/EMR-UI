import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useCreatePermission, useCreateRole, useDeleteRole, usePermissions, useRoles, useUpdateRole, useUsers } from '../../hooks/useUsers'
import { Icons } from '../../components/Icons'
import { Empty, Field, Loading, LoadError, Notice, Sheet } from '../../components/ui'
import { plural } from '../../utils/format'
import { ConfirmModal, FormModal, NotLoaded } from './parts'
import { counted } from './helpers'
import { groupPermissions, permissionText, roleSummary } from './permissions'
import type { Role } from '../../types'

/** The app looks these two roles up by their exact name. */
const FIXED_NAMES: Record<string, string> = {
  Admin: 'Full access depends on a role named exactly "Admin". Without it, admins lose that access.',
  Doctor: 'Doctors are found by the role name "Doctor". Without it, they no longer appear when booking.',
}

const effectOfDeleting = (people?: number) =>
  people === 0 ? 'Nobody has this role now.'
    : `${people === undefined ? 'Anyone with this role loses' : plural(people, 'person has this role and loses', 'people have this role and lose')} what it allows until you give them another one.`

function RoleModal({ role, onClose }: { role?: Role; onClose: () => void }) {
  const { t } = useTranslation()
  const permissions = usePermissions()
  const createRole = useCreateRole()
  const updateRole = useUpdateRole()
  const [form, setForm] = useState({ name: role?.name ?? '', permission_ids: role?.permissions.map(permission => permission.id) ?? [] })
  const toggle = (id: number) => setForm(current => ({
    ...current,
    permission_ids: current.permission_ids.includes(id) ? current.permission_ids.filter(item => item !== id) : [...current.permission_ids, id],
  }))

  return (
    <FormModal title={role ? `Edit role ${role.name}` : t('settings.addRole')} size="lg" onClose={onClose}
      onSave={() => role ? updateRole.mutateAsync({ id: role.id, data: form }) : createRole.mutateAsync(form)}
      save={role ? t('settings.updateRoleBtn') : t('settings.createRoleBtn')} done={role ? 'Role updated' : 'Role created'} failed="Could not save the role.">
      <Field label="Role name" required><input data-autofocus className="input" value={form.name} placeholder={t('settings.roleNamePlaceholder')} onChange={event => setForm(current => ({ ...current, name: event.target.value }))} /></Field>
      {role && FIXED_NAMES[role.name] && form.name !== role.name && <Notice tone="warn">{FIXED_NAMES[role.name]}</Notice>}
      {role?.name === 'Admin' && <Notice>An Admin can always do everything. The ticks below change nothing for this role.</Notice>}
      <div>
        <h3>{t('settings.permissions')}</h3>
        {permissions.isPending ? <Loading rows={10} label="Loading permissions…" className="px-0" />
          : !permissions.data ? <LoadError what="the permissions" onRetry={() => void permissions.refetch()} className="mx-0 mt-2 mb-0" />
          : permissions.data.length === 0 ? <p className="mt-1 text-mute">{t('settings.noPermissions')}</p>
          : <div className="mt-1 divide-y divide-line">
            {groupPermissions(permissions.data).map(({ subject, items }) => (
              <div key={subject} role="group" aria-label={subject} className="grid gap-x-4 py-2 sm:grid-cols-[150px_minmax(0,1fr)]">
                <p className="py-1.5 text-base font-semibold">{subject}</p>
                <div>
                  {items.map(item => (
                    <label key={item.id} className="check !flex py-1.5">
                      <input type="checkbox" checked={form.permission_ids.includes(item.id)} onChange={() => toggle(item.id)} />
                      <span>{permissionText(item)} <span className="text-sm text-mute">{item.name}</span></span>
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </div>}
      </div>
    </FormModal>
  )
}

function PermissionModal({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation()
  const createPermission = useCreatePermission()
  const [form, setForm] = useState({ name: '', description: '' })
  return (
    <FormModal title="Add permission" sub="It only has an effect if the app already checks for this exact name, for example manage_settings." onClose={onClose}
      onSave={() => createPermission.mutateAsync(form)} save="Add permission" done="Permission added" failed="Could not add the permission.">
      <Field label="Name" required><input data-autofocus className="input" value={form.name} placeholder={t('settings.permNamePlaceholder')} onChange={event => setForm(current => ({ ...current, name: event.target.value }))} /></Field>
      <Field label="What it allows"><input className="input" value={form.description} placeholder={t('settings.permDescPlaceholder')} onChange={event => setForm(current => ({ ...current, description: event.target.value }))} /></Field>
    </FormModal>
  )
}

export default function RolesSection() {
  const { t } = useTranslation()
  const roles = useRoles()
  const permissions = usePermissions()
  const users = useUsers()
  const deleteRole = useDeleteRole()
  const [editing, setEditing] = useState<Role | 'new' | null>(null)
  const [deleting, setDeleting] = useState<Role | null>(null)
  const [addingPermission, setAddingPermission] = useState(false)
  const holders = (role: Role) => users.data?.filter(user => user.role_id === role.id).length

  return (
    <div className="grid gap-4">
      <Sheet title={counted(t('settings.rolesCount', { count: roles.data?.length ?? 0 }), !!roles.data)} sub="Each person has one role. It decides what they can see and change."
        actions={<button type="button" className="btn btn-primary" onClick={() => setEditing('new')}>{Icons.plus}{t('settings.addRole')}</button>}>
        {!roles.data ? <NotLoaded query={roles} what="the roles" rows={4} />
          : roles.data.length === 0 ? <Empty title={t('settings.noRoles')} sub="Without a role, a person can sign in but not open anything." />
          : (
            <table className="data-table is-cards">
              <thead><tr><th>{t('settings.role')}</th><th className="w-full">Can do</th><th className="!text-right">People</th><th><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>
                {roles.data.map(role => (
                  <tr key={role.id}>
                    <td className="font-semibold">{role.name}</td>
                    <td>
                      {role.name === 'Admin' ? 'Everything' : role.permissions.length === 0 ? <span className="text-warn">{t('settings.noPermissionsAssigned')}</span> : (
                        <ul className="flex flex-wrap gap-x-5 gap-y-1">
                          {roleSummary(role.permissions).map(({ subject, actions }) => <li key={subject}><span className="font-medium">{subject}:</span> <span className="text-mute">{actions}</span></li>)}
                        </ul>
                      )}
                    </td>
                    <td className="num" data-label="People:">{holders(role) ?? (users.isPending ? <span aria-hidden="true" className="skeleton ml-auto h-3.5 w-4" /> : '–')}</td>
                    <td className="card-side">
                      <span className="flex justify-end gap-1.5 max-md:flex-col">
                        <button type="button" className="btn btn-sm" aria-label={`Edit role ${role.name}`} onClick={() => setEditing(role)}>{Icons.edit}{t('common.edit')}</button>
                        {/* Without the Admin role nobody could open Settings to put it back. */}
                        {role.name !== 'Admin' && <button type="button" className="btn btn-danger btn-sm" aria-label={`Delete role ${role.name}`} onClick={() => setDeleting(role)}>{Icons.trash}{t('common.delete')}</button>}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
      </Sheet>

      {/* Comes after the roles, so it does not slide down when they arrive. */}
      {!roles.isPending && <Sheet title={counted(t('settings.permissionsCount', { count: permissions.data?.length ?? 0 }), !!permissions.data)} sub="The single rights a role is made of."
        actions={<button type="button" className="btn" onClick={() => setAddingPermission(true)}>{Icons.plus}Add permission</button>}>
        {!permissions.data ? <NotLoaded query={permissions} what="the permissions" rows={6} />
          : permissions.data.length === 0 ? <Empty title={t('settings.noPermissions')} />
          : (
            <table className="data-table">
              <thead><tr><th>Allows</th><th className="max-md:hidden">Name in the app</th><th>Roles</th></tr></thead>
              <tbody>
                {groupPermissions(permissions.data).flatMap(group => group.items).map(permission => (
                  <tr key={permission.id}>
                    <td>{permissionText(permission)}<span className="block text-sm break-all text-mute md:hidden">{permission.name}</span></td>
                    <td className="text-mute max-md:hidden">{permission.name}</td>
                    <td>{roles.data ? roles.data.filter(role => role.name === 'Admin' || role.permissions.some(item => item.id === permission.id)).map(role => role.name).join(', ') || <span className="text-mute">None</span> : '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
      </Sheet>}

      {editing && <RoleModal role={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
      {addingPermission && <PermissionModal onClose={() => setAddingPermission(false)} />}
      {deleting && (
        <ConfirmModal icon={Icons.trash} title={`Delete the role ${deleting.name}?`} save="Delete role" done="Role deleted" onClose={() => setDeleting(null)}
          onSave={() => deleteRole.mutateAsync(deleting.id)} failed="Could not delete the role.">
          {FIXED_NAMES[deleting.name] && <Notice tone="warn">{FIXED_NAMES[deleting.name]}</Notice>}
          <p>{effectOfDeleting(holders(deleting))} This cannot be undone.</p>
        </ConfirmModal>
      )}
    </div>
  )
}
