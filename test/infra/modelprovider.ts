// A fake OpenAI-style model provider for Conversational Query, ported from
// FIT's `FakeModelProvider`. It answers every request with `SELECT 1 AS one`
// and allowlists itself with the Query service until closed.

import * as http from 'http'
import * as net from 'net'
import type { AddressInfo } from 'net'

import type { Cluster } from '../../lib/cluster'
import {
  ConversationalModelCredential,
  ConversationalModelOptions,
} from '../../lib/conversationalquerytypes'
import type { ConversationalKeyspace } from '../../lib/conversationalquerytypes'
import type { ClusterConnection } from './env'
import { managementHost } from './env'
import { pollUntil } from './retry'

const MANAGEMENT_PORT = 8091
const ALLOWLIST_PATH = '/settings/querySettings/curlWhitelist'
const HTTP_TIMEOUT_MS = 10_000

/** The statement every completion returns. */
export const FAKE_STATEMENT = 'SELECT 1 AS one'

/** The token usage every completion reports. */
export const FAKE_USAGE = Object.freeze({
  promptTokens: 10,
  completionTokens: 5,
  totalTokens: 15,
})

/** Query nodes pick up an allowlist change slowly. */
const WARM_UP_DEADLINE_MS = 60_000

interface Allowlist {
  all_access: boolean
  allowed_urls?: string[]
  disallowed_urls?: string[]
}

/** A Query node as the cluster configuration names it. */
export interface QueryNode {
  /** `host:port` of the node's management endpoint. */
  readonly hostname: string
  readonly nodeUuid: string
}

export class FakeModelProvider {
  private requests = 0
  private closing: Promise<void> | undefined

  private constructor(
    private readonly server: http.Server,
    private readonly connection: ClusterConnection,
    readonly baseUrl: string
  ) {}

  /**
   * Starts the provider and allowlists it. Close it, normally through
   * `env.registerCleanup`, so the allowlist entry is removed.
   */
  static async start(
    connection: ClusterConnection
  ): Promise<FakeModelProvider> {
    const host = managementHost(connection.connectionString)
    const localAddress = await localAddressTowards(host, MANAGEMENT_PORT)

    const server = http.createServer((req, res) => {
      // Drain the body: the reply never depends on it.
      req.resume()
      req.on('end', () => {
        provider.requests += 1
        res.setHeader('Content-Type', 'application/json')
        res.end(JSON.stringify(completion()))
      })
    })
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, localAddress, () => resolve())
    })
    const port = (server.address() as AddressInfo).port
    const provider = new FakeModelProvider(
      server,
      connection,
      `http://${formatHost(localAddress)}:${port}`
    )

    try {
      await provider.updateAllowlist((urls) => [
        ...urls.filter((u) => u !== provider.baseUrl),
        provider.baseUrl,
      ])
    } catch (err) {
      await closeServer(server)
      throw err
    }
    return provider
  }

  /** The model options that send requests here. */
  get model(): ConversationalModelOptions {
    return {
      provider: 'openai',
      name: 'fake_model',
      endpoint: `${this.baseUrl}/v1/chat/completions`,
      moderation: false,
    }
  }

  /** Any API key works; the provider ignores it. */
  get credential(): ConversationalModelCredential {
    return ConversationalModelCredential.apiKey('fake_key')
  }

  /** How many requests the provider has answered. */
  get requestCount(): number {
    return this.requests
  }

  /**
   * Sends one-shot queries until `count` succeed, so every Query node has
   * picked up the allowlist entry before a test relies on it.
   */
  async warmUp(
    cluster: Cluster,
    keyspace: ConversationalKeyspace,
    count: number,
    signal?: AbortSignal
  ): Promise<void> {
    const cq = cluster.conversationalQuery()
    for (let i = 0; i < count; i++) {
      await pollUntil(
        `conversational query ${i + 1} of ${count} through the fake model provider`,
        async () => {
          await cq.query('warm up', [keyspace], {
            model: this.model,
            credential: this.credential,
            execute: false,
          })
          return true
        },
        {
          deadlineMs: WARM_UP_DEADLINE_MS,
          intervalMs: 1000,
          retryErrors: true,
          signal,
        }
      )
    }
  }

  /**
   * Removes the allowlist entry and stops the server. Idempotent.
   */
  close(): Promise<void> {
    if (!this.closing) {
      this.closing = (async () => {
        try {
          await this.updateAllowlist((urls) =>
            urls.filter((u) => u !== this.baseUrl)
          )
        } finally {
          await closeServer(this.server)
        }
      })()
    }
    return this.closing
  }

  private async updateAllowlist(
    change: (urls: string[]) => string[]
  ): Promise<void> {
    const current = await management<Allowlist>(this.connection, 'GET')
    const next: Allowlist = {
      ...current,
      allowed_urls: change(current.allowed_urls ?? []),
    }
    await management(this.connection, 'POST', next)
  }
}

