import { inspect } from 'util'

import {
  CppConnection,
  CppConversationalLifecycleResponse,
  CppConversationalQueryChatHandle,
  CppConversationalQueryResponseFields,
  CppConversationalQueryTokenUsage,
  CppConversationalStreamIterator,
  CppConversationalStreamStart,
  CppError,
  CppObservableRequest,
  CppQueryResponseQueryMetaData,
} from './binding'
import { errorFromCpp } from './bindingutilities'
import { Cluster } from './cluster'
import {
  buildAskRequest,
  buildBeginRequest,
  buildEndRequest,
  buildPauseRequest,
  buildQueryRequest,
  buildResumeRequest,
  captureModelInputs,
  chatHandleToCpp,
  ModelInputs,
  queryControlsToCpp,
} from './conversationalqueryrequest'
import {
  ConversationalAskOptions,
  ConversationalAttachChatOptions,
  ConversationalBeginChatOptions,
  ConversationalQueryChatHandle,
  ConversationalKeyspace,
  ConversationalMetaData,
  ConversationalQueryOptions,
  ConversationalQueryRequestOptions,
  ConversationalResult,
  ConversationalEndOptions,
  ConversationalPauseOptions,
  ConversationalResumeOptions,
  ConversationalTokenUsage,
} from './conversationalquerytypes'
import type { ConversationalModelCredential } from './conversationalquerytypes'
import type { ConversationalChatCurrentlyUnavailableError } from './errors'
import {
  CouchbaseError,
  InvalidArgumentError,
  RequestCanceledError,
} from './errors'
import { ObservableRequestHandler } from './observabilityhandler'
import { ConversationalQueryOp } from './observabilitytypes'
import { OpenQueryStream, QueryAbort, QueryExecutor } from './queryexecutor'
import { StreamableConversationalPromise } from './streamablepromises'

/**
 * The promise returned by {@link ConversationalQuery.query} and
 * {@link ConversationalQueryChat.ask}.
 *
 * @category Conversational Query
 */
export type ConversationalQueryPromise<TRow = any> =
  StreamableConversationalPromise<
    ConversationalResult<TRow>,
    TRow,
    ConversationalMetaData
  >

/**
 * @internal
 */
type LifecycleOperation =
  | ConversationalQueryOp.BeginChat
  | ConversationalQueryOp.Pause
  | ConversationalQueryOp.Resume
  | ConversationalQueryOp.End

/**
 * @internal
 */
type LifecycleCallback = (
  err: CppError | null,
  result: CppConversationalLifecycleResponse | null
) => void

/**
 * @internal
 */
type StreamCallback = (
  err: CppError | null,
  result: CppConversationalStreamStart | null
) => void

/**
 * @internal
 */
interface LifecycleOutcome {
  /**
   * @internal
   */
  err: Error | null

  /**
   * @internal
   */
  result: CppConversationalLifecycleResponse | null
}

/**
 * @internal
 */
function tokenUsageFromCpp(
  usage: CppConversationalQueryTokenUsage | undefined
): ConversationalTokenUsage | undefined {
  if (!usage) {
    return undefined
  }
  return new ConversationalTokenUsage({
    promptTokens: usage.prompt_tokens,
    completionTokens: usage.completion_tokens,
    totalTokens: usage.total_tokens,
  })
}

/**
 * @internal
 */
function metaDataFromCpp(
  meta: CppQueryResponseQueryMetaData,
  fields: CppConversationalQueryResponseFields | undefined
): ConversationalMetaData {
  const base = QueryExecutor._buildMetaData(meta)
  return new ConversationalMetaData({
    requestId: base.requestId,
    clientContextId: base.clientContextId,
    status: base.status,
    warnings: base.warnings,
    metrics: base.metrics,
    profile: base.profile,
    requestTokens: tokenUsageFromCpp(fields?.request_tokens),
    chatTokens: tokenUsageFromCpp(fields?.chat_tokens),
    naturalLanguageProcessingTime: fields?.natural_language_processing_time,
    generatedStatementExecuted: fields?.generated_statement_executed,
  })
}

/**
 * @internal
 */
function newConversationalEmitter<TRow>(): ConversationalQueryPromise<TRow> {
  return new StreamableConversationalPromise<
    ConversationalResult<TRow>,
    TRow,
    ConversationalMetaData
  >(
    (rows, meta, generatedStatement) =>
      new ConversationalResult({ rows, meta, generatedStatement })
  )
}

/**
 * @internal
 */
