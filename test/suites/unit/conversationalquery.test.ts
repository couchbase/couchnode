import { getEventListeners } from 'events'
import { inspect } from 'util'

import { describe, expect, it, vi } from 'vitest'

import binding, {
  type CppConnection,
  type CppConversationalLifecycleResponse,
  type CppConversationalQueryResponseFields,
  type CppConversationalStreamIterator,
  type CppConversationalStreamStart,
  type CppConversationalStreamRow,
  type CppError,
} from '../../../lib/binding'
import { Cluster } from '../../../lib/cluster'
import type { Collection } from '../../../lib/collection'
import {
  ConversationalQueryChat,
  ConversationalQuery,
} from '../../../lib/conversationalquery'
import {
  buildAskRequest,
  buildBeginRequest,
  buildEndRequest,
  buildPauseRequest,
  buildQueryRequest,
  buildResumeRequest,
  captureModelInputs,
  chatHandleToCpp,
  modelInputsToCpp,
  queryControlsToCpp,
} from '../../../lib/conversationalqueryrequest'
import {
  ConversationalQueryChatHandle,
  ConversationalKeyspace,
  ConversationalOutput,
  ConversationalModelCredential,
} from '../../../lib/conversationalquerytypes'
import {
  ConversationalChatErrorContext,
  QueryErrorContext,
} from '../../../lib/errorcontexts'
import {
  ConversationalChatCurrentlyUnavailableError,
  InvalidArgumentError,
  RequestCanceledError,
} from '../../../lib/errors'
import { NoOpMeter, NoOpTracer } from '../../../lib/observability'
import { ObservabilityInstruments } from '../../../lib/observabilitytypes'

const HOTEL: ConversationalKeyspace = {
  bucket: 'travel-sample',
  scope: 'inventory',
  collection: 'hotel',
}
const AIRPORT: ConversationalKeyspace = { ...HOTEL, collection: 'airport' }
const NO_INPUTS = captureModelInputs(undefined, undefined)
const CONTROLS = queryControlsToCpp({}, 75_000)

