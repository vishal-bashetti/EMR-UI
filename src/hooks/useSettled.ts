import { useEffect, useState } from 'react'

/** The value once it has stopped changing, so the server is not asked at every key. */
export function useSettled<T>(value: T, wait = 300) {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), wait)
    return () => clearTimeout(timer)
  }, [value, wait])
  return settled
}
