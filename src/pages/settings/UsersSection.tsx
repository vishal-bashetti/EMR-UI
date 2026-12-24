import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'react-toastify'
import SignatureCanvas from 'react-signature-canvas'
import { useCreateUser, useDeleteUser, useMe, useRoles, useUpdateUser, useUpdateUserTabs, useUploadSignature, useUsers } from '../../hooks/useUsers'
import { Icons } from '../../components/Icons'
import { Empty, Field, Loading, LoadError, Notice, Sheet } from '../../components/ui'
import { cn } from '../../utils/cn'
import { ConfirmModal, FormModal } from './parts'
import type { User } from '../../types'

/** The ids the menu checks. "dashboard" is the page the menu calls Today. */
const MENU_PAGES = [
  { id: 'dashboard', label: 'Today' },
  { id: 'patients', label: 'Patients' },
  { id: 'appointments', label: 'Appointments' },
  { id: 'visits/new', label: 'Consultations' },
  { id: 'billing', label: 'Billing' },
  { id: 'labs', label: 'Labs' },
  { id: 'pharmacy', label: 'Pharmacy' },
  { id: 'messages', label: 'Messages' },
  { id: 'reports', label: 'Reports' },
  { id: 'settings', label: 'Settings' },
]

const signs = (user: User) => ['doctor', 'lab'].some(kind => user.role?.name?.toLowerCase().includes(kind))
const roleId = (value: string) => value ? Number(value) : null

function UserModal({ user, onClose }: { user?: User; onClose: () => void }) {
  const { t } = useTranslation()
  const roles = useRoles()
  const createUser = useCreateUser()
  const updateUser = useUpdateUser()
  const [form, setForm] = useState({ username: user?.username ?? '', email: user?.email || '', password: '', role_id: user?.role_id ? String(user.role_id) : '' })
  const set = (key: keyof typeof form) => (event: { target: { value: string } }) => setForm(current => ({ ...current, [key]: event.target.value }))
  const options = roles.data ?? (user?.role ? [user.role] : [])

  const save = () => user
    ? updateUser.mutateAsync({ id: user.id, data: { ...form, role_id: roleId(form.role_id), is_active: user.is_active } })
    : createUser.mutateAsync({ ...form, role_id: roleId(form.role_id), is_active: true })

  return (
    <FormModal title={user ? `Edit ${user.username}` : t('settings.addUser')} onClose={onClose} onSave={save}
      save={user ? 'Save user' : t('settings.addUser')} done={user ? 'User saved' : 'User added. Choose their menu pages next.'} failed="Could not save the user.">
      <Field label={t('settings.username')} required hint="The name they sign in with."><input data-autofocus className="input" autoComplete="off" value={form.username} onChange={set('username')} /></Field>
      <Field label={t('settings.email')} required><input type="email" className="input" autoComplete="off" value={form.email} onChange={set('email')} /></Field>
      <Field label={t('settings.password')} required={!user} hint={user ? 'Leave empty to keep the current one. A new password signs them out everywhere.' : undefined}>
        <input type="password" className="input" autoComplete="new-password" value={form.password} onChange={set('password')} />
      </Field>
      <Field label={t('settings.role')} hint="Decides what they can see and change." error={roles.isError ? 'Could not load the roles, so the role cannot be changed now.' : undefined}>
        <select className="input" disabled={!roles.data} value={form.role_id} onChange={set('role_id')}>
          <option value="">{t('settings.noRole')}</option>
          {options.map(role => <option key={role.id} value={role.id}>{role.name}</option>)}
        </select>
      </Field>
    </FormModal>
  )
}