function endWithError<TRow>(
  emitter: ConversationalQueryPromise<TRow>,
  err: Error,
  obs: ObservableRequestHandler
): void {
  obs.endWithError(err)
  emitter.emit('error', err)
  emitter.emit('end')
}

/**
 * @internal
 */
function failedStream<TRow>(
  err: Error,
  obs: ObservableRequestHandler
): ConversationalQueryPromise<TRow> {
  const emitter = newConversationalEmitter<TRow>()
  process.nextTick(() => {
    QueryExecutor._rethrowListenerErrors(() => endWithError(emitter, err, obs))
  })
  return emitter
}

/**
 * Returns false if the emit ended the stream.
 *
 * @internal
 */
function emitToListeners<TRow>(
  stream: OpenQueryStream<CppConversationalStreamIterator>,
  emitter: ConversationalQueryPromise<TRow>,
  obs: ObservableRequestHandler,
  emit: () => void
): boolean {
  try {
    emit()
  } catch (err) {
    // The abort has already ended the operation.
    if (stream.aborted) {
      stream.finish()
      return false
    }
    stream.cancel()
    stream.finish()
    endWithError(emitter, err as Error, obs)
    return false
  }

  if (stream.aborted) {
    stream.finish()
    return false
  }
  if (stream.closing) {
    stream.cancel()
    stream.finish()
    endWithError(emitter, new RequestCanceledError(), obs)
    return false
  }
  return true
}

/**
 * @internal
 */
function continueStream<TRow>(
  stream: OpenQueryStream<CppConversationalStreamIterator>,
  emitter: ConversationalQueryPromise<TRow>,
  obs: ObservableRequestHandler
): void {
  stream.iterator.next((cppErr, resp) => {
    QueryExecutor._rethrowListenerErrors(() => {
      // The abort has already ended the operation.
      if (stream.aborted) {
        stream.finish()
        return
      }

      // Finish before emitting so a throwing listener cannot block close().
      if (cppErr) {
        stream.finish()
        obs.processCoreSpan(cppErr.cpp_core_span)
        endWithError(emitter, errorFromCpp(cppErr) as Error, obs)
        return
      }

      if (resp && typeof resp.row !== 'undefined') {
        const row = resp.row
        if (
          emitToListeners(stream, emitter, obs, () =>
            emitter.emit('row', JSON.parse(row))
          )
        ) {
          continueStream(stream, emitter, obs)
        }
        return
      }

      stream.finish()
      if (resp && resp.meta) {
        obs.processCoreSpan(resp.cpp_core_span)
        try {
          emitter.emit('meta', metaDataFromCpp(resp.meta, resp.fields))
        } catch (err) {
          endWithError(emitter, err as Error, obs)
          return
        }
      }
      obs.end()
      emitter.emit('end')
    })
  })
}

/**
 * @internal
 */
export class ConversationalQueryExecutor {
  private _cluster: Cluster

  /**
   * @internal
   */
  constructor(cluster: Cluster) {
    this._cluster = cluster
  }

  /**
   * @internal
   */
  get defaultTimeout(): number {
    return this._cluster.queryTimeout
  }

  /**
   * @internal
   */
  stream<TRow, TRequest>(
    send: (
      conn: CppConnection,
      request: TRequest & CppObservableRequest,
      callback: StreamCallback
    ) => void,
    request: TRequest,
    obs: ObservableRequestHandler,
    signal: AbortSignal | undefined
  ): ConversationalQueryPromise<TRow> {
    if (signal?.aborted) {
      return failedStream<TRow>(QueryAbort.error(signal), obs)
    }

    const emitter = newConversationalEmitter<TRow>()

    let stream: OpenQueryStream<CppConversationalStreamIterator> | undefined
    const abort = new QueryAbort(signal, (err) => {
      stream?.cancel()
      QueryExecutor._rethrowListenerErrors(() =>
        endWithError(emitter, err, obs)
      )
    })

    try {
      send(
        this._cluster.conn,
        { ...request, wrapper_span_name: obs.wrapperSpanName },
        (cppErr, started) => {
          QueryExecutor._rethrowListenerErrors(() => {
            if (cppErr || !started) {
              abort.release()
              if (abort.aborted) {
                return
              }
              obs.processCoreSpan(cppErr?.cpp_core_span)
              endWithError(
                emitter,
                errorFromCpp(cppErr) ??
                  new CouchbaseError('The stream did not start.'),
                obs
              )
              return
            }

            stream = new OpenQueryStream(this._cluster, started.iterator, abort)
            if (stream.aborted) {
              stream.cancel()
              stream.finish()
              return
            }

            const generatedStatement = started.fields.generated_statement
            const emitStatement = () => {
              if (generatedStatement !== undefined) {
                emitter.emit('generatedStatement', generatedStatement)
              }
            }
            if (emitToListeners(stream, emitter, obs, emitStatement)) {
              continueStream(stream, emitter, obs)
            }
          })
        }
      )
    } catch (err) {
      abort.release()
      return failedStream<TRow>(err as Error, obs)
    }

    return emitter
  }

