import { afterAll, expect } from 'vitest'

import type { Cluster } from '../../../lib/cluster'
import type { ConversationalQueryChat } from '../../../lib/conversationalquery'
import {
  ConversationalQueryChatHandle,
  ConversationalKeyspace,
} from '../../../lib/conversationalquerytypes'
import {
  ConversationalChatCurrentlyUnavailableError,
  CouchbaseError,
  InvalidArgumentError,
} from '../../../lib/errors'
import { QueryErrorContext } from '../../../lib/errorcontexts'
import { withCtx } from '../../asserts/ctx'
import { ServerFeature } from '../../infra/capabilities'
import { TestEnv } from '../../infra/env'
import {
  FAKE_STATEMENT,
  FAKE_USAGE,
  FakeModelProvider,
  QueryNode,
  queryNodes,
} from '../../infra/modelprovider'
import { CollectionStrategy } from '../../infra/requirements'
import { defineSuite } from '../../infra/suite'

// Routing tests need two Query nodes: with one, every request reaches the
// owner. `withChat` ends every chat, since live chats per node are capped.

const NO_LIVE_CHAT = 19236
const RESUME_FAILED = 19243
const ALREADY_LIVE = 19255

/** A UUID no node has. */
const UNKNOWN_NODE_UUID = 'ffffffffffffffffffffffffffffffff'

interface Fixture {
  readonly provider: FakeModelProvider
  readonly keyspace: ConversationalKeyspace
  readonly nodes: readonly QueryNode[]
}

let fixture: Promise<Fixture> | undefined
/** Set once the provider starts, so `afterAll` closes it if setup fails. */
let provider: FakeModelProvider | undefined

/**
 * Once per file: the provider, a document for the server to build its prompt
 * from (an empty keyspace fails with 7014), and the Query nodes.
 */
function setUp(env: TestEnv, signal: AbortSignal): Promise<Fixture> {
  if (!fixture) {
    fixture = (async () => {
      const started = await FakeModelProvider.start(env.connection)
      provider = started
      env.registerCleanup(() => started.close())

      const keyspace = ConversationalKeyspace.fromCollection(
        env.defaultCollection
      )
      await env.defaultCollection.upsert(env.key(), {
        type: 'airline',
        name: 'Fake Air',
        country: 'United States',
      })

      const nodes = await queryNodes(env.connection)
      // Two requests per Query node, as FIT does, so each has seen the
      // allowlist entry.
      await started.warmUp(env.cluster, keyspace, nodes.length * 2, signal)
      return { provider: started, keyspace, nodes }
    })()
  }
  return fixture
}

/** The host part of `host:port`. */
function hostOf(address: string): string {
  return address.slice(0, address.lastIndexOf(':'))
}

/** The query context on an error or on its cause. */
function queryContextOf(err: unknown): QueryErrorContext | undefined {
  let current: unknown = err
  while (current instanceof Error) {
    if (
      current instanceof CouchbaseError &&
      current.context instanceof QueryErrorContext
    ) {
      return current.context
    }
    current = (current as Error).cause
  }
  return undefined
}

/** The error codes in the server's response, from the query context. */
function serverCodes(err: unknown): number[] {
  const body = queryContextOf(err)?.http_response_body
  if (!body) {
    return []
  }
  const errors = (JSON.parse(body) as { errors?: { code?: number }[] }).errors
  return (errors ?? []).map((e) => e.code ?? 0)
}

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise
  } catch (err) {
    return err
  }
  throw new Error('Expected the operation to fail, and it succeeded.')
}

function ownerOf(chat: ConversationalQueryChat): string | null {
  return chat.handle().owner
}

function isClosed(chat: ConversationalQueryChat): boolean {
  try {
    chat.handle()
    return false
  } catch {
    return true
  }
}

