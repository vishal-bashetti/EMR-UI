import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'
import { toast } from 'react-toastify'
import {
  getMe,
  getUsers,
  getDoctors,
  createUser,
  updateUser,
  deleteUser,
  getRoles,
  createRole,
  updateRole,
  deleteRole,
  getPermissions,
  createPermission,
  uploadSignature,
  updateUserTabs,
} from '../api/users'
import { remember, remembered } from '../utils/remember'
import type { User, UserInput, RoleInput } from '../types'

/** Doctors are users too, and are listed on their own when booking. */
const refreshPeople = (client: QueryClient) => Promise.all([client.invalidateQueries({ queryKey: ['users'] }), client.invalidateQueries({ queryKey: ['doctors'] })])

export const useMe = () => useQuery({
  queryKey: ['me'],
  queryFn: () => getMe().then(me => remember('me', me)),
  // After a reload the menu and the page are drawn at once, and checked with the server right away.
  placeholderData: () => remembered<User>('me'),
  staleTime: 5 * 60_000,
})

export const useUsers = (options?: any) => useQuery<User[]>({ queryKey: ['users'], queryFn: getUsers, ...options })

export const useDoctors = () => useQuery<User[]>({ queryKey: ['doctors'], queryFn: getDoctors })

export const useCreateUser = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: createUser,
    onSuccess: () => refreshPeople(qc),
  })
}

export const useUpdateUser = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, data }: { id: number; data: UserInput }) => updateUser(id, data),
    onSuccess: () => refreshPeople(qc),
  })
}

export function useDeleteUser() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: deleteUser,
    onSuccess: () => {
      void refreshPeople(queryClient)
      toast.success('User deactivated successfully')
    },
    onError: (err: any) => {
      toast.error(err.response?.data?.detail || 'Failed to deactivate user')
    },
  })
}

export const useUpdateUserTabs = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, tabs }: { id: number; tabs: string[] }) =>
      updateUserTabs(id, tabs),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['users'] })
      queryClient.invalidateQueries({ queryKey: ['me'] })
      toast.success('User tabs updated successfully')
    },
    onError: (err: any) => {
      toast.error(err.response?.data?.detail || 'Failed to update user tabs')
    },
  })
}

export function useUploadSignature() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, file }: { id: number; file: File }) => uploadSignature(id, file),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['users'] })
      toast.success('Signature uploaded successfully')
    },
    onError: (err: any) => {
      toast.error(err?.response?.data?.detail || err.message || 'Failed to upload signature')
    }
  })
}

export const useRoles = () => useQuery({ queryKey: ['roles'], queryFn: getRoles })

export const useCreateRole = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: createRole,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['roles'] }),
  })
}

export const useUpdateRole = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, data }: { id: number; data: RoleInput }) => updateRole(id, data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['roles'] }),
  })
}

export const useDeleteRole = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: deleteRole,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['roles'] }),
  })
}

export const usePermissions = () => useQuery({ queryKey: ['permissions'], queryFn: getPermissions })

export const useCreatePermission = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: createPermission,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['permissions'] }),
  })
}
