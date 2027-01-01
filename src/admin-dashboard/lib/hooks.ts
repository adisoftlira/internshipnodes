import { useCallback, useRef, useState } from 'react'
import useSWR, { useSWRConfig, type SWRConfiguration } from 'swr'
import { toast } from './toast'
import { useSearchParams } from 'react-router-dom'
import { ApiError } from '../api/client'
import { useSession } from '../state/session'

/** Data fetching keyed by the acting administrator so role switches never show stale, unauthorised data. */
export function useApi<T>(key: unknown[] | null, fetcher: () => Promise<T>, opts?: SWRConfiguration<T>) {
  const { admin } = useSession()
  return useSWR<T>(key ? [admin.id, admin.role, ...key] : null, fetcher, {
    keepPreviousData: true,
    revalidateOnFocus: false,
    shouldRetryOnError: (err) => !(err instanceof ApiError && [403, 404, 422].includes(err.status)),
    errorRetryCount: 2,
    ...opts,
  })
}

/**
 * Wraps a mutation: prevents duplicate submissions while in flight, surfaces
 * server errors as toasts, and revalidates every cached query on success.
 */
export function useAction<A extends unknown[], R>(fn: (...args: A) => Promise<R>, opts?: { success?: string | ((r: R) => string); onSuccess?: (r: R) => void }) {
  const [pending, setPending] = useState(false)
  const inflight = useRef(false)
  const { mutate } = useSWRConfig()
  const run = useCallback(
    async (...args: A): Promise<R | undefined> => {
      if (inflight.current) return undefined
      inflight.current = true
      setPending(true)
      try {
        const r = await fn(...args)
        const msg = typeof opts?.success === 'function' ? opts.success(r) : opts?.success
        if (msg) toast.success(msg)
        opts?.onSuccess?.(r)
        await mutate(() => true)
        return r
      } catch (e) {
        const err = e as ApiError
        const title = err.status === 403 ? 'Not permitted' : err.status === 409 ? 'Conflict' : err.status === 429 ? 'Slow down' : err.status === 422 ? 'Check your input' : 'The request could not be completed'
        toast.error(title, { description: err.message })
        if (err.status === 409) await mutate(() => true)
        return undefined
      } finally {
        inflight.current = false
        setPending(false)
      }
    },
    [fn, mutate, opts],
  )
  return { run, pending }
}

/** Table state persisted in the URL so filters survive reloads and can be shared. */
export function useTableState(defaults: { sort?: string; dir?: 'asc' | 'desc'; pageSize?: number } = {}) {
  const [params, setParams] = useSearchParams()
  const page = Math.max(1, Number(params.get('page') ?? 1) || 1)
  const pageSize = [25, 50, 100].includes(Number(params.get('size'))) ? Number(params.get('size')) : (defaults.pageSize ?? 25)
  const sortKey = params.get('sort') ?? defaults.sort
  const dir = (params.get('dir') as 'asc' | 'desc') ?? defaults.dir ?? 'desc'
  const search = params.get('q') ?? ''
  const get = (k: string) => params.get(k) ?? undefined
  const set = useCallback(
    (patch: Record<string, string | number | undefined | null>, resetPage = true) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev)
          for (const [k, v] of Object.entries(patch)) {
            if (v === undefined || v === null || v === '' || v === 'all') next.delete(k)
            else next.set(k, String(v))
          }
          if (resetPage && !('page' in patch)) next.delete('page')
          return next
        },
        { replace: true },
      )
    },
    [setParams],
  )
  return {
    page,
    pageSize,
    sort: sortKey ? { key: sortKey, dir } : undefined,
    search,
    get,
    set,
    params,
  }
}
