import { isAxiosError } from 'axios'

/** What went wrong, for a dialog that says it itself (requests with `quiet: true`). Adds the server's reason when there is one. */
export const errorText = (error: unknown, failed: string) => {
  // Without an answer nobody knows if it was saved. Money must not be taken twice.
  if (isAxiosError(error) && !error.response) return `${failed} The server did not answer. Check your connection, and check if it was saved before you try again.`
  const detail: unknown = isAxiosError(error) ? error.response?.data?.detail : undefined
  const reason = Array.isArray(detail) ? detail[0]?.msg : detail
  return typeof reason === 'string' && reason ? `${failed} ${reason.replace(/^Value error, /, '')}` : failed
}