function MenuPagesModal({ user, onClose }: { user: User; onClose: () => void }) {
  const updateTabs = useUpdateUserTabs()
  const [pages, setPages] = useState<string[]>(user.visible_tabs || [])
  return (
    <FormModal title={`Menu pages for ${user.username}`} sub="A ticked page shows in their menu if their role allows it too." onClose={onClose}
      onSave={() => updateTabs.mutateAsync({ id: user.id, tabs: pages })} save="Save menu pages" failed="Could not save the menu pages.">
      <div className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
        {MENU_PAGES.map(page => (
          <label key={page.id} className="check py-2">
            <input type="checkbox" checked={pages.includes(page.id)} onChange={event => setPages(current => event.target.checked ? [...current, page.id] : current.filter(id => id !== page.id))} />
            {page.label}
          </label>
        ))}
      </div>
      {pages.length === 0 && <Notice tone="warn">With nothing ticked, their menu is empty.</Notice>}
    </FormModal>
  )
}

function SignatureModal({ user, onClose }: { user: User; onClose: () => void }) {
  const upload = useUploadSignature()
  const canvas = useRef<SignatureCanvas>(null)
  const [drawn, setDrawn] = useState(false)
  // Narrower on a small phone. Fixed while open, because resizing wipes the drawing.
  const [width] = useState(() => Math.min(350, window.innerWidth - 40))

  const save = async () => {
    const drawing = canvas.current?.getCanvas().toDataURL('image/png')
    if (!drawing) return
    const blob = await (await fetch(drawing)).blob()
    await upload.mutateAsync({ id: user.id, file: new File([blob], `signature_${user.id}.png`, { type: 'image/png' }) })
  }

  return (
    <FormModal title={`Signature of ${user.username}`} sub={user.signature_path ? 'The new drawing replaces the one on file.' : 'Printed on their documents.'} size="sm" onClose={onClose}
      onSave={save} save="Save signature" disabled={!drawn} failed="Could not save the signature.">
      <div className="grid justify-items-center gap-2">
        {/* White in both themes: the pen is black and it ends up on paper. */}
        <div className="overflow-hidden rounded-md border border-line-strong bg-white">
          <SignatureCanvas ref={canvas} penColor="black" clearOnResize={false} onEnd={() => setDrawn(true)}
            canvasProps={{ width, height: 150, className: 'block cursor-crosshair touch-none', 'aria-label': 'Draw the signature here' }} />
        </div>
        <div className="flex items-center gap-2 text-mute">
          Draw inside the box.
          <button type="button" className="btn btn-quiet btn-sm" disabled={!drawn} onClick={() => { canvas.current?.clear(); setDrawn(false) }}>Clear</button>
        </div>
      </div>
    </FormModal>
  )
}

type Dialog = { kind: 'add' } | { kind: 'edit' | 'pages' | 'signature' | 'deactivate'; user: User }

