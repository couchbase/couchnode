// A search manager option is cluster-wide, so a lease puts it back only if it
// changed it. Custom script queries are off by default (SDK-RFC 52 rev 15).

import {
  HttpExecutor,
  HttpMethod,
  HttpServiceType,
} from '../../../lib/httpexecutor'
import type { LeaseHost } from './host'

/** The values are the option names `PUT /api/managerOptions` accepts. */
export enum SearchOption {
  CustomScriptQueriesEnabled = 'customScriptQueriesEnabled',
}

export class SearchOptionLease {
  private constructor(private restore?: () => Promise<void>) {}

  /** An option that was never set reads as `'false'`. */
  static async acquire(
    host: LeaseHost,
    option: SearchOption,
    value: string
  ): Promise<SearchOptionLease> {
    const http = new HttpExecutor(host.cluster.conn)
    const request = async (method: HttpMethod, path: string, body?: object) => {
      const res = await http.request({
        type: HttpServiceType.Search,
        method,
        path,
        contentType: body ? 'application/json' : undefined,
        body: body ? JSON.stringify(body) : undefined,
        timeout: host.cluster.managementTimeout,
      })
      if (res.statusCode !== 200) {
        throw new Error(
          `${method} ${path} returned HTTP ${res.statusCode}: ${res.body}`
        )
      }
      return res.body.toString()
    }
    const set = async (to: string) => {
      await request(HttpMethod.Put, '/api/managerOptions', { [option]: to })
    }

    const { mgr } = JSON.parse(
      await request(HttpMethod.Get, '/api/manager')
    ) as {
      mgr?: { options?: Record<string, string> }
    }
    if (mgr?.options === undefined) {
      throw new Error('GET /api/manager returned no mgr.options to restore.')
    }
    const previous = mgr.options[option] ?? 'false'
    const lease = new SearchOptionLease(
      previous === value ? undefined : () => set(previous)
    )
    host.registerCleanup(() => lease.release())
    // Sent even when already set: the GET reads one node's copy, which can lag.
    await set(value)
    return lease
  }

  /** Cleared only once the restore lands, so a failed one is retried at close. */
  async release(): Promise<void> {
    await this.restore?.()
    this.restore = undefined
  }
}