describe('#conversational query requests', () => {
  it('builds a one-shot query with only the given fields', () => {
    const req = buildQueryRequest(
      'Find hotels in Paris',
      [HOTEL, AIRPORT],
      {
        useKnowledge: true,
        execute: false,
        hint: 'h',
        output: ConversationalOutput.Sqlpp,
      },
      NO_INPUTS,
      CONTROLS
    )
    expect(req).toEqual({
      prompt: 'Find hotels in Paris',
      keyspaces: [HOTEL, AIRPORT],
      model: {},
      hint: 'h',
      execute: false,
      output_kind: binding.conversational_query_output.sqlpp,
      use_knowledge: true,
      controls: CONTROLS,
    })
  })

  it('maps every output kind', () => {
    for (const [output, cpp] of [
      [ConversationalOutput.Sqlpp, binding.conversational_query_output.sqlpp],
      [
        ConversationalOutput.FtsSqlpp,
        binding.conversational_query_output.fts_sqlpp,
      ],
      [ConversationalOutput.JsUdf, binding.conversational_query_output.js_udf],
    ] as const) {
      const req = buildQueryRequest(
        'p',
        [HOTEL],
        { output },
        NO_INPUTS,
        CONTROLS
      )
      expect(req.output_kind).toBe(cpp)
    }
    expect(() =>
      buildQueryRequest(
        'p',
        [HOTEL],
        { output: 'SQLX' as ConversationalOutput },
        NO_INPUTS,
        CONTROLS
      )
    ).toThrow(InvalidArgumentError)
  })

  it('maps the ordinary query controls', () => {
    expect(
      queryControlsToCpp(
        { metrics: true, clientContextId: 'cc', raw: { a: [1], b: undefined } },
        1_000
      )
    ).toEqual({
      scan_consistency: undefined,
      mutation_state: [],
      scan_wait: undefined,
      use_replica: undefined,
      client_context_id: 'cc',
      metrics: true,
      profile: undefined,
      timeout: 1_000,
      raw: { a: '[1]' },
    })
  })

  it('rejects an empty keyspace list', () => {
    expect(() => buildQueryRequest('p', [], {}, NO_INPUTS, CONTROLS)).toThrow(
      InvalidArgumentError
    )
    expect(() => buildBeginRequest([], {}, 1)).toThrow(InvalidArgumentError)
  })

  it('builds a keyspace from names or a collection', () => {
    expect(
      new ConversationalKeyspace('travel-sample', 'inventory', 'hotel')
    ).toEqual(HOTEL)

    const collection = {
      name: 'hotel',
      scope: { name: 'inventory', bucket: { name: 'travel-sample' } },
    } as unknown as Collection
    const keyspace = ConversationalKeyspace.fromCollection(collection)
    expect(keyspace).toBeInstanceOf(ConversationalKeyspace)
    expect(keyspace).toEqual(HOTEL)
    expect(buildBeginRequest([keyspace], {}, 1).keyspaces).toEqual([
      { bucket: 'travel-sample', scope: 'inventory', collection: 'hotel' },
    ])
  })

  it('rejects a keyspace that is not fully qualified', () => {
    const bad: unknown[] = [
      null,
      'travel-sample.inventory.hotel',
      {},
      { bucket: 'travel-sample', scope: 'inventory' },
      { ...HOTEL, scope: '' },
      { ...HOTEL, collection: 7 },
    ]
    for (const keyspace of bad) {
      expect(() =>
        buildQueryRequest(
          'p',
          [keyspace as ConversationalKeyspace],
          {},
          NO_INPUTS,
          CONTROLS
        )
      ).toThrow(InvalidArgumentError)
      expect(() =>
        buildBeginRequest([keyspace as ConversationalKeyspace], {}, 1)
      ).toThrow(InvalidArgumentError)
    }
  })

  it('rejects a keyspace name with a backtick', () => {
    let caught: unknown
    try {
      buildQueryRequest(
        'p',
        [{ ...HOTEL, collection: 'hotel` WHERE 1=1 --' }],
        {},
        NO_INPUTS,
        CONTROLS
      )
    } catch (err) {
      caught = err
    }
    expect(caught).toBeInstanceOf(InvalidArgumentError)
    expect((caught as InvalidArgumentError).cause?.message).toBe(
      'keyspaces[0].collection must not contain a backtick.'
    )
  })

  it('reads the keyspace names when the request is built', () => {
    const keyspace = { ...HOTEL }
    const req = buildBeginRequest([keyspace], {}, 1)
    keyspace.collection = 'airport'
    expect(req.keyspaces).toEqual([HOTEL])
  })

  it('passes the inactivity timeout in milliseconds, for the core to round', () => {
    const req = buildBeginRequest(
      [HOTEL],
      { useKnowledge: false, inactivityTimeout: 3_600_001 },
      2_000
    )
    expect(req).toEqual({
      keyspaces: [HOTEL],
      inactivity_timeout: 3_600_001,
      use_knowledge: false,
      controls: { timeout: 2_000 },
    })
    expect(() =>
      buildBeginRequest([HOTEL], { inactivityTimeout: -1 }, 1)
    ).toThrow(InvalidArgumentError)
  })

  it('sends the chat handle on every chat operation', () => {
    const handle = chatHandleToCpp('chat-1', 'node-a')
    expect(buildAskRequest(handle, 'p', {}, NO_INPUTS, CONTROLS).handle).toBe(
      handle
    )
    expect(buildPauseRequest(handle, {}, NO_INPUTS, 1).handle).toBe(handle)
    expect(buildResumeRequest(handle, 1)).toEqual({
      handle,
      controls: { timeout: 1 },
    })
    expect(buildEndRequest(handle, 1)).toEqual({
      handle,
      controls: { timeout: 1 },
    })
  })

  it('sends a handle without an owner as having none', () => {
    expect(chatHandleToCpp('chat-1', null)).toEqual({
      chat_id: 'chat-1',
      owner: undefined,
    })
  })

  it('passes the model and summarize to PAUSE, for the core to apply', () => {
    const inputs = captureModelInputs({ name: 'm' }, undefined)
    const handle = chatHandleToCpp('c', 'n')
    expect(buildPauseRequest(handle, { summarize: false }, inputs, 1)).toEqual({
      handle,
      model: { model: { name: 'm', raw: {} } },
      summarize: false,
      controls: { timeout: 1 },
    })
  })
})