  /**
   * Never rejects; the result carries the next handle even on error.
   *
   * @internal
   */
  lifecycle<TRequest>(
    send: (
      conn: CppConnection,
      request: TRequest & CppObservableRequest,
      callback: LifecycleCallback
    ) => void,
    request: TRequest,
    obs: ObservableRequestHandler
  ): Promise<LifecycleOutcome> {
    return new Promise((resolve) => {
      try {
        send(
          this._cluster.conn,
          { ...request, wrapper_span_name: obs.wrapperSpanName },
          (cppErr, result) => {
            obs.processCoreSpan(result?.cpp_core_span ?? cppErr?.cpp_core_span)
            resolve({ err: errorFromCpp(cppErr), result: result })
          }
        )
      } catch (err) {
        resolve({ err: err as Error, result: null })
      }
    })
  }
}

/**
 * @internal
 */
function startObs(
  cluster: Cluster,
  op: ConversationalQueryOp,
  parentSpan: ConversationalQueryRequestOptions['parentSpan']
): ObservableRequestHandler {
  const obs = new ObservableRequestHandler(
    op,
    cluster.observabilityInstruments,
    parentSpan
  )
  // No statement: it can contain the prompt, so it is never put on a span.
  obs.setRequestHttpAttributes({})
  return obs
}

/**
 * Conversational Query: one-shot natural-language queries and multi-turn
 * chats. Obtained from {@link Cluster.conversationalQuery}.
 *
 * A generated statement runs with the permissions of the cluster's Couchbase
 * credentials. Query authenticates with the model provider separately, using
 * a {@link ConversationalModelCredential}. Prompts, and content from the chat
 * and from Knowledge entries, may be sent to the model provider.
 *
 * @category Conversational Query
 */
export class ConversationalQuery {
  private _cluster: Cluster
  private _executor: ConversationalQueryExecutor

  /**
   * @internal
   */
  constructor(cluster: Cluster) {
    this._cluster = cluster
    this._executor = new ConversationalQueryExecutor(cluster)
  }

  /**
   * Sends a natural-language prompt, and returns the statement Query
   * generated together with any rows from executing it.
   *
   * @param prompt The natural-language prompt.
   * @param keyspaces The collections the statement may use. At least one.
   * @param options Optional parameters for this operation.
   */
  query<TRow = any>(
    prompt: string,
    keyspaces: ConversationalKeyspace[],
    options?: ConversationalQueryOptions
  ): ConversationalQueryPromise<TRow> {
    const opts = options ?? {}
    const obs = startObs(
      this._cluster,
      ConversationalQueryOp.Query,
      opts.parentSpan
    )

    let request
    try {
      const inputs = captureModelInputs(opts.model, opts.credential)
      const timeout = opts.timeout || this._executor.defaultTimeout
      request = buildQueryRequest(
        prompt,
        keyspaces,
        opts,
        inputs,
        queryControlsToCpp(opts, timeout)
      )
    } catch (err) {
      return failedStream<TRow>(err as Error, obs)
    }

    return this._executor.stream<TRow, typeof request>(
      (conn, req, cb) => conn.conversationalQuery(req, cb),
      request,
      obs,
      opts.signal
    )
  }