/**
 * The Query nodes in the cluster configuration, with their node UUIDs: what
 * the SDK routes chat requests by.
 */
export async function queryNodes(
  connection: ClusterConnection
): Promise<QueryNode[]> {
  const body = await managementGet<{
    nodes?: { hostname?: string; nodeUUID?: string; services?: string[] }[]
  }>(connection, '/pools/default')
  const nodes: QueryNode[] = []
  for (const node of body.nodes ?? []) {
    if (node.hostname && node.nodeUUID && node.services?.includes('n1ql')) {
      nodes.push({ hostname: node.hostname, nodeUuid: node.nodeUUID })
    }
  }
  return nodes
}

function completion(): Record<string, unknown> {
  return {
    id: 'chatcmpl-fake',
    object: 'chat.completion',
    created: Math.floor(Date.now() / 1000),
    model: 'fake_model',
    choices: [
      {
        index: 0,
        message: {
          role: 'assistant',
          content: '```sql\n' + FAKE_STATEMENT + '\n```',
        },
        finish_reason: 'stop',
      },
    ],
    usage: {
      prompt_tokens: FAKE_USAGE.promptTokens,
      completion_tokens: FAKE_USAGE.completionTokens,
      total_tokens: FAKE_USAGE.totalTokens,
    },
  }
}

/** The local address the OS picks for a connection to `host`. */
function localAddressTowards(host: string, port: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host, port, timeout: HTTP_TIMEOUT_MS })
    socket.once('connect', () => {
      const address = socket.localAddress
      socket.destroy()
      if (address) {
        resolve(address)
      } else {
        reject(new Error(`No local address for the connection to ${host}.`))
      }
    })
    socket.once('timeout', () => {
      socket.destroy()
      reject(new Error(`Timed out connecting to ${host}:${port}.`))
    })
    socket.once('error', reject)
  })
}

function formatHost(address: string): string {
  return address.includes(':') ? `[${address}]` : address
}

function closeServer(server: http.Server): Promise<void> {
  return new Promise((resolve) => {
    server.closeAllConnections()
    server.close(() => resolve())
  })
}

function authHeader(connection: ClusterConnection): string {
  const creds = `${connection.username ?? ''}:${connection.password ?? ''}`
  return 'Basic ' + Buffer.from(creds).toString('base64')
}

/**
 * One management request on a connection of its own (`agent: false`), so no
 * keep-alive socket outlives it and trips the handle-leak check.
 */
function managementRequest<T>(
  connection: ClusterConnection,
  method: 'GET' | 'POST',
  path: string,
  body?: unknown
): Promise<T> {
  const payload = body === undefined ? undefined : JSON.stringify(body)
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: managementHost(connection.connectionString),
        port: MANAGEMENT_PORT,
        path,
        method,
        agent: false,
        timeout: HTTP_TIMEOUT_MS,
        headers: {
          Authorization: authHeader(connection),
          ...(payload !== undefined
            ? {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(payload),
              }
            : {}),
        },
      },
      (res) => {
        let text = ''
        res.setEncoding('utf8')
        res.on('data', (chunk: string) => (text += chunk))
        res.on('end', () => {
          const status = res.statusCode ?? 0
          if (status < 200 || status >= 300) {
            reject(new Error(`${method} ${path} returned ${status}: ${text}`))
            return
          }
          try {
            resolve(JSON.parse(text) as T)
          } catch (err) {
            reject(err)
          }
        })
        res.on('error', reject)
      }
    )
    req.on('timeout', () => {
      req.destroy(new Error(`${method} ${path} timed out.`))
    })
    req.on('error', reject)
    req.end(payload)
  })
}

function managementGet<T>(
  connection: ClusterConnection,
  path: string
): Promise<T> {
  return managementRequest<T>(connection, 'GET', path)
}

function management<T>(
  connection: ClusterConnection,
  method: 'GET' | 'POST',
  body?: Allowlist
): Promise<T> {
  return managementRequest<T>(connection, method, ALLOWLIST_PATH, body)
}