describe('#conversational query model inputs', () => {
  it('tags a Capella credential', () => {
    const inputs = captureModelInputs(
      { provider: 'openai', name: 'gpt' },
      ConversationalModelCredential.capella('me@example.com', 'pw:x', 'org')
    )
    expect(modelInputsToCpp(inputs)).toEqual({
      model: { provider: 'openai', name: 'gpt', raw: {} },
      credential_name: 'capella',
      credential_value: {
        email: 'me@example.com',
        password: 'pw:x',
        organization_id: 'org',
      },
    })
  })

  it('tags a credential-store credential and an API key', () => {
    expect(
      modelInputsToCpp(
        captureModelInputs(
          undefined,
          ConversationalModelCredential.credentialStore('s')
        )
      )
    ).toEqual({
      credential_name: 'credential_store',
      credential_value: { name: 's' },
    })
    expect(
      modelInputsToCpp(
        captureModelInputs(undefined, ConversationalModelCredential.apiKey('k'))
      )
    ).toEqual({ credential_name: 'api_key', credential_value: { key: 'k' } })
  })

  it('passes every model option, with raw values as JSON', () => {
    const inputs = captureModelInputs(
      {
        provider: 'openai',
        name: 'gpt',
        endpoint: 'http://e',
        outputTokenLimit: 10,
        moderation: false,
        raw: { model: 'overridden', temperature: 0 },
      },
      undefined
    )
    expect(modelInputsToCpp(inputs)).toEqual({
      model: {
        provider: 'openai',
        name: 'gpt',
        endpoint: 'http://e',
        output_token_limit: 10,
        moderation: false,
        raw: { model: '"overridden"', temperature: '0' },
      },
    })
  })

  it('rejects cred_id and api_key in raw', () => {
    for (const key of ['cred_id', 'api_key']) {
      expect(() =>
        captureModelInputs({ raw: { [key]: 'x' } }, undefined)
      ).toThrow(InvalidArgumentError)
    }
  })

  it('rejects options the Capella path does not support', () => {
    const cred = ConversationalModelCredential.capella('e', 'p', 'o')
    for (const model of [
      { endpoint: 'http://e' },
      { outputTokenLimit: 1 },
      { moderation: true },
      { raw: { a: 1 } },
    ]) {
      expect(() => captureModelInputs(model, cred)).toThrow(
        InvalidArgumentError
      )
    }
    expect(() =>
      captureModelInputs({ provider: 'p', name: 'n', raw: {} }, cred)
    ).not.toThrow()
  })

  it('takes a copy, so later changes to the options have no effect', () => {
    const raw: Record<string, any> = { nested: { a: 1 } }
    const model = { name: 'm', raw }
    const inputs = captureModelInputs(model, undefined)
    model.name = 'changed'
    raw.nested.a = 2
    raw.added = true
    expect(modelInputsToCpp(inputs).model).toEqual({
      name: 'm',
      raw: { nested: '{"a":1}' },
    })
  })
})

describe('#model credential', () => {
  it('never shows its secret', () => {
    const creds = [
      ConversationalModelCredential.capella(
        'me@example.com',
        'hunter2',
        'org-id'
      ),
      ConversationalModelCredential.credentialStore('store-name'),
      ConversationalModelCredential.apiKey('sk-secret'),
    ]
    for (const cred of creds) {
      for (const shown of [
        String(cred),
        inspect(cred),
        JSON.stringify(cred),
        JSON.stringify({ cred }),
        inspect({ cred }, { showHidden: true, depth: 5 }),
      ]) {
        expect(shown).not.toMatch(
          /hunter2|sk-secret|me@example|org-id|store-name/
        )
      }
    }
    expect(String(creds[2])).toBe('ConversationalModelCredential(apiKey)')
  })

  it('rejects values that are not strings', () => {
    expect(() =>
      ConversationalModelCredential.apiKey(undefined as any)
    ).toThrow(InvalidArgumentError)
    expect(() =>
      ConversationalModelCredential.capella('e', 1 as any, 'o')
    ).toThrow(InvalidArgumentError)
  })
})