  /**
   * Begins a chat on one Query node, which then owns it.
   *
   * The model and credential are kept in the returned chat, not sent. They
   * are not checked against the provider until a later ask or pause.
   *
   * @param keyspaces The collections the chat's statements may use. At least
   *   one.
   * @param options Optional parameters for this operation.
   * @throws {@link FeatureNotAvailableError} When the cluster does not support
   *   chats, or is reached through Capella Private Link.
   */
  beginChat(
    keyspaces: ConversationalKeyspace[],
    options?: ConversationalBeginChatOptions
  ): Promise<ConversationalQueryChat> {
    const opts = options ?? {}

    return (async () => {
      const obs = startObs(
        this._cluster,
        ConversationalQueryOp.BeginChat,
        opts.parentSpan
      )
      let request
      let inputs: ModelInputs
      try {
        inputs = captureModelInputs(opts.model, opts.credential)
        request = buildBeginRequest(
          keyspaces,
          opts,
          opts.timeout || this._executor.defaultTimeout
        )
      } catch (err) {
        obs.endWithError(err)
        throw err
      }

      const { err, result } = await this._executor.lifecycle(
        (conn, req, cb) => conn.conversationalQueryBeginChat(req, cb),
        request,
        obs
      )
      if (err || !result) {
        const failure = err ?? new CouchbaseError('BEGIN CHAT failed.')
        obs.endWithError(failure)
        throw failure
      }

      obs.end()
      return new ConversationalQueryChat(
        this._executor,
        this._cluster,
        result.next_handle.chat_id,
        result.next_handle.owner || null,
        inputs
      )
    })()
  }

  /**
   * Creates a chat object for an existing chat from its handle. Nothing is
   * sent to the server, and the chat is not checked.
   *
   * The new chat uses only the model and credential provided in the options.
   * It does not use the model and credential that were previously provided.
   * If the chat needs a model or credential and they are not provided, a
   * later ask or summarizing pause may fail.
   *
   * A handle of an ended chat can still be attached, but the chat cannot
   * continue.
   *
   * @param handle The chat's handle.
   * @param options Optional parameters for this operation.
   */
  attachChat(
    handle: ConversationalQueryChatHandle,
    options?: ConversationalAttachChatOptions
  ): ConversationalQueryChat {
    if (!(handle instanceof ConversationalQueryChatHandle)) {
      throw new InvalidArgumentError(
        new Error('handle must be a ConversationalQueryChatHandle.')
      )
    }
    const opts = options ?? {}
    const inputs = captureModelInputs(opts.model, opts.credential)
    return new ConversationalQueryChat(
      this._executor,
      this._cluster,
      handle.chatId,
      handle.owner,
      inputs
    )
  }
}

// Kept off the instance, so that nothing which walks the chat (inspect,
// JSON.stringify, a logger) can reach the model configuration or credential.
const CHAT_MODEL_INPUTS = new WeakMap<ConversationalQueryChat, ModelInputs>()

/**
 * A chat with Conversational Query. Its requests go to the Query node that
 * owns the chat.
 *
 * Operations may run concurrently without corrupting the chat's state, but
 * their order is not guaranteed. Serialize pause, resume and end on the same
 * chat, across chat objects too.
 *
 * A {@link ConversationalChatCurrentlyUnavailableError} does not mean the chat
 * has ended: {@link ConversationalQueryChat.resume} may recover it. Do not
 * blindly repeat an ask, or a pause, resume or end, whose outcome is unknown,
 * for example after a timeout.
 *
 * With a Capella credential, when an ask or summarizing pause sends neither a
 * model provider nor a model name, Query may reuse the chat's previous
 * provider and model.
 *
 * @category Conversational Query
 */
export class ConversationalQueryChat {
  private _executor: ConversationalQueryExecutor
  private _cluster: Cluster
  private _chatId: string
  private _owner: string | null
  private _closed: boolean

  /**
   * @internal
   */
  constructor(
    executor: ConversationalQueryExecutor,
    cluster: Cluster,
    chatId: string,
    owner: string | null,
    inputs: ModelInputs
  ) {
    this._executor = executor
    this._cluster = cluster
    this._chatId = chatId
    this._owner = owner
    this._closed = false
    CHAT_MODEL_INPUTS.set(this, inputs)
  }

  /**
   * Returns a snapshot of the chat's handle. Save a new one after
   * beginChat, pause and resume.
   *
   * @throws {@link InvalidArgumentError} When the chat has ended.
   */
  handle(): ConversationalQueryChatHandle {
    this._checkOpen()
    return new ConversationalQueryChatHandle(this._chatId, this._owner)
  }

  /**
   * Sends a prompt to the chat.
   *
   * @param prompt The natural-language prompt.
   * @param options Optional parameters for this operation.
   */
  ask<TRow = any>(
    prompt: string,
    options?: ConversationalAskOptions
  ): ConversationalQueryPromise<TRow> {
    const opts = options ?? {}
    const obs = startObs(
      this._cluster,
      ConversationalQueryOp.Ask,
      opts.parentSpan
    )

    let request
    try {
      this._checkOpen()
      const timeout = opts.timeout || this._executor.defaultTimeout
      request = buildAskRequest(
        this._cppHandle(),
        prompt,
        opts,
        this._inputs,
        queryControlsToCpp(opts, timeout)
      )
    } catch (err) {
      return failedStream<TRow>(err as Error, obs)
    }

    return this._executor.stream<TRow, typeof request>(
      (conn, req, cb) => conn.conversationalQueryAsk(req, cb),
      request,
      obs,
      opts.signal
    )
  }

