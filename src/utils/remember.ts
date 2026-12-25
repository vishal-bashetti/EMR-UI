/* What the frame of the app needs, kept for this browser tab: a reload then draws the menu at once.
   Only for who is signed in and the clinic's name. Never for anything about a patient. */

const nameOf = (key: string) => `emr-${key}`

/** The person the sign-in token belongs to. */
const signedIn = (): unknown => {
  try { return JSON.parse(atob(localStorage.getItem('access_token')!.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).sub } catch { return undefined }
}

export function remember<T>(key: 'me' | 'clinic', data: T): T {
  try { sessionStorage.setItem(nameOf(key), JSON.stringify({ owner: signedIn(), data })) } catch { /* private window or full */ }
  return data
}

/** Nothing when someone else has signed in since. */
export function remembered<T>(key: 'me' | 'clinic'): T | undefined {
  try {
    const kept = JSON.parse(sessionStorage.getItem(nameOf(key)) ?? 'null') as { owner?: unknown; data: T } | null
    return kept?.owner !== undefined && kept.owner === signedIn() ? kept.data : undefined
  } catch { return undefined }
}

export function forget() {
  try { for (const key of ['me', 'clinic'] as const) sessionStorage.removeItem(nameOf(key)) } catch { /* private window */ }
}