describe('#chat handle', () => {
  it('round trips', () => {
    for (const owner of ['node-uuid', null]) {
      const handle = ConversationalQueryChatHandle.fromJson(
        new ConversationalQueryChatHandle('c', owner).toJson()
      )
      expect(handle.chatId).toBe('c')
      expect(handle.owner).toBe(owner)
    }
    expect(new ConversationalQueryChatHandle('c', null).toJson()).toBe(
      '{"chatId":"c","owner":null}'
    )
  })

  it('ignores unrecognized fields', () => {
    const handle = ConversationalQueryChatHandle.fromJson(
      '{"chatId":"c","owner":"n","extra":{"x":1}}'
    )
    expect(handle.owner).toBe('n')
  })

  it.each([
    ['malformed', '{'],
    ['not an object', '[]'],
    ['null', 'null'],
    ['missing chatId', '{"owner":null}'],
    ['missing owner', '{"chatId":"c"}'],
    ['numeric chatId', '{"chatId":1,"owner":null}'],
    ['numeric owner', '{"chatId":"c","owner":1}'],
  ])('rejects a handle that is %s', (_name, json) => {
    expect(() => ConversationalQueryChatHandle.fromJson(json)).toThrow(
      InvalidArgumentError
    )
  })
})

const META = { request_id: 'r', client_context_id: 'cc', status: 'success' }

function lifecycleResult(
  owner?: string,
  chatId = 'chat-1'
): CppConversationalLifecycleResponse {
  return {
    next_handle: { chat_id: chatId, owner },
    meta: { ...META },
    fields: {},
  } as CppConversationalLifecycleResponse
}

function cppError(code: number, fields: Record<string, any> = {}): CppError {
  return Object.assign(new Error('failed'), {
    ctxtype: 'conversational_query',
    code,
    first_error_code: 0,
    first_error_message: '',
    first_error_reason_message: '',
    client_context_id: 'cc',
    statement: '',
    method: 'POST',
    path: '/query/service',
    http_status: 0,
    http_body: '',
    retry_attempts: 0,
    retry_reasons: [],
    operation: 'ask',
    ...fields,
  }) as unknown as CppError
}

function rowIterator(
  rows: unknown[],
  end: CppConversationalStreamRow
): CppConversationalStreamIterator {
  const pulls: CppConversationalStreamRow[] = [
    ...rows.map((row) => ({ row: JSON.stringify(row) })),
    end,
  ]
  return {
    next: (callback) => {
      const next = pulls.shift() ?? null
      process.nextTick(() => callback(null, next))
    },
    cancel: vi.fn(),
  }
}

type Reply =
  | { err: CppError | null; result: CppConversationalLifecycleResponse | null }
  | {
      err: CppError | null
      rows?: unknown[]
      fields?: CppConversationalQueryResponseFields
      endFields?: CppConversationalQueryResponseFields
    }

function harness(...replies: Reply[]) {
  const sent: { method: string; request: any }[] = []
  const answer = (method: string) =>
    vi.fn((request: any, callback: (...args: any[]) => void) => {
      sent.push({ method, request })
      const reply = replies.shift()
      if (!reply) {
        throw new Error(`unexpected ${method}`)
      }
      process.nextTick(() => {
        if ('result' in reply) {
          callback(reply.err, reply.result)
        } else if (reply.err) {
          callback(reply.err, null)
        } else {
          callback(null, {
            fields: reply.fields ?? {},
            iterator: rowIterator(reply.rows ?? [], {
              meta: { ...META },
              fields: reply.endFields ?? {},
            }),
          })
        }
      })
    })
  const conn: Partial<CppConnection> = {
    conversationalQuery: answer('query'),
    conversationalQueryAsk: answer('ask'),
    conversationalQueryBeginChat: answer('begin'),
    conversationalQueryPause: answer('pause'),
    conversationalQueryResume: answer('resume'),
    conversationalQueryEnd: answer('end'),
  }
  const cluster = {
    conn,
    queryTimeout: 75_000,
    closing: false,
    openQueryStreams: new Set(),
    observabilityInstruments: new ObservabilityInstruments(
      new NoOpTracer(),
      new NoOpMeter()
    ),
  } as unknown as Cluster
  return { cq: new ConversationalQuery(cluster), sent }
}