export default function UsersSection() {
  const { t } = useTranslation()
  const { data: me } = useMe()
  const users = useUsers()
  const updateUser = useUpdateUser()
  const deleteUser = useDeleteUser()
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const close = () => setDialog(null)
  const rows = [...users.data ?? []].sort((a, b) => Number(b.is_active) - Number(a.is_active) || a.username.localeCompare(b.username))

  // Without an admin nobody could open Settings to let anyone back in.
  const admins = rows.filter(user => user.is_active && user.role?.name === 'Admin')
  const isLastAdmin = (user: User) => admins.length === 1 && admins[0].id === user.id

  const activate = (user: User) => updateUser.mutate(
    { id: user.id, data: { username: user.username, email: user.email || '', password: '', role_id: user.role_id, is_active: true } },
    { onSuccess: () => toast.success(`${user.username} can sign in again`) },
  )

  const menuPages = (user: User) => {
    if (user.role?.name === 'Admin') return <span className="text-mute">Every page</span>
    const count = MENU_PAGES.filter(page => user.visible_tabs?.includes(page.id)).length
    const text = !user.visible_tabs ? 'Set by role' : count ? `${count} of ${MENU_PAGES.length}` : 'None chosen'
    return <>
      <span className={cn('mr-2', user.visible_tabs && !count && 'text-warn')}>{text}</span>
      <button type="button" className="link" aria-label={`Choose menu pages for ${user.username}`} onClick={() => setDialog({ kind: 'pages', user })}>{count ? 'Change' : 'Choose'}</button>
    </>
  }
  const signature = (user: User) => signs(user) ? <>
    <span className={cn('mr-2', !user.signature_path && 'text-warn')}>{user.signature_path ? 'On file' : 'Missing'}</span>
    <button type="button" className="link" aria-label={`${user.signature_path ? 'Replace' : 'Add'} the signature of ${user.username}`} onClick={() => setDialog({ kind: 'signature', user })}>{user.signature_path ? 'Replace' : 'Add'}</button>
  </> : <span className="text-mute">–</span>

  return (
    <Sheet title={users.data ? t('settings.usersCount', { count: users.data.length }) : t('settings.tabUsers')} sub="Who can sign in, what role they have and which pages their menu shows."
      actions={<button type="button" className="btn btn-primary" onClick={() => setDialog({ kind: 'add' })}>{Icons.plus}{t('settings.addUser')}</button>}>
      {users.isPending ? <Loading rows={5} label="Loading users…" />
        : users.isError ? <LoadError what="the users" onRetry={() => void users.refetch()} />
        : rows.length === 0 ? <Empty title="No users yet" sub="Add the people who work here so they can sign in." />
        : (
          <table className="data-table is-cards">
            <thead><tr><th>{t('settings.username')}</th><th>{t('settings.role')}</th><th>Menu pages</th><th>Signature</th><th>{t('settings.colStatus')}</th><th><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>
              {rows.map(user => (
                <tr key={user.id} className={cn(!user.is_active && 'text-mute')}>
                  <td><span className="font-semibold">{user.username}</span><span className="block text-sm break-all text-mute">{user.email}</span></td>
                  <td>{user.role?.name ?? <span className="text-warn">{t('settings.noRole')}</span>}</td>
                  <td data-label="Menu pages:">{menuPages(user)}</td>
                  <td data-label="Signature:" className={cn(!signs(user) && 'card-hide')}>{signature(user)}</td>
                  <td>{user.is_active ? t('common.active') : <span className="tag">{t('common.inactive')}</span>}</td>
                  <td className="card-side max-md:![grid-row:1/span_4]">
                    <span className="flex justify-end gap-1.5 max-md:flex-col">
                      <button type="button" className="btn btn-sm" aria-label={`Edit ${user.username}`} onClick={() => setDialog({ kind: 'edit', user })}>{t('common.edit', 'Edit')}</button>
                      {isLastAdmin(user) ? null : user.is_active
                        ? <button type="button" className="btn btn-danger btn-sm" aria-label={`Deactivate ${user.username}`} onClick={() => setDialog({ kind: 'deactivate', user })}>{t('settings.deactivate')}</button>
                        : <button type="button" className="btn btn-sm" aria-label={`Activate ${user.username}`} disabled={updateUser.isPending} onClick={() => activate(user)}>{t('settings.activate')}</button>}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

      {dialog?.kind === 'add' && <UserModal onClose={close} />}
      {dialog?.kind === 'edit' && <UserModal user={dialog.user} onClose={close} />}
      {dialog?.kind === 'pages' && <MenuPagesModal user={dialog.user} onClose={close} />}
      {dialog?.kind === 'signature' && <SignatureModal user={dialog.user} onClose={close} />}
      {dialog?.kind === 'deactivate' && (
        <ConfirmModal title={`Deactivate ${dialog.user.username}?`} save={t('settings.deactivate')} onClose={close}
          onSave={() => deleteUser.mutateAsync(dialog.user.id)} failed={`Could not deactivate ${dialog.user.username}.`}>
          {dialog.user.id === me?.id && <Notice tone="warn">This is your own account. You will be signed out.</Notice>}
          <p>They are signed out and cannot sign in until you activate them again. What they wrote stays in the records.</p>
        </ConfirmModal>
      )}
    </Sheet>
  )
}