  /**
   * Pauses the chat. Query saves it, and the chat no longer has an owner
   * until it is resumed.
   *
   * Pausing and resuming have server prerequisites, including the server
   * edition and metadata storage; see the Couchbase Server documentation.
   *
   * @param options Optional parameters for this operation.
   */
  pause(options?: ConversationalPauseOptions): Promise<ConversationalMetaData> {
    const opts = options ?? {}
    return this._lifecycle(
      ConversationalQueryOp.Pause,
      opts,
      (handle, timeout) =>
        buildPauseRequest(handle, opts, this._inputs, timeout),
      (conn, req, cb) => conn.conversationalQueryPause(req, cb)
    )
  }

  /**
   * Resumes a paused chat on a Query node, which then owns it. Allowed even
   * when the chat has an owner, since that information may be stale.
   *
   * Pausing and resuming have server prerequisites, including the server
   * edition and metadata storage; see the Couchbase Server documentation.
   *
   * @param options Optional parameters for this operation.
   */
  resume(
    options?: ConversationalResumeOptions
  ): Promise<ConversationalMetaData> {
    const opts = options ?? {}
    return this._lifecycle(
      ConversationalQueryOp.Resume,
      opts,
      (handle, timeout) => buildResumeRequest(handle, timeout),
      (conn, req, cb) => conn.conversationalQueryResume(req, cb)
    )
  }

  /**
   * Ends a live chat. The chat object is then closed. End does not delete a
   * paused chat: resume it first.
   *
   * @param options Optional parameters for this operation.
   */
  end(options?: ConversationalEndOptions): Promise<ConversationalMetaData> {
    const opts = options ?? {}
    return this._lifecycle(
      ConversationalQueryOp.End,
      opts,
      (handle, timeout) => buildEndRequest(handle, timeout),
      (conn, req, cb) => conn.conversationalQueryEnd(req, cb),
      () => {
        this._closed = true
      }
    )
  }

  /**
   * @internal
   */
  async _lifecycle<TRequest>(
    operation: Exclude<LifecycleOperation, ConversationalQueryOp.BeginChat>,
    opts: {
      timeout?: number
      parentSpan?: ConversationalPauseOptions['parentSpan']
    },
    build: (
      handle: CppConversationalQueryChatHandle,
      timeout: number
    ) => TRequest,
    send: (
      conn: CppConnection,
      request: TRequest & CppObservableRequest,
      callback: LifecycleCallback
    ) => void,
    succeeded?: () => void
  ): Promise<ConversationalMetaData> {
    const obs = startObs(this._cluster, operation, opts.parentSpan)
    let request: TRequest
    try {
      this._checkOpen()
      request = build(
        this._cppHandle(),
        opts.timeout || this._executor.defaultTimeout
      )
    } catch (err) {
      obs.endWithError(err)
      throw err
    }

    const { err, result } = await this._executor.lifecycle(send, request, obs)
    if (result) {
      this._owner = result.next_handle.owner || null
    }
    if (err || !result) {
      const failure = err ?? new CouchbaseError('The chat operation failed.')
      obs.endWithError(failure)
      throw failure
    }

    succeeded?.()
    obs.end()
    return metaDataFromCpp(result.meta, result.fields)
  }

  /**
   * @internal
   */
  get _inputs(): ModelInputs {
    return CHAT_MODEL_INPUTS.get(this) as ModelInputs
  }

  /**
   * @internal
   */
  _cppHandle(): CppConversationalQueryChatHandle {
    return chatHandleToCpp(this._chatId, this._owner)
  }

  /**
   * @internal
   */
  _checkOpen(): void {
    if (this._closed) {
      throw new InvalidArgumentError(new Error('The chat has ended.'))
    }
  }

  /**
   * @internal
   */
  toJSON(): Record<string, any> {
    return { chatId: this._chatId, owner: this._owner, closed: this._closed }
  }

  /**
   * @internal
   */
  [inspect.custom](): string {
    return `ConversationalQueryChat ${inspect(this.toJSON())}`
  }
}