async function chatOwnedBy(
  owner: string,
  ...replies: Reply[]
): Promise<{
  chat: ConversationalQueryChat
  sent: { method: string; request: any }[]
}> {
  const { cq, sent } = harness(
    { err: null, result: lifecycleResult(owner) },
    ...replies
  )
  const chat = await cq.beginChat([HOTEL])
  sent.length = 0
  return { chat, sent }
}

const UNAVAILABLE = () =>
  binding.errc_query.conversational_chat_currently_unavailable as number

describe('#chat', () => {
  it('takes the chat id and owner from the handle BEGIN returns', async () => {
    const { cq, sent } = harness({
      err: null,
      result: lifecycleResult('node-a'),
    })
    const chat = await cq.beginChat([HOTEL], { inactivityTimeout: 1_000 })
    expect(chat.handle()).toEqual(
      new ConversationalQueryChatHandle('chat-1', 'node-a')
    )
    expect(sent[0].request).toMatchObject({
      keyspaces: [HOTEL],
      inactivity_timeout: 1_000,
      controls: { timeout: 75_000 },
    })
    expect(typeof sent[0].request.wrapper_span_name).toBe('string')
  })

  it('fails BEGIN with the mapped error', async () => {
    const { cq } = harness({
      err: cppError(binding.errc_common.feature_not_available as number),
      result: lifecycleResult(),
    })
    await expect(cq.beginChat([HOTEL])).rejects.toThrow()
  })

  it('sends ASK with the chat handle and the chat model', async () => {
    const { chat, sent } = await chatOwnedBy('node-a', {
      err: null,
      rows: [],
    })
    await chat.ask('p')
    expect(sent[0].method).toBe('ask')
    expect(sent[0].request.handle).toEqual({
      chat_id: 'chat-1',
      owner: 'node-a',
    })
    expect(sent[0].request.prompt).toBe('p')
  })

  it('emits the generated statement before the rows', async () => {
    const { chat } = await chatOwnedBy('node-a', {
      err: null,
      fields: { generated_statement: 'SELECT 1' },
      rows: [{ a: 1 }, { a: 2 }],
      endFields: { request_tokens: { total_tokens: 7 } },
    })
    const events: string[] = []
    await new Promise<void>((resolve, reject) => {
      chat
        .ask('p')
        .on('generatedStatement', (s) => events.push(`statement:${s}`))
        .on('row', (r) => events.push(`row:${r.a}`))
        .on('meta', () => events.push('meta'))
        .on('error', reject)
        .on('end', () => resolve())
    })
    expect(events).toEqual(['statement:SELECT 1', 'row:1', 'row:2', 'meta'])
  })

  it('returns the generated statement, rows and meta when awaited', async () => {
    const { chat } = await chatOwnedBy('node-a', {
      err: null,
      fields: { generated_statement: 'SELECT 1' },
      rows: [{ a: 1 }, { a: 2 }],
      endFields: { request_tokens: { total_tokens: 7 } },
    })
    const result = await chat.ask('p')
    expect(result.generatedStatement).toBe('SELECT 1')
    expect(result.rows).toEqual([{ a: 1 }, { a: 2 }])
    expect(result.meta.requestTokens?.totalTokens).toBe(7)
  })

  it('reports a chat that is unavailable with its context', async () => {
    const { chat } = await chatOwnedBy('node-a', {
      err: cppError(UNAVAILABLE(), { chat_id: 'chat-1', owner: 'node-a' }),
    })
    const err = await chat.ask('p').catch((e) => e)
    expect(err).toBeInstanceOf(ConversationalChatCurrentlyUnavailableError)
    expect(err.context).toBeInstanceOf(ConversationalChatErrorContext)
    expect(err.context).toBeInstanceOf(QueryErrorContext)
    expect(err.context).toMatchObject({
      chat_id: 'chat-1',
      owner: 'node-a',
      operation: 'ask',
    })
  })

  it('adopts the handle PAUSE returns', async () => {
    const { chat, sent } = await chatOwnedBy('node-a', {
      err: null,
      result: lifecycleResult(undefined),
    })
    await chat.pause({ summarize: true })
    expect(sent[0].request).toMatchObject({
      handle: { chat_id: 'chat-1', owner: 'node-a' },
      summarize: true,
    })
    expect(chat.handle().owner).toBeNull()
  })

  it('adopts the handle a failed operation returns, then rejects', async () => {
    const { chat } = await chatOwnedBy('node-a', {
      err: cppError(binding.errc_common.ambiguous_timeout as number, {
        operation: 'resume',
      }),
      result: lifecycleResult('node-b'),
    })
    await expect(chat.resume()).rejects.toThrow()
    expect(chat.handle().owner).toBe('node-b')
  })

  it('closes the chat when END succeeds', async () => {
    const { chat } = await chatOwnedBy('node-a', {
      err: null,
      result: lifecycleResult('node-a'),
    })
    await chat.end()
    expect(() => chat.handle()).toThrow(InvalidArgumentError)
    await expect(chat.pause()).rejects.toThrow(InvalidArgumentError)
  })

  it('keeps the chat open when END fails', async () => {
    const { chat } = await chatOwnedBy('node-a', {
      err: cppError(UNAVAILABLE(), { operation: 'end' }),
      result: lifecycleResult('node-a'),
    })
    await expect(chat.end()).rejects.toThrow(
      ConversationalChatCurrentlyUnavailableError
    )
    expect(chat.handle().owner).toBe('node-a')
  })
})