/** Ends the chat, resuming it first if it is paused. Never throws. */
async function cleanUp(chat: ConversationalQueryChat): Promise<void> {
  if (isClosed(chat)) {
    return
  }
  if (ownerOf(chat) === null) {
    await chat.resume().catch(() => undefined)
  }
  await chat.end().catch(() => undefined)
}

/** Begins a chat, runs `fn` with it, and ends it. */
async function withChat(
  cluster: Cluster,
  fx: Fixture,
  fn: (chat: ConversationalQueryChat) => Promise<void>
): Promise<void> {
  const chat = await cluster.conversationalQuery().beginChat([fx.keyspace], {
    model: fx.provider.model,
    credential: fx.provider.credential,
  })
  try {
    await fn(chat)
  } finally {
    await cleanUp(chat)
  }
}

defineSuite(
  '#conversationalQuery',
  {
    collection: CollectionStrategy.DefaultCollection,
    features: [ServerFeature.ConversationalQuery],
  },
  ({ test }) => {
    // The env's cleanup runs after the setup file counts open handles, so the
    // provider's server is closed here, before that count.
    afterAll(async () => {
      await provider?.close()
    })

    test('query returns the generated statement, rows, tokens and metrics', async ({
      env,
      cluster,
      signal,
    }) => {
      const fx = await setUp(env, signal)

      const result = await cluster
        .conversationalQuery()
        .query('how many airlines are there', [fx.keyspace], {
          model: fx.provider.model,
          credential: fx.provider.credential,
          metrics: true,
        })

      expect(result.generatedStatement, withCtx('generatedStatement')).toBe(
        FAKE_STATEMENT
      )
      expect(result.rows, withCtx('rows')).toEqual([{ one: 1 }])
      expect(result.meta.requestTokens, withCtx('requestTokens')).toEqual(
        FAKE_USAGE
      )
      expect(result.meta.chatTokens, withCtx('chatTokens')).toBeUndefined()
      expect(
        result.meta.naturalLanguageProcessingTime,
        withCtx('naturalLanguageProcessingTime')
      ).toBeGreaterThanOrEqual(0)
      expect(
        result.meta.generatedStatementExecuted,
        withCtx('generatedStatementExecuted')
      ).toBe(true)
    })

    test('query with execute false returns the statement and no rows', async ({
      env,
      cluster,
      signal,
    }) => {
      const fx = await setUp(env, signal)

      const result = await cluster
        .conversationalQuery()
        .query('how many airlines are there', [fx.keyspace], {
          model: fx.provider.model,
          credential: fx.provider.credential,
          execute: false,
          metrics: true,
        })

      expect(result.generatedStatement, withCtx('generatedStatement')).toBe(
        FAKE_STATEMENT
      )
      expect(result.rows, withCtx('rows')).toEqual([])
      expect(
        result.meta.generatedStatementExecuted,
        withCtx('generatedStatementExecuted')
      ).toBe(false)
    })

    test('query emits the generated statement before the first row', async ({
      env,
      cluster,
      signal,
    }) => {
      const fx = await setUp(env, signal)

      const events: string[] = []
      await new Promise<void>((resolve, reject) => {
        cluster
          .conversationalQuery()
          .query('how many airlines are there', [fx.keyspace], {
            model: fx.provider.model,
            credential: fx.provider.credential,
          })
          .on('generatedStatement', () => events.push('generatedStatement'))
          .on('row', () => events.push('row'))
          .on('meta', () => events.push('meta'))
          .on('error', reject)
          .on('end', () => resolve())
      })

      expect(events, withCtx('event order')).toEqual([
        'generatedStatement',
        'row',
        'meta',
      ])
    })

    test('a chat sets its owner on begin, clears it on pause and sets it on resume', async ({
      env,
      cluster,
      signal,
    }) => {
      const fx = await setUp(env, signal)
      const uuids = fx.nodes.map((n) => n.nodeUuid)

      await withChat(cluster, fx, async (chat) => {
        expect(uuids, withCtx('owner after begin')).toContain(ownerOf(chat))

        const answer = await chat.ask('list the airlines')
        expect(answer.generatedStatement, withCtx('ask statement')).toBe(
          FAKE_STATEMENT
        )
        expect(answer.rows, withCtx('ask rows')).toEqual([{ one: 1 }])
        expect(answer.meta.chatTokens, withCtx('ask chatTokens')).toEqual(
          FAKE_USAGE
        )

        const before = fx.provider.requestCount
        await chat.pause({ summarize: false })
        expect(ownerOf(chat), withCtx('owner after pause')).toBeNull()
        expect(
          fx.provider.requestCount,
          withCtx('model requests during a non-summarizing pause')
        ).toBe(before)

        await chat.resume()
        expect(uuids, withCtx('owner after resume')).toContain(ownerOf(chat))

        await chat.end()
        expect(() => chat.handle(), withCtx('handle after end')).toThrow(
          InvalidArgumentError
        )
      })
    })

    test('a saved handle continues the chat on another connection', async ({
      env,
      cluster,
      signal,
    }) => {
      const fx = await setUp(env, signal)

      await withChat(cluster, fx, async (chat) => {
        const saved = chat.handle().toJson()
        const other = await env.openCluster()
        const attached = other
          .conversationalQuery()
          .attachChat(ConversationalQueryChatHandle.fromJson(saved), {
            model: fx.provider.model,
            credential: fx.provider.credential,
          })

        const answer = await attached.ask('list the airlines')
        expect(answer.rows, withCtx('ask through the attached chat')).toEqual([
          { one: 1 },
        ])
        expect(ownerOf(attached), withCtx('attached owner')).toBe(ownerOf(chat))
      })
    })

    test('resume of a paused chat goes to the node its handle names', async ({
      env,
      cluster,
      signal,
      skip,
    }) => {
      const fx = await setUp(env, signal)
      if (fx.nodes.length < 2) {
        skip('needs at least two Query nodes')
      }

      await withChat(cluster, fx, async (chat) => {
        const original = ownerOf(chat)
        await chat.pause({ summarize: false })

        const target = fx.nodes.find((n) => n.nodeUuid !== original)!
        const attached = cluster
          .conversationalQuery()
          .attachChat(
            new ConversationalQueryChatHandle(
              chat.handle().chatId,
              target.nodeUuid
            ),
            {
              model: fx.provider.model,
              credential: fx.provider.credential,
            }
          )
        try {
          await attached.resume()
          expect(ownerOf(attached), withCtx('owner after resume')).toBe(
            target.nodeUuid
          )
          const answer = await attached.ask('list the airlines')
          expect(answer.rows, withCtx('ask on the new owner')).toEqual([
            { one: 1 },
          ])
        } finally {
          await cleanUp(attached)
        }
      })
    })

    test('a chat request sent to a node that does not own it is chat currently unavailable', async ({
      env,
      cluster,
      signal,
      skip,
    }) => {
      const fx = await setUp(env, signal)
      if (fx.nodes.length < 2) {
        skip('needs at least two Query nodes')
      }

      await withChat(cluster, fx, async (chat) => {
        const { chatId, owner } = chat.handle()
        for (const node of fx.nodes.filter((n) => n.nodeUuid !== owner)) {
          const attached = cluster
            .conversationalQuery()
            .attachChat(
              new ConversationalQueryChatHandle(chatId, node.nodeUuid),
              {
                model: fx.provider.model,
                credential: fx.provider.credential,
              }
            )
          const err = await rejection(attached.ask('list the airlines'))
          const ctx = withCtx(`ask sent to ${node.hostname}`)

          expect(err, ctx).toBeInstanceOf(
            ConversationalChatCurrentlyUnavailableError
          )
          expect(serverCodes(err), ctx).toContain(NO_LIVE_CHAT)
          expect(
            hostOf(queryContextOf(err)?.last_dispatched_to ?? ''),
            ctx
          ).toBe(hostOf(node.hostname))
        }

        const answer = await chat.ask('list the airlines')
        expect(answer.rows, withCtx('ask on the owner')).toEqual([{ one: 1 }])
      })
    })

    test('an owner missing from the configuration fails before dispatch', async ({
      env,
      cluster,
      signal,
    }) => {
      const fx = await setUp(env, signal)

      await withChat(cluster, fx, async (chat) => {
        const attached = cluster
          .conversationalQuery()
          .attachChat(
            new ConversationalQueryChatHandle(
              chat.handle().chatId,
              UNKNOWN_NODE_UUID
            ),
            {
              model: fx.provider.model,
              credential: fx.provider.credential,
            }
          )

        const before = fx.provider.requestCount
        const err = await rejection(attached.ask('list the airlines'))

        expect(err, withCtx('ask error')).toBeInstanceOf(
          ConversationalChatCurrentlyUnavailableError
        )
        expect(
          queryContextOf(err)?.last_dispatched_to ?? '',
          withCtx('dispatched to')
        ).toBe('')
        expect(fx.provider.requestCount, withCtx('model requests')).toBe(before)
      })
    })

    test('resume with an owner missing from the configuration is sent to any node', async ({
      env,
      cluster,
      signal,
    }) => {
      const fx = await setUp(env, signal)

      await withChat(cluster, fx, async (chat) => {
        const owner = ownerOf(chat)
        const attached = cluster
          .conversationalQuery()
          .attachChat(
            new ConversationalQueryChatHandle(
              chat.handle().chatId,
              UNKNOWN_NODE_UUID
            ),
            {
              model: fx.provider.model,
              credential: fx.provider.credential,
            }
          )

        // The chat is live, so whichever node gets the resend refuses it:
        // the owner with 19255, any other node with 19243.
        const err = await rejection(attached.resume())
        const codes = serverCodes(err)

        expect(err, withCtx('resume error')).not.toBeInstanceOf(
          ConversationalChatCurrentlyUnavailableError
        )
        expect(
          queryContextOf(err)?.last_dispatched_to,
          withCtx('dispatched to')
        ).not.toBe('')
        expect(
          [ALREADY_LIVE, RESUME_FAILED],
          withCtx('resume codes')
        ).toContain(codes[0])
        if (codes[0] === ALREADY_LIVE) {
          expect(ownerOf(attached), withCtx('owner after 19255')).toBe(owner)
        } else {
          expect(ownerOf(attached), withCtx('owner after 19243')).toBe(
            UNKNOWN_NODE_UUID
          )
        }
      })
    })

    test('resume of a live chat at its owner keeps the owner', async ({
      env,
      cluster,
      signal,
    }) => {
      const fx = await setUp(env, signal)

      await withChat(cluster, fx, async (chat) => {
        const owner = ownerOf(chat)
        const err = await rejection(chat.resume())

        expect(serverCodes(err), withCtx('resume codes')).toContain(
          ALREADY_LIVE
        )
        expect(ownerOf(chat), withCtx('owner after 19255')).toBe(owner)
      })
    })

    test('a failed resume at the owner clears the owner', async ({
      env,
      cluster,
      signal,
    }) => {
      const fx = await setUp(env, signal)
      const node = fx.nodes[0]

      // No such chat: the owner answers 19243.
      const chat = cluster
        .conversationalQuery()
        .attachChat(
          new ConversationalQueryChatHandle(
            '00000000-0000-4000-8000-000000000000',
            node.nodeUuid
          ),
          { model: fx.provider.model, credential: fx.provider.credential }
        )
      const err = await rejection(chat.resume())

      expect(serverCodes(err), withCtx('resume codes')).toContain(RESUME_FAILED)
      expect(
        hostOf(queryContextOf(err)?.last_dispatched_to ?? ''),
        withCtx('dispatched to')
      ).toBe(hostOf(node.hostname))
      expect(ownerOf(chat), withCtx('owner after 19243')).toBeNull()
    })
  }
)
