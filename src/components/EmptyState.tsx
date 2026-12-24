import type { ReactNode } from 'react'
import { Empty } from './ui'

export function EmptyState({ title, sub }: { icon?: ReactNode; title: string; sub?: string }) {
  return <Empty title={title} sub={sub} />
}