describe('#attach chat', () => {
  it('uses only the model and credential given to it, copied', async () => {
    const { cq, sent } = harness({ err: null, rows: [] })
    const model = { name: 'm', raw: { t: 1 } }
    const chat = cq.attachChat(
      new ConversationalQueryChatHandle('chat-1', 'node-a'),
      {
        model,
        credential: ConversationalModelCredential.apiKey('k'),
      }
    )
    model.raw.t = 2
    await chat.ask('p')
    expect(sent[0].request.handle).toEqual({
      chat_id: 'chat-1',
      owner: 'node-a',
    })
    expect(sent[0].request.model).toEqual({
      model: { name: 'm', raw: { t: '1' } },
      credential_name: 'api_key',
      credential_value: { key: 'k' },
    })
  })

  it('checks the model options before returning', () => {
    const { cq } = harness()
    expect(() =>
      cq.attachChat(new ConversationalQueryChatHandle('c', null), {
        model: { raw: { api_key: 'x' } },
      })
    ).toThrow(InvalidArgumentError)
  })

  it('never shows the credential when inspected', () => {
    const { cq } = harness()
    const chat = cq.attachChat(new ConversationalQueryChatHandle('c', 'n'), {
      model: { raw: { secret: 'raw-secret' } },
      credential: ConversationalModelCredential.apiKey('sk-secret'),
    })
    for (const shown of [
      inspect(chat, { showHidden: true, depth: 10 }),
      JSON.stringify(chat),
    ]) {
      expect(shown).not.toMatch(/sk-secret|raw-secret/)
    }
  })
})

type StreamNext = (
  err: CppError | null,
  res: CppConversationalStreamRow | null
) => void

const CANCELED = () => cppError(binding.errc_common.request_canceled as number)

class FakeStreamIterator implements CppConversationalStreamIterator {
  nextCalls = 0
  cancelCalls = 0
  private _pending: StreamNext | undefined
  private _cancelled = false

  next(callback: StreamNext): void {
    this.nextCalls++
    if (this._cancelled) {
      setImmediate(() => callback(CANCELED(), null))
      return
    }
    this._pending = callback
  }

  cancel(): void {
    this.cancelCalls++
    this._cancelled = true
    this._complete(CANCELED(), null)
  }

  get pending(): boolean {
    return this._pending !== undefined
  }

  row(value: unknown): void {
    this._complete(null, { row: JSON.stringify(value) })
  }

  end(): void {
    this._complete(null, { meta: { ...META }, fields: {} })
  }

  private _complete(
    err: CppError | null,
    res: CppConversationalStreamRow | null
  ): void {
    const callback = this._pending
    this._pending = undefined
    if (callback) {
      setImmediate(() => callback(err, res))
    }
  }
}

async function flush(): Promise<void> {
  for (let i = 0; i < 3; i++) {
    await new Promise((resolve) => setImmediate(resolve))
  }
}

type StreamEvent = 'statement' | 'row' | 'end' | Error

describe('#conversational query abort and close', () => {
  function streamHarness() {
    const iterator = new FakeStreamIterator()
    const state = {
      sends: 0,
      start: undefined as
        | ((
            err: CppError | null,
            res: CppConversationalStreamStart | null
          ) => void)
        | undefined,
    }
    const openQueryStreams = new Set()
    const cluster = {
      conn: {
        conversationalQuery: (_req: unknown, callback: typeof state.start) => {
          state.sends++
          state.start = callback
        },
      },
      queryTimeout: 75_000,
      closing: false,
      openQueryStreams,
      _openQueryStreams: openQueryStreams,
      observabilityInstruments: new ObservabilityInstruments(
        new NoOpTracer(),
        new NoOpMeter()
      ),
    }
    const cq = new ConversationalQuery(cluster as unknown as Cluster)

    const query = (signal?: AbortSignal) =>
      cq.query('p', [HOTEL], signal ? { signal } : {})

    const collect = (
      q: ReturnType<typeof query>,
      onRow?: () => void,
      onStatement?: () => void
    ): StreamEvent[] => {
      const events: StreamEvent[] = []
      q.on('generatedStatement', () => {
        events.push('statement')
        onStatement?.()
      })
      q.on('row', () => {
        events.push('row')
        onRow?.()
      })
      q.on('error', (err: Error) => events.push(err))
      q.on('end', () => events.push('end'))
      return events
    }

    const startStream = async (generatedStatement?: string) => {
      expect(state.start, 'the query was never sent').toBeDefined()
      state.start?.(null, {
        fields: { generated_statement: generatedStatement },
        iterator,
      } as CppConversationalStreamStart)
      await flush()
    }

    // As Cluster.close does before shutting down the connection.
    const close = async () => {
      cluster.closing = true
      await Cluster.prototype._cancelQueryStreams.call(
        cluster as unknown as Cluster
      )
    }

    return { iterator, state, cluster, query, collect, startStream, close }
  }

  function expectAbortError(err: unknown, reason: unknown): void {
    expect(err).toBeInstanceOf(RequestCanceledError)
    expect((err as RequestCanceledError).cause).toBe(reason)
  }

  it('fails without sending when the signal has already aborted', async () => {
    const h = streamHarness()
    const reason = new Error('stop')
    const err = await h.query(AbortSignal.abort(reason)).catch((e) => e)
    expectAbortError(err, reason)
    expect(h.state.sends).toBe(0)
  })

  it('ends the query when aborted before the stream starts', async () => {
    const h = streamHarness()
    const controller = new AbortController()
    const reason = new Error('stop')
    const events = h.collect(h.query(controller.signal))

    controller.abort(reason)
    expect(events).toHaveLength(2)
    expectAbortError(events[0], reason)
    expect(events[1]).toBe('end')

    await h.startStream('SELECT 1')
    expect(h.iterator.cancelCalls).toBe(1)
    expect(h.iterator.nextCalls).toBe(0)
    expect(h.cluster.openQueryStreams.size).toBe(0)
    expect(events).toHaveLength(2)
  })

  it('ignores a failed request when aborted before the stream starts', async () => {
    const h = streamHarness()
    const controller = new AbortController()
    const events = h.collect(h.query(controller.signal))

    controller.abort()
    h.state.start?.(CANCELED(), null)
    await flush()

    expect(events).toHaveLength(2)
    expect(events[0]).toBeInstanceOf(RequestCanceledError)
  })

  it('cancels the stream when aborted while a row is pending', async () => {
    const h = streamHarness()
    const controller = new AbortController()
    const reason = new Error('stop')
    const events = h.collect(h.query(controller.signal))
    await h.startStream()
    h.iterator.row(1)
    await flush()
    expect(h.iterator.pending).toBe(true)

    controller.abort(reason)
    expect(h.iterator.cancelCalls).toBe(1)
    expect(events).toHaveLength(3)
    expect(events[0]).toBe('row')
    expectAbortError(events[1], reason)
    expect(events[2]).toBe('end')

    // The stream stays open until its pending callback arrives.
    const [stream] = h.cluster.openQueryStreams as Set<{ ended: Promise<void> }>
    expect(stream).toBeDefined()
    await flush()
    await stream.ended
    expect(h.cluster.openQueryStreams.size).toBe(0)
    expect(events).toHaveLength(3)
  })

  it('pulls no rows when a generated statement listener aborts', async () => {
    const h = streamHarness()
    const controller = new AbortController()
    const reason = new Error('stop')
    const events = h.collect(h.query(controller.signal), undefined, () =>
      controller.abort(reason)
    )
    await h.startStream('SELECT 1')

    expect(h.iterator.nextCalls).toBe(0)
    expect(h.iterator.cancelCalls).toBe(1)
    expect(h.cluster.openQueryStreams.size).toBe(0)
    expect(events).toHaveLength(3)
    expect(events[0]).toBe('statement')
    expectAbortError(events[1], reason)
    expect(events[2]).toBe('end')
  })

  it('stops pulling rows when a row listener aborts and then throws', async () => {
    const h = streamHarness()
    const controller = new AbortController()
    const reason = new Error('stop')
    const events = h.collect(h.query(controller.signal), () => {
      controller.abort(reason)
      throw new Error('listener failed')
    })
    await h.startStream()
    h.iterator.row(1)
    await flush()

    expect(h.iterator.nextCalls).toBe(1)
    expect(h.iterator.cancelCalls).toBe(1)
    expect(h.cluster.openQueryStreams.size).toBe(0)
    expect(events).toHaveLength(3)
    expectAbortError(events[1], reason)
  })

  it('stops listening to the signal once the query completes', async () => {
    const h = streamHarness()
    const controller = new AbortController()
    const q = h.query(controller.signal)
    expect(getEventListeners(controller.signal, 'abort')).toHaveLength(1)
    await h.startStream()
    h.iterator.row(1)
    await flush()
    h.iterator.end()

    expect((await q).rows).toStrictEqual([1])
    expect(getEventListeners(controller.signal, 'abort')).toHaveLength(0)
    controller.abort()
    await flush()
    expect(h.iterator.cancelCalls).toBe(0)
  })

  it('close cancels an open stream and waits for it to end', async () => {
    const h = streamHarness()
    const q = h.query()
    const events = h.collect(q)
    await h.startStream()
    expect(h.iterator.pending).toBe(true)

    await h.close()

    expect(h.iterator.cancelCalls).toBe(1)
    expect(h.cluster.openQueryStreams.size).toBe(0)
    expect(events).toHaveLength(2)
    expect(events[0]).toBeInstanceOf(RequestCanceledError)
    expect(events[1]).toBe('end')
  })

  it('close rejects the promise form of an open stream', async () => {
    const h = streamHarness()
    const q = h.query()
    await h.startStream()

    await h.close()
    expect(await q.catch((e) => e)).toBeInstanceOf(RequestCanceledError)
  })

  it('a row that arrives while closing ends the query', async () => {
    const h = streamHarness()
    const events = h.collect(h.query(), () => {
      h.cluster.closing = true
    })
    await h.startStream()
    h.iterator.row(1)
    await flush()

    expect(h.iterator.nextCalls).toBe(1)
    expect(h.iterator.cancelCalls).toBe(1)
    expect(h.cluster.openQueryStreams.size).toBe(0)
    expect(events).toHaveLength(3)
    expect(events[0]).toBe('row')
    expect(events[1]).toBeInstanceOf(RequestCanceledError)
    expect(events[2]).toBe('end')
  })

  it('a generated statement that arrives while closing ends the query', async () => {
    const h = streamHarness()
    const events = h.collect(h.query(), undefined, () => {
      h.cluster.closing = true
    })
    await h.startStream('SELECT 1')

    expect(h.iterator.nextCalls).toBe(0)
    expect(h.iterator.cancelCalls).toBe(1)
    expect(h.cluster.openQueryStreams.size).toBe(0)
    expect(events).toHaveLength(3)
    expect(events[0]).toBe('statement')
    expect(events[1]).toBeInstanceOf(RequestCanceledError)
    expect(events[2]).toBe('end')
  })
})
