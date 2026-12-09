import type {
  EncodedMutateInSpec,
  KvAppendRequest,
  KvCounterRequest,
  KvGetAndLockRequest,
  KvGetAndTouchRequest,
  KvGetRequest,
  KvInsertRequest,
  KvLookupInReplicaRequest,
  KvLookupInRequest,
  KvMutateInRequest,
  KvPrependRequest,
  KvRemoveRequest,
  KvReplaceRequest,
  KvReplicaReadRequest,
  KvRequest,
  KvScanRequest,
  KvTouchRequest,
  KvUnlockRequest,
  KvUpsertRequest,
} from './backends'
import {
  IncrementOptions,
  DecrementOptions,
  AppendOptions,
  PrependOptions,
  BinaryCollection,
} from './binarycollection'
import binding, {
  CppDocumentId,
  CppConnection,
  zeroCas,
  CppImplSubdocCommand,
  CppScanIterator,
  CppRangeScanOrchestratorOptions,
  CppError,
  CppWrapperSdkSpan,
} from './binding'
import {
  casToCpp,
  durabilityToCpp,
  errorFromCpp,
  lookupInSpecToCpp,
  mutateInSpecToCpp,
  mutationStateToCpp,
  persistToToCpp,
  readPreferenceToCpp,
  replicateToToCpp,
  scanTypeToCpp,
  storeSemanticToCpp,
  subdocumentStatusFromCpp,
} from './bindingutilities'
import { Cluster } from './cluster'
import {
  CounterResult,
  ExistsResult,
  GetReplicaResult,
  GetResult,
  LookupInResult,
  LookupInResultEntry,
  LookupInReplicaResult,
  MutateInResult,
  MutateInResultEntry,
  MutationResult,
  ScanResult,
} from './crudoptypes'
import {
  CouchbaseList,
  CouchbaseMap,
  CouchbaseQueue,
  CouchbaseSet,
} from './datastructures'
import {
  DocumentNotFoundError,
  DocumentNotFoundOnReplicaError,
  InvalidArgumentError,
} from './errors'
import { DurabilityLevel, ReadPreference, StoreSemantics } from './generaltypes'
import { MutationState } from './mutationstate'
import { wrapObservableBindingCall } from './observability'
import {
  isNoopObservabilityInstruments,
  ObservableRequestHandler,
} from './observabilityhandler'
import { KeyValueOp, ObservabilityInstruments } from './observabilitytypes'
import { CollectionQueryIndexManager } from './queryindexmanager'
import { RangeScan, SamplingScan, PrefixScan } from './rangeScan'
import { Scope } from './scope'
import { LookupInMacro, LookupInSpec, MutateInSpec } from './sdspecs'
import { SdUtils } from './sdutils'
import {
  StreamableReplicasPromise,
  StreamableScanPromise,
} from './streamablepromises'
import { RequestSpan } from './tracing'
import { ThresholdLoggingTracer } from './thresholdlogging'
import { Transcoder } from './transcoders'
import {
  parseExpiry,
  NodeCallback,
  PromiseHelper,
  CasInput,
  callbackOf,
  durabilityLevelOf,
  optionsOf,
  runOnBackend,
} from './utilities'

/**
 * The RFC 73 attributes the binding sets on a range scan's span. The core
 * passes none of them to its children.
 */
const RANGE_SCAN_SPAN_ATTRIBUTES = [
  'scan_type',
  'from_term',
  'to_term',
  'without_content',
  'limit',
  'seed',
  'num_partitions',
] as const

/**
 * @category Key-Value
 */
export interface GetOptions {
  /**
   * Specifies a list of fields within the document which should be fetched.
   * This allows for easy retrieval of select fields without incurring the
   * overhead of fetching the whole document.
   */
  project?: string[]

  /**
   * Indicates that the expiry of the document should be fetched alongside
   * the data itself.
   */
  withExpiry?: boolean

  /**
   * Specifies an explicit transcoder to use for this specific operation.
   */
  transcoder?: Transcoder

  /**
   * The timeout for this operation, represented in milliseconds.
   */
  timeout?: number

  /**
   * Specifies the parent span for this specific operation.
   */
  parentSpan?: RequestSpan
}

/**
 * @category Key-Value
 */
export interface ExistsOptions {
  /**
   * The timeout for this operation, represented in milliseconds.
   */
  timeout?: number

  /**
   * Specifies the parent span for this specific operation.
   */
  parentSpan?: RequestSpan
}

/**
 * @category Key-Value
 */
export interface InsertOptions {
  /**
   * Specifies the expiry time for the document.
   *
   * The expiry can be provided as:
   * - A `number` of seconds relative to the current time.
   * - A `Date` object for an absolute expiry time.
   *
   * **IMPORTANT:** To use a Unix timestamp for expiry, construct a Date from it ( new Date(UNIX_TIMESTAMP * 1000) ).
   */
  expiry?: number | Date

  /**
   * Specifies the level of synchronous durability for this operation.
   */
  durabilityLevel?: DurabilityLevel

  /**
   * Specifies the number of nodes this operation should be persisted to
   * before it is considered successful.  Note that this option is mutually
   * exclusive of {@link durabilityLevel}.
   */
  durabilityPersistTo?: number

  /**
   * Specifies the number of nodes this operation should be replicated to
   * before it is considered successful.  Note that this option is mutually
   * exclusive of {@link durabilityLevel}.
   */
  durabilityReplicateTo?: number

  /**
   * Specifies an explicit transcoder to use for this specific operation.
   */
  transcoder?: Transcoder

  /**
   * The timeout for this operation, represented in milliseconds.
   */
  timeout?: number

  /**
   * Specifies the parent span for this specific operation.
   */
  parentSpan?: RequestSpan
}

/**
 * @category Key-Value
 */
export interface UpsertOptions {
  /**
   * Specifies the expiry time for the document.
   *
   * The expiry can be provided as:
   * - A `number` of seconds relative to the current time.
   * - A `Date` object for an absolute expiry time.
   *
   * **IMPORTANT:** To use a Unix timestamp for expiry, construct a Date from it ( new Date(UNIX_TIMESTAMP * 1000) ).
   */
  expiry?: number | Date

  /**
   * Specifies that any existing expiry on the document should be preserved.
   */
  preserveExpiry?: boolean

  /**
   * Specifies the level of synchronous durability for this operation.
   */
  durabilityLevel?: DurabilityLevel

  /**
   * Specifies the number of nodes this operation should be persisted to
   * before it is considered successful.  Note that this option is mutually
   * exclusive of {@link durabilityLevel}.
   */
  durabilityPersistTo?: number

  /**
   * Specifies the number of nodes this operation should be replicated to
   * before it is considered successful.  Note that this option is mutually
   * exclusive of {@link durabilityLevel}.
   */
  durabilityReplicateTo?: number

  /**
   * Specifies an explicit transcoder to use for this specific operation.
   */
  transcoder?: Transcoder

  /**
   * The timeout for this operation, represented in milliseconds.
   */
  timeout?: number

  /**
   * Specifies the parent span for this specific operation.
   */
  parentSpan?: RequestSpan
}

/**
 * @category Key-Value
 */
export interface ReplaceOptions {
  /**
   * Specifies the expiry time for the document.
   *
   * The expiry can be provided as:
   * - A `number` of seconds relative to the current time (recommended).
   * - A `Date` object for an absolute expiry time.
   *
   * **IMPORTANT:** To use a Unix timestamp for expiry, construct a Date from it ( new Date(UNIX_TIMESTAMP * 1000) ).
   */
  expiry?: number | Date

  /**
   * Specifies that any existing expiry on the document should be preserved.
   */
  preserveExpiry?: boolean

  /**
   * If specified, indicates that operation should be failed if the CAS
   * has changed from this value, indicating that the document has changed.
   */
  cas?: CasInput

  /**
   * Specifies the level of synchronous durability for this operation.
   */
  durabilityLevel?: DurabilityLevel

  /**
   * Specifies the number of nodes this operation should be persisted to
   * before it is considered successful.  Note that this option is mutually
   * exclusive of {@link durabilityLevel}.
   */
  durabilityPersistTo?: number

  /**
   * Specifies the number of nodes this operation should be replicated to
   * before it is considered successful.  Note that this option is mutually
   * exclusive of {@link durabilityLevel}.
   */
  durabilityReplicateTo?: number

  /**
   * Specifies an explicit transcoder to use for this specific operation.
   */
  transcoder?: Transcoder

  /**
   * The timeout for this operation, represented in milliseconds.
   */
  timeout?: number

  /**
   * Specifies the parent span for this specific operation.
   */
  parentSpan?: RequestSpan
}

/**
 * @category Key-Value
 */
export interface RemoveOptions {
  /**
   * If specified, indicates that operation should be failed if the CAS
   * has changed from this value, indicating that the document has changed.
   */
  cas?: CasInput

  /**
   * Specifies the level of synchronous durability for this operation.
   */
  durabilityLevel?: DurabilityLevel

  /**
   * Specifies the number of nodes this operation should be persisted to
   * before it is considered successful.  Note that this option is mutually
   * exclusive of {@link durabilityLevel}.
   */
  durabilityPersistTo?: number

  /**
   * Specifies the number of nodes this operation should be replicated to
   * before it is considered successful.  Note that this option is mutually
   * exclusive of {@link durabilityLevel}.
   */
  durabilityReplicateTo?: number

  /**
   * The timeout for this operation, represented in milliseconds.
   */
  timeout?: number

  /**
   * Specifies the parent span for this specific operation.
   */
  parentSpan?: RequestSpan
}

/**
 * The position of a replica in a document's replica chain.
 *
 * @category Key-Value
 */
export enum ReplicaIndex {
  /**
   * The first replica.
   */
  First = 0,

  /**
   * The second replica.
   */
  Second = 1,

  /**
   * The third replica.
   */
  Third = 2,
}

/**
 * @category Key-Value
 */
export interface GetReplicaStrategyFromIndexOptions {
  /**
   * When the requested replica is out of bounds or currently unavailable, read
   * the next available replica instead, wrapping around the replica chain.
   * Defaults to false.
   */
  wrap?: boolean
}

/**
 * Selects the replica that {@link Collection.getReplica} reads from.
 *
 * @category Key-Value
 */
export abstract class GetReplicaStrategy {
  /**
   * Reads from the replica at the given index.
   *
   * @param replicaIndex The replica to read from.
   * @param options Optional parameters for this strategy.
   */
  static fromIndex(
    replicaIndex: ReplicaIndex,
    options?: GetReplicaStrategyFromIndexOptions
  ): GetReplicaStrategyFromIndex {
    return new GetReplicaStrategyFromIndex(replicaIndex, options?.wrap ?? false)
  }
}

/**
 * Reads from the replica at a given index.
 *
 * @see {@link GetReplicaStrategy.fromIndex}
 * @category Key-Value
 */
export class GetReplicaStrategyFromIndex extends GetReplicaStrategy {
  /**
   * The replica to read from.
   */
  readonly replicaIndex: ReplicaIndex

  /**
   * Whether to wrap around the available replicas.
   */
  readonly wrap: boolean

  /**
   * @internal
   */
  constructor(replicaIndex: ReplicaIndex, wrap: boolean) {
    super()
    if (!Number.isInteger(replicaIndex) || replicaIndex < 0) {
      throw new InvalidArgumentError(
        new Error('replicaIndex must be a non-negative integer.')
      )
    }
    if (typeof wrap !== 'boolean') {
      throw new InvalidArgumentError(new Error('wrap must be a boolean.'))
    }
    this.replicaIndex = replicaIndex
    this.wrap = wrap
  }
}

/**
 * @category Key-Value
 */
export interface GetReplicaOptions {
  /**
   * Specifies an explicit transcoder to use for this specific operation.
   */
  transcoder?: Transcoder

  /**
   * The timeout for this operation, represented in milliseconds.
   */
  timeout?: number

  /**
   * Specifies the parent span for this specific operation.
   */
  parentSpan?: RequestSpan
}

/**
 * @category Key-Value
 */
export interface GetAnyReplicaOptions {
  /**
   * Specifies an explicit transcoder to use for this specific operation.
   */
  transcoder?: Transcoder

  /**
   * The timeout for this operation, represented in milliseconds.
   */
  timeout?: number

  /**
   * Specifies how replica nodes will be filtered.
   */
  readPreference?: ReadPreference

  /**
   * Specifies the parent span for this specific operation.
   */
  parentSpan?: RequestSpan
}

/**
 * @category Key-Value
 */
export interface GetAllReplicasOptions {
  /**
   * Specifies an explicit transcoder to use for this specific operation.
   */
  transcoder?: Transcoder

  /**
   * The timeout for this operation, represented in milliseconds.
   */
  timeout?: number

  /**
   * Specifies how replica nodes will be filtered.
   */
  readPreference?: ReadPreference

  /**
   * Specifies the parent span for this specific operation.
   */
  parentSpan?: RequestSpan
}

/**
 * @category Key-Value
 */
export interface TouchOptions {
  /**
   * Specifies the level of synchronous durability for this operation.
   */
  durabilityLevel?: DurabilityLevel

  /**
   * The timeout for this operation, represented in milliseconds.
   */
  timeout?: number

  /**
   * Specifies the parent span for this specific operation.
   */
  parentSpan?: RequestSpan
}

/**
 * @category Key-Value
 */
export interface GetAndTouchOptions {
  /**
   * Specifies an explicit transcoder to use for this specific operation.
   */
  transcoder?: Transcoder

  /**
   * The timeout for this operation, represented in milliseconds.
   */
  timeout?: number

  /**
   * Specifies the parent span for this specific operation.
   */
  parentSpan?: RequestSpan
}

/**
 * @category Key-Value
 */
export interface GetAndLockOptions {
  /**
   * Specifies an explicit transcoder to use for this specific operation.
   */
  transcoder?: Transcoder

  /**
   * The timeout for this operation, represented in milliseconds.
   */
  timeout?: number

  /**
   * Specifies the parent span for this specific operation.
   */
  parentSpan?: RequestSpan
}

/**
 * @category Key-Value
 */
export interface UnlockOptions {
  /**
   * The timeout for this operation, represented in milliseconds.
   */
  timeout?: number

  /**
   * Specifies the parent span for this specific operation.
   */
  parentSpan?: RequestSpan
}

/**
 * @category Key-Value
 */
export interface LookupInOptions {
  /**
   * The timeout for this operation, represented in milliseconds.
   */
  timeout?: number

  /**
   * For internal use only - allows access to deleted documents that are in 'tombstone' form
   *
   * @internal
   */
  accessDeleted?: boolean

  /**
   * Specifies the parent span for this specific operation.
   */
  parentSpan?: RequestSpan
}

/**
 * @category Key-Value
 */
export interface LookupInAnyReplicaOptions {
  /**
   * The timeout for this operation, represented in milliseconds.
   */
  timeout?: number

  /**
   * Specifies how replica nodes will be filtered.
   */
  readPreference?: ReadPreference

  /**
   * Specifies the parent span for this specific operation.
   */
  parentSpan?: RequestSpan
}

/**
 * @category Key-Value
 */
export interface LookupInAllReplicasOptions {
  /**
   * The timeout for this operation, represented in milliseconds.
   */
  timeout?: number

  /**
   * Specifies how replica nodes will be filtered.
   */
  readPreference?: ReadPreference

  /**
   * Specifies the parent span for this specific operation.
   */
  parentSpan?: RequestSpan
}

/**
 * @category Key-Value
 */
export interface MutateInOptions {
  /**
   * Specifies the expiry time for the document.
   *
   * The expiry can be provided as:
   * - A `number` of seconds relative to the current time (recommended).
   * - A `Date` object for an absolute expiry time.
   *
   * **IMPORTANT:** To use a Unix timestamp for expiry, construct a Date from it ( new Date(UNIX_TIMESTAMP * 1000) ).
   */
  expiry?: number | Date

  /**
   * Specifies that any existing expiry on the document should be preserved.
   */
  preserveExpiry?: boolean

  /**
   * If specified, indicates that operation should be failed if the CAS
   * has changed from this value, indicating that the document has changed.
   */
  cas?: CasInput

  /**
   * Specifies the level of synchronous durability for this operation.
   */
  durabilityLevel?: DurabilityLevel

  /**
   * Specifies the number of nodes this operation should be persisted to
   * before it is considered successful.  Note that this option is mutually
   * exclusive of {@link durabilityLevel}.
   */
  durabilityPersistTo?: number

  /**
   * Specifies the number of nodes this operation should be replicated to
   * before it is considered successful.  Note that this option is mutually
   * exclusive of {@link durabilityLevel}.
   */
  durabilityReplicateTo?: number

  /**
   * Specifies the store semantics to use for this operation.
   */
  storeSemantics?: StoreSemantics

  /**
   * The timeout for this operation, represented in milliseconds.
   */
  timeout?: number

  /**
   * Specifies whether the operation should be performed with upsert semantics,
   * creating the document if it does not already exist.
   *
   * @deprecated Use {@link MutateInOptions.storeSemantics} instead.
   */
  upsertDocument?: boolean

  /**
   * Specifies the parent span for this specific operation.
   */
  parentSpan?: RequestSpan
}

/**
 * @category Key-Value
 */
export interface ScanOptions {
  /**
   * Specifies an explicit transcoder to use for this specific operation.
   */
  transcoder?: Transcoder

  /**
   * The timeout for this operation, represented in milliseconds.
   */
  timeout?: number

  /**
   * If the scan should only return document ids.
   */
  idsOnly?: boolean

  /**
   * The limit applied to the number of bytes returned from the server
   * for each partition batch.
   */
  batchByteLimit?: number

  /**
   * The limit applied to the number of items returned from the server
   * for each partition batch.
   */
  batchItemLimit?: number

  /**
   * Specifies a MutationState which the scan should be consistent with.
   *
   * @see {@link MutationState}
   */
  consistentWith?: MutationState

  /**
   * Specifies the number of vBuckets which the client should scan in parallel.
   */
  concurrency?: number

  /**
   * Specifies the parent span for this specific operation.
   */
  parentSpan?: RequestSpan
}

/**
 * Exposes the operations which are available to be performed against a collection.
 * Namely the ability to perform KV operations.
 *
 * @category Core
 */
export class Collection {
  /**
   * @internal
   */
  static get DEFAULT_NAME(): string {
    return '_default'
  }

  private _scope: Scope
  private _name: string
  private _kvScanTimeout: number
  private _scanBatchItemLimit: number
  private _scanBatchByteLimit: number

  /**
  @internal
  */
  constructor(scope: Scope, collectionName: string) {
    this._scope = scope
    this._name = collectionName
    this._kvScanTimeout = 75000
    this._scanBatchByteLimit = 15000
    this._scanBatchItemLimit = 50
  }

  /**
  @internal
  */
  get conn(): CppConnection {
    return this._scope.conn
  }

  private get _conn(): CppConnection {
    return this._scope.conn
  }

  /**
  @internal
  */
  get cluster(): Cluster {
    return this._scope.bucket.cluster
  }

  /**
  @internal
  */
  get scope(): Scope {
    return this._scope
  }

  /**
  @internal
  */
  get transcoder(): Transcoder {
    return this._scope.transcoder
  }

  /**
   * @internal
   */
  get observabilityInstruments(): ObservabilityInstruments {
    return this._scope.bucket.cluster.observabilityInstruments
  }

  /**
  @internal
  */
  _mutationTimeout(options: {
    timeout?: number
    durabilityLevel?: DurabilityLevel
  }): number {
    if (options.timeout) {
      return options.timeout
    }
    const durabilityLevel = options.durabilityLevel
    if (
      durabilityLevel !== undefined &&
      durabilityLevel !== null &&
      durabilityLevel !== DurabilityLevel.None
    ) {
      return this.cluster.kvDurableTimeout
    }
    return this.cluster.kvTimeout
  }

  /**
   * @internal
   */
  _kvTimeout(options: { timeout?: number }): number {
    return options.timeout || this.cluster.kvTimeout
  }

  /**
   * @internal
   */
  _transcoder(options: { transcoder?: Transcoder }): Transcoder {
    return options.transcoder || this.transcoder
  }

  /**
   * Creates the observability handler for an operation, or returns null when
   * no tracer or meter is configured so the operation skips that work.
   *
   * @internal
   */
  _requestHandler(
    op: KeyValueOp,
    options: { parentSpan?: RequestSpan }
  ): ObservableRequestHandler | null {
    if (isNoopObservabilityInstruments(this.observabilityInstruments)) {
      return null
    }
    return new ObservableRequestHandler(
      op,
      this.observabilityInstruments,
      options.parentSpan
    )
  }

  /**
   * Encodes a document value, inside an encoding span when the operation has
   * one.
   *
   * @internal
   */
  _encode(
    value: any,
    transcoder: Transcoder,
    obsReqHandler: ObservableRequestHandler | null
  ): [Buffer, number] {
    if (obsReqHandler) {
      return obsReqHandler.maybeCreateEncodingSpan(() =>
        transcoder.encode(value)
      )
    }
    return transcoder.encode(value)
  }

  /**
   * Runs a request on the cluster's backend, ending the operation's span
   * with its outcome.
   *
   * @internal
   */
  _onBackend<T>(
    obsReqHandler: ObservableRequestHandler | null,
    run: () => Promise<T>,
    callback?: NodeCallback<T>
  ): Promise<T> {
    return runOnBackend(obsReqHandler, run, callback)
  }

  /**
   * @internal
   */
  _cppDocId(key: string): CppDocumentId {
    return {
      bucket: this.scope.bucket.name,
      scope: this.scope.name || '_default',
      collection: this.name || '_default',
      key: key,
    }
  }

  /**
   * @internal
   */
  _encodeDoc(
    transcoder: Transcoder,
    value: any,
    callback: (err: Error | null, bytes: Buffer, flags: number) => void
  ): void {
    try {
      const [bytesBuf, flagsOut] = transcoder.encode(value)
      callback(null, bytesBuf, flagsOut)
    } catch (e) {
      return callback(e as Error, Buffer.alloc(0), 0)
    }
  }

  /**
   * @internal
   */
  _decodeDoc(
    transcoder: Transcoder,
    bytes: Buffer,
    flags: number,
    callback: (err: Error | null, content: any) => void
  ): void {
    try {
      const content = transcoder.decode(bytes, flags)
      callback(null, content)
    } catch (e) {
      return callback(e as Error, null)
    }
  }

  /**
   * @internal
   */
  _subdocEncode(value: any): any {
    return Buffer.from(value)
  }

  /**
   * @internal
   */
  _subdocDecode(bytes: Buffer): any {
    try {
      return JSON.parse(bytes.toString('utf8'))
    } catch (_e) {
      // If we encounter a parse error, assume that we need
      // to return bytes instead of an object.
      return bytes
    }
  }

  /**
   * The name of the collection this Collection object references.
   */
  get name(): string {
    return this._name
  }

  /**
   * Retrieves the value of a document from the collection.
   *
   * @param key The document key to retrieve.
   * @param options Optional parameters for this operation.
   * @param callback A node-style callback to be invoked after execution.
   *   Deprecated: await the returned promise instead.
   */
  get(
    key: string,
    options?: GetOptions,
    callback?: NodeCallback<GetResult>
  ): Promise<GetResult> {
    callback = callbackOf(options, callback)
    options = optionsOf(options)

    const obsReqHandler = this._requestHandler(KeyValueOp.Get, options)

    try {
      const project = options.project
      const req: KvGetRequest = {
        id: this._cppDocId(key),
        timeout: this._kvTimeout(options),
        obs: obsReqHandler,
        transcoder: this._transcoder(options),
        project: !project
          ? undefined
          : Array.isArray(project)
            ? project
            : [project],
        withExpiry: options.withExpiry || false,
      }
      obsReqHandler?.setRequestKeyValueAttributes(req.id)

      const backend = this.cluster.backend
      if (backend) {
        return this._onBackend(
          obsReqHandler,
          () => backend.kv.get(req),
          callback
        )
      }

      if (req.project || req.withExpiry) {
        // Thread the span through a copy: the options object belongs to the
        // caller, and one reused across requests would otherwise carry a
        // finished request's span into the next call.
        return this._projectedGet(
          key,
          { ...options, parentSpan: obsReqHandler?.wrappedSpan },
          obsReqHandler,
          callback
        )
      }

      return PromiseHelper.wrapAsync(async () => {
        const [err, resp] = await wrapObservableBindingCall(
          this._conn.get.bind(this._conn),
          {
            id: req.id,
            timeout: req.timeout,
            partition: 0,
            opaque: 0,
          },
          obsReqHandler
        )

        if (err) {
          obsReqHandler?.endWithError(err)
          throw err
        }

        const toResult = () =>
          new GetResult({
            content: req.transcoder.decode(resp.value, resp.flags),
            cas: resp.cas,
          })
        return obsReqHandler ? obsReqHandler.endAfter(toResult) : toResult()
      }, callback)
    } catch (e) {
      obsReqHandler?.endWithError(e)
      throw e
    }
  }

  private _projectedGet(
    key: string,
    options: GetOptions,
    obsReqHandler: ObservableRequestHandler | null,
    callback?: NodeCallback<GetResult>
  ): Promise<GetResult> {
    let expiryStart = -1
    let projStart = -1
    let paths: string[] = []
    let spec: LookupInSpec[] = []
    let needReproject = false

    if (options.withExpiry) {
      expiryStart = spec.length
      spec.push(LookupInSpec.get(LookupInMacro.Expiry))
    }

    projStart = spec.length
    if (!options.project) {
      paths = ['']
      spec.push(LookupInSpec.get(''))
    } else {
      let projects = options.project
      if (!Array.isArray(projects)) {
        projects = [projects]
      }

      for (let i = 0; i < projects.length; ++i) {
        paths.push(projects[i])
        spec.push(LookupInSpec.get(projects[i]))
      }
    }

    // The following code relies on the projections being
    // the last segment of the specs array, this way we handle
    // an overburdened operation in a single area.
    if (spec.length > 16) {
      spec = spec.splice(0, projStart)
      spec.push(LookupInSpec.get(''))
      needReproject = true
    }

    return PromiseHelper.wrapAsync(async () => {
      let res
      try {
        res = await this.lookupIn(key, spec, {
          ...options,
        })
      } catch (e) {
        obsReqHandler?.endWithError(e)
        throw e
      }

      let content: any = null
      let expiry: number | undefined = undefined

      if (expiryStart >= 0) {
        const expiryRes = res.content[expiryStart]
        expiry = expiryRes.value
      }

      if (projStart >= 0) {
        content = {}
        if (!needReproject) {
          for (let i = 0; i < paths.length; ++i) {
            const projPath = paths[i]
            const projRes = res.content[projStart + i]
            if (!projRes.error) {
              content = SdUtils.insertByPath(content, projPath, projRes.value)
            }
          }
        } else {
          const reprojRes = res.content[projStart]
          for (let j = 0; j < paths.length; ++j) {
            const reprojPath = paths[j]
            const value = SdUtils.getByPath(reprojRes.value, reprojPath)
            if (value === undefined) {
              continue
            }
            content = SdUtils.insertByPath(content, reprojPath, value)
          }
        }
      }

      // The parent span is created w/in the get() operation
      obsReqHandler?.end()
      return new GetResult({
        content: content,
        cas: res.cas,
        expiryTime: expiry,
      })
    }, callback)
  }

  /**
   * Checks whether a specific document exists or not.
   *
   * @param key The document key to check for existence.
   * @param options Optional parameters for this operation.
   * @param callback A node-style callback to be invoked after execution.
   *   Deprecated: await the returned promise instead.
   */
  exists(
    key: string,
    options?: ExistsOptions,
    callback?: NodeCallback<ExistsResult>
  ): Promise<ExistsResult> {
    callback = callbackOf(options, callback)
    options = optionsOf(options)

    const obsReqHandler = this._requestHandler(KeyValueOp.Exists, options)
    try {
      const req: KvRequest = {
        id: this._cppDocId(key),
        timeout: this._kvTimeout(options),
        obs: obsReqHandler,
      }
      obsReqHandler?.setRequestKeyValueAttributes(req.id)

      const backend = this.cluster.backend
      if (backend) {
        return this._onBackend(
          obsReqHandler,
          () => backend.kv.exists(req),
          callback
        )
      }

      return PromiseHelper.wrapAsync(async () => {
        const [err, resp] = await wrapObservableBindingCall(
          this._conn.exists.bind(this._conn),
          {
            id: req.id,
            partition: 0,
            opaque: 0,
            timeout: req.timeout,
          },
          obsReqHandler
        )
        if (err) {
          obsReqHandler?.endWithError(err)
          throw err
        }

        obsReqHandler?.end()
        if (resp.deleted) {
          return new ExistsResult({
            cas: undefined,
            exists: false,
          })
        }

        return new ExistsResult({
          cas: resp.cas,
          exists: resp.document_exists,
        })
      }, callback)
    } catch (e) {
      obsReqHandler?.endWithError(e)
      throw e
    }
  }

  /**
   * A replica read's request, for the backend.
   *
   * @internal
   */
  _replicaReadRequest(
    key: string,
    obsReqHandler: ObservableRequestHandler | null,
    options: {
      transcoder?: Transcoder
      timeout?: number
      readPreference?: ReadPreference
    }
  ): KvReplicaReadRequest {
    const req: KvReplicaReadRequest = {
      id: this._cppDocId(key),
      timeout: this._kvTimeout(options),
      obs: obsReqHandler,
      transcoder: this._transcoder(options),
      readPreference: options.readPreference,
    }
    obsReqHandler?.setRequestKeyValueAttributes(req.id)
    return req
  }

  /**
   * A replica lookup-in's request, for the backend.
   *
   * @internal
   */
  _lookupInReplicaRequest(
    key: string,
    specs: LookupInSpec[],
    obsReqHandler: ObservableRequestHandler | null,
    options: {
      timeout?: number
      readPreference?: ReadPreference
    }
  ): KvLookupInReplicaRequest {
    const req: KvLookupInReplicaRequest = {
      id: this._cppDocId(key),
      timeout: this._kvTimeout(options),
      obs: obsReqHandler,
      specs,
      readPreference: options.readPreference,
    }
    obsReqHandler?.setRequestKeyValueAttributes(req.id)
    return req
  }

  /**
   * @internal
   */
  _getReplica(
    key: string,
    opType: KeyValueOp,
    obsReqHandler: ObservableRequestHandler | null,
    options: {
      transcoder?: Transcoder
      timeout?: number
      readPreference?: ReadPreference
      parentSpan?: RequestSpan
    },
    callback?: NodeCallback<GetReplicaResult[]>
  ): StreamableReplicasPromise<GetReplicaResult[], GetReplicaResult> {
    const cppDocId = this._cppDocId(key)
    obsReqHandler?.setRequestKeyValueAttributes(cppDocId)
    const readPreference = readPreferenceToCpp(options.readPreference)

    const emitter = new StreamableReplicasPromise<
      GetReplicaResult[],
      GetReplicaResult
    >((replicas: GetReplicaResult[]) => replicas)

    const transcoder = this._transcoder(options)
    const timeout = this._kvTimeout(options)

    if (opType == KeyValueOp.GetAllReplicas) {
      PromiseHelper.wrapAsync(async () => {
        const [err, resp] = await wrapObservableBindingCall(
          this._conn.getAllReplicas.bind(this._conn),
          {
            id: cppDocId,
            timeout: timeout,
            read_preference: readPreference,
          },
          obsReqHandler
        )

        if (err) {
          obsReqHandler?.endWithError(err)
          emitter.emit('error', err)
          emitter.emit('end')
          return
        }

        for (const replica of resp.entries) {
          try {
            const content = transcoder.decode(replica.value, replica.flags)
            emitter.emit(
              'replica',
              new GetReplicaResult({
                content: content,
                cas: replica.cas,
                isReplica: replica.replica,
              })
            )
          } catch (err) {
            obsReqHandler?.endWithError(err)
            emitter.emit('error', err)
            emitter.emit('end')
            return
          }
        }
        obsReqHandler?.end()
        emitter.emit('end')
      })
    } else {
      PromiseHelper.wrapAsync(async () => {
        const [err, resp] = await wrapObservableBindingCall(
          this._conn.getAnyReplica.bind(this._conn),
          {
            id: cppDocId,
            timeout: timeout,
            read_preference: readPreference,
          },
          obsReqHandler
        )

        if (err) {
          obsReqHandler?.endWithError(err)
          emitter.emit('error', err)
          emitter.emit('end')
          return
        }

        try {
          const content = transcoder.decode(resp.value, resp.flags)
          emitter.emit(
            'replica',
            new GetReplicaResult({
              content: content,
              cas: resp.cas,
              isReplica: resp.replica,
            })
          )
        } catch (err) {
          obsReqHandler?.endWithError(err)
          emitter.emit('error', err)
          emitter.emit('end')
          return
        }
        obsReqHandler?.end()
        emitter.emit('end')
      })
    }
    return PromiseHelper.wrapAsync(() => emitter, callback)
  }

  /**
   * Retrieves the value of the document from any of the available replicas.  This
   * will return as soon as the first response is received from any replica node.
   *
   * @param key The document key to retrieve.
   * @param options Optional parameters for this operation.
   * @param callback A node-style callback to be invoked after execution.
   *   Deprecated: await the returned promise instead.
   */
  getAnyReplica(
    key: string,
    options?: GetAnyReplicaOptions,
    callback?: NodeCallback<GetReplicaResult>
  ): Promise<GetReplicaResult> {
    callback = callbackOf(options, callback)
    options = optionsOf(options)
    const obsReqHandler = this._requestHandler(
      KeyValueOp.GetAnyReplica,
      options
    )
    try {
      const backend = this.cluster.backend
      if (backend) {
        const req = this._replicaReadRequest(key, obsReqHandler, options)
        return this._onBackend(
          obsReqHandler,
          () => backend.kv.getAnyReplica(req),
          callback
        )
      }

      const replicas = this._getReplica(
        key,
        KeyValueOp.GetAnyReplica,
        obsReqHandler,
        options
      )
      return PromiseHelper.wrapAsync(async () => (await replicas)[0], callback)
    } catch (e) {
      obsReqHandler?.endWithError(e)
      throw e
    }
  }

  /**
   * Retrieves the value of the document from the replica selected by the given
   * strategy.
   *
   * @param key The document key to retrieve.
   * @param strategy Selects the replica to read from.
   * @param options Optional parameters for this operation.
   * @param callback A node-style callback to be invoked after execution.
   *   Deprecated: await the returned promise instead.
   */
  getReplica(
    key: string,
    strategy: GetReplicaStrategy,
    options?: GetReplicaOptions,
    callback?: NodeCallback<GetReplicaResult>
  ): Promise<GetReplicaResult> {
    callback = callbackOf(options, callback)
    options = optionsOf(options)

    const obsReqHandler = this._requestHandler(KeyValueOp.GetReplica, options)

    try {
      const cppDocId = this._cppDocId(key)
      obsReqHandler?.setRequestKeyValueAttributes(cppDocId)

      if (!(strategy instanceof GetReplicaStrategyFromIndex)) {
        throw new InvalidArgumentError(
          new Error('strategy must be created by GetReplicaStrategy.fromIndex.')
        )
      }

      const transcoder = this._transcoder(options)
      const timeout = this._kvTimeout(options)

      return PromiseHelper.wrapAsync(async () => {
        const [err, resp] = await wrapObservableBindingCall(
          this._conn.getReplica.bind(this._conn),
          {
            id: cppDocId,
            timeout,
            partition: 0,
            opaque: 0,
            selection: {
              replica_index: strategy.replicaIndex,
              wrap: strategy.wrap,
            },
          },
          obsReqHandler
        )

        if (err) {
          // The core reports a missing document as a plain document_not_found.
          const replicaErr =
            err instanceof DocumentNotFoundError &&
            !(err instanceof DocumentNotFoundOnReplicaError)
              ? new DocumentNotFoundOnReplicaError(err, err.context)
              : err
          obsReqHandler?.endWithError(replicaErr)
          throw replicaErr
        }

        const toResult = () =>
          new GetReplicaResult({
            content: transcoder.decode(resp.value, resp.flags),
            cas: resp.cas,
            isReplica: true,
          })
        return obsReqHandler ? obsReqHandler.endAfter(toResult) : toResult()
      }, callback)
    } catch (e) {
      obsReqHandler?.endWithError(e)
      throw e
    }
  }

  /**
   * Retrieves the value of the document from all available replicas.  Note that
   * as replication is asynchronous, each node may return a different value.
   *
   * @param key The document key to retrieve.
   * @param options Optional parameters for this operation.
   * @param callback A node-style callback to be invoked after execution.
   *   Deprecated: await the returned promise instead.
   */
  getAllReplicas(
    key: string,
    options?: GetAllReplicasOptions,
    callback?: NodeCallback<GetReplicaResult[]>
  ): Promise<GetReplicaResult[]> {
    callback = callbackOf(options, callback)
    options = optionsOf(options)
    const obsReqHandler = this._requestHandler(
      KeyValueOp.GetAllReplicas,
      options
    )
    try {
      const backend = this.cluster.backend
      if (backend) {
        const req = this._replicaReadRequest(key, obsReqHandler, options)
        return this._onBackend(
          obsReqHandler,
          () => backend.kv.getAllReplicas(req),
          callback
        )
      }

      return this._getReplica(
        key,
        KeyValueOp.GetAllReplicas,
        obsReqHandler,
        options,
        callback
      )
    } catch (e) {
      obsReqHandler?.endWithError(e)
      throw e
    }
  }

  /**
   * Inserts a new document to the collection, failing if the document already exists.
   *
   * @param key The document key to insert.
   * @param value The value of the document to insert.
   * @param options Optional parameters for this operation.
   * @param callback A node-style callback to be invoked after execution.
   *   Deprecated: await the returned promise instead.
   */
  insert(
    key: string,
    value: any,
    options?: InsertOptions,
    callback?: NodeCallback<MutationResult>
  ): Promise<MutationResult> {
    callback = callbackOf(options, callback)
    options = optionsOf(options)

    const obsReqHandler = this._requestHandler(KeyValueOp.Insert, options)

    try {
      const id = this._cppDocId(key)
      const durability = durabilityLevelOf(options.durabilityLevel)
      const expiry = parseExpiry(options.expiry)
      const transcoder = this._transcoder(options)
      const timeout = this._mutationTimeout(options)

      obsReqHandler?.setRequestKeyValueAttributes(id, durability)
      const [bytesBuf, flags] = this._encode(value, transcoder, obsReqHandler)

      const req: KvInsertRequest = {
        id,
        timeout,
        obs: obsReqHandler,
        value: bytesBuf,
        flags,
        expiry,
        durabilityLevel: durability ?? DurabilityLevel.None,
        persistTo: options.durabilityPersistTo,
        replicateTo: options.durabilityReplicateTo,
      }

      const backend = this.cluster.backend
      if (backend) {
        return this._onBackend(
          obsReqHandler,
          () => backend.kv.insert(req),
          callback
        )
      }

      const cppDurability = durabilityToCpp(req.durabilityLevel)
      const insertReq = {
        id: req.id,
        value: req.value,
        flags: req.flags,
        expiry: req.expiry,
        timeout: req.timeout,
        partition: 0,
        opaque: 0,
      }

      return PromiseHelper.wrapAsync(async () => {
        let err = null
        let resp = null
        if (req.persistTo || req.replicateTo) {
          ;[err, resp] = await wrapObservableBindingCall(
            this._conn.insertWithLegacyDurability.bind(this._conn),
            {
              ...insertReq,
              persist_to: persistToToCpp(req.persistTo),
              replicate_to: replicateToToCpp(req.replicateTo),
            },
            obsReqHandler
          )
        } else {
          ;[err, resp] = await wrapObservableBindingCall(
            this._conn.insert.bind(this._conn),
            {
              ...insertReq,
              durability_level: cppDurability,
            },
            obsReqHandler
          )
        }

        if (err) {
          obsReqHandler?.endWithError(err)
          throw err
        }
        obsReqHandler?.end()
        return new MutationResult({
          cas: resp.cas,
          token: resp.token,
        })
      }, callback)
    } catch (e) {
      obsReqHandler?.endWithError(e)
      throw e
    }
  }

  /**
   * Upserts a document to the collection.  This operation succeeds whether or not the
   * document already exists.
   *
   * @param key The document key to upsert.
   * @param value The new value for the document.
   * @param options Optional parameters for this operation.
   * @param callback A node-style callback to be invoked after execution.
   *   Deprecated: await the returned promise instead.
   */
  upsert(
    key: string,
    value: any,
    options?: UpsertOptions,
    callback?: NodeCallback<MutationResult>
  ): Promise<MutationResult> {
    callback = callbackOf(options, callback)
    options = optionsOf(options)

    const obsReqHandler = this._requestHandler(KeyValueOp.Upsert, options)

    try {
      const id = this._cppDocId(key)
      const durability = durabilityLevelOf(options.durabilityLevel)
      const expiry = parseExpiry(options.expiry)
      const transcoder = this._transcoder(options)
      const timeout = this._mutationTimeout(options)

      obsReqHandler?.setRequestKeyValueAttributes(id, durability)
      const [bytesBuf, flags] = this._encode(value, transcoder, obsReqHandler)

      const req: KvUpsertRequest = {
        id,
        timeout,
        obs: obsReqHandler,
        value: bytesBuf,
        flags,
        expiry,
        preserveExpiry: options.preserveExpiry || false,
        durabilityLevel: durability ?? DurabilityLevel.None,
        persistTo: options.durabilityPersistTo,
        replicateTo: options.durabilityReplicateTo,
      }

      const backend = this.cluster.backend
      if (backend) {
        return this._onBackend(
          obsReqHandler,
          () => backend.kv.upsert(req),
          callback
        )
      }

      const cppDurability = durabilityToCpp(req.durabilityLevel)
      const upsertReq = {
        id: req.id,
        value: req.value,
        flags: req.flags,
        expiry: req.expiry,
        preserve_expiry: req.preserveExpiry,
        timeout: req.timeout,
        partition: 0,
        opaque: 0,
      }

      return PromiseHelper.wrapAsync(async () => {
        let err = null
        let resp = null
        if (req.persistTo || req.replicateTo) {
          ;[err, resp] = await wrapObservableBindingCall(
            this._conn.upsertWithLegacyDurability.bind(this._conn),
            {
              ...upsertReq,
              persist_to: persistToToCpp(req.persistTo),
              replicate_to: replicateToToCpp(req.replicateTo),
            },
            obsReqHandler
          )
        } else {
          ;[err, resp] = await wrapObservableBindingCall(
            this._conn.upsert.bind(this._conn),
            {
              ...upsertReq,
              durability_level: cppDurability,
            },
            obsReqHandler
          )
        }

        if (err) {
          obsReqHandler?.endWithError(err)
          throw err
        }
        obsReqHandler?.end()
        return new MutationResult({
          cas: resp.cas,
          token: resp.token,
        })
      }, callback)
    } catch (e) {
      obsReqHandler?.endWithError(e)
      throw e
    }
  }

  /**
   * Replaces the value of an existing document.  Failing if the document does not exist.
   *
   * @param key The document key to replace.
   * @param value The new value for the document.
   * @param options Optional parameters for this operation.
   * @param callback A node-style callback to be invoked after execution.
   *   Deprecated: await the returned promise instead.
   */
  replace(
    key: string,
    value: any,
    options?: ReplaceOptions,
    callback?: NodeCallback<MutationResult>
  ): Promise<MutationResult> {
    callback = callbackOf(options, callback)
    options = optionsOf(options)

    const obsReqHandler = this._requestHandler(KeyValueOp.Replace, options)

    try {
      const id = this._cppDocId(key)
      const durability = durabilityLevelOf(options.durabilityLevel)
      const expiry = parseExpiry(options.expiry)
      const transcoder = this._transcoder(options)
      const timeout = this._mutationTimeout(options)

      obsReqHandler?.setRequestKeyValueAttributes(id, durability)
      const [bytesBuf, flags] = this._encode(value, transcoder, obsReqHandler)

      const req: KvReplaceRequest = {
        id,
        timeout,
        obs: obsReqHandler,
        value: bytesBuf,
        flags,
        expiry,
        preserveExpiry: options.preserveExpiry || false,
        cas: options.cas,
        durabilityLevel: durability ?? DurabilityLevel.None,
        persistTo: options.durabilityPersistTo,
        replicateTo: options.durabilityReplicateTo,
      }

      const backend = this.cluster.backend
      if (backend) {
        return this._onBackend(
          obsReqHandler,
          () => backend.kv.replace(req),
          callback
        )
      }

      const cppDurability = durabilityToCpp(req.durabilityLevel)
      const replaceReq = {
        id: req.id,
        value: req.value,
        flags: req.flags,
        expiry: req.expiry,
        cas: casToCpp(req.cas) ?? zeroCas,
        preserve_expiry: req.preserveExpiry,
        timeout: req.timeout,
        partition: 0,
        opaque: 0,
      }

      return PromiseHelper.wrapAsync(async () => {
        let err = null
        let resp = null
        if (req.persistTo || req.replicateTo) {
          ;[err, resp] = await wrapObservableBindingCall(
            this._conn.replaceWithLegacyDurability.bind(this._conn),
            {
              ...replaceReq,
              persist_to: persistToToCpp(req.persistTo),
              replicate_to: replicateToToCpp(req.replicateTo),
            },
            obsReqHandler
          )
        } else {
          ;[err, resp] = await wrapObservableBindingCall(
            this._conn.replace.bind(this._conn),
            {
              ...replaceReq,
              durability_level: cppDurability,
            },
            obsReqHandler
          )
        }
        if (err) {
          obsReqHandler?.endWithError(err)
          throw err
        }
        obsReqHandler?.end()
        return new MutationResult({
          cas: resp.cas,
          token: resp.token,
        })
      }, callback)
    } catch (e) {
      obsReqHandler?.endWithError(e)
      throw e
    }
  }

  /**
   * Remove an existing document from the collection.
   *
   * @param key The document key to remove.
   * @param options Optional parameters for this operation.
   * @param callback A node-style callback to be invoked after execution.
   *   Deprecated: await the returned promise instead.
   */
  remove(
    key: string,
    options?: RemoveOptions,
    callback?: NodeCallback<MutationResult>
  ): Promise<MutationResult> {
    callback = callbackOf(options, callback)
    options = optionsOf(options)

    const obsReqHandler = this._requestHandler(KeyValueOp.Remove, options)

    try {
      const id = this._cppDocId(key)
      const durability = durabilityLevelOf(options.durabilityLevel)
      const timeout = this._mutationTimeout(options)

      obsReqHandler?.setRequestKeyValueAttributes(id, durability)

      const req: KvRemoveRequest = {
        id,
        timeout,
        obs: obsReqHandler,
        cas: options.cas,
        durabilityLevel: durability ?? DurabilityLevel.None,
        persistTo: options.durabilityPersistTo,
        replicateTo: options.durabilityReplicateTo,
      }

      const backend = this.cluster.backend
      if (backend) {
        return this._onBackend(
          obsReqHandler,
          () => backend.kv.remove(req),
          callback
        )
      }

      const cppDurability = durabilityToCpp(req.durabilityLevel)
      const removeReq = {
        id: req.id,
        cas: casToCpp(req.cas) ?? zeroCas,
        timeout: req.timeout,
        partition: 0,
        opaque: 0,
      }

      return PromiseHelper.wrapAsync(async () => {
        let err = null
        let resp = null
        if (req.persistTo || req.replicateTo) {
          ;[err, resp] = await wrapObservableBindingCall(
            this._conn.removeWithLegacyDurability.bind(this._conn),
            {
              ...removeReq,
              persist_to: persistToToCpp(req.persistTo),
              replicate_to: replicateToToCpp(req.replicateTo),
            },
            obsReqHandler
          )
        } else {
          ;[err, resp] = await wrapObservableBindingCall(
            this._conn.remove.bind(this._conn),
            {
              ...removeReq,
              durability_level: cppDurability,
            },
            obsReqHandler
          )
        }
        if (err) {
          obsReqHandler?.endWithError(err)
          throw err
        }
        obsReqHandler?.end()
        return new MutationResult({
          cas: resp.cas,
          token: resp.token,
        })
      }, callback)
    } catch (e) {
      obsReqHandler?.endWithError(e)
      throw e
    }
  }

  /**
   * Retrieves the value of the document and simultanously updates the expiry time
   * for the same document.
   *
   * @param key The document to fetch and touch.
   * @param expiry The new expiry to apply to the document.
   *   The expiry can be provided as:
   *   - A `number` of seconds relative to the current time.
   *   - A `Date` object for an absolute expiry time.
   *
   *   **IMPORTANT:** To use a Unix timestamp for expiry, construct a Date from it ( new Date(UNIX_TIMESTAMP * 1000) ).
   * @param options Optional parameters for this operation.
   * @param callback A node-style callback to be invoked after execution.
   *   Deprecated: await the returned promise instead.
   */
  getAndTouch(
    key: string,
    expiry: number | Date,
    options?: GetAndTouchOptions,
    callback?: NodeCallback<GetResult>
  ): Promise<GetResult> {
    callback = callbackOf(options, callback)
    options = optionsOf(options)

    const obsReqHandler = this._requestHandler(KeyValueOp.GetAndTouch, options)

    try {
      const req: KvGetAndTouchRequest = {
        id: this._cppDocId(key),
        timeout: this._kvTimeout(options),
        obs: obsReqHandler,
        transcoder: this._transcoder(options),
        expiry: parseExpiry(expiry),
      }

      obsReqHandler?.setRequestKeyValueAttributes(req.id)

      const backend = this.cluster.backend
      if (backend) {
        return this._onBackend(
          obsReqHandler,
          () => backend.kv.getAndTouch(req),
          callback
        )
      }

      return PromiseHelper.wrapAsync(async () => {
        const [err, resp] = await wrapObservableBindingCall(
          this._conn.getAndTouch.bind(this._conn),
          {
            id: req.id,
            expiry: req.expiry,
            timeout: req.timeout,
            partition: 0,
            opaque: 0,
          },
          obsReqHandler
        )

        if (err) {
          obsReqHandler?.endWithError(err)
          throw err
        }

        const toResult = () =>
          new GetResult({
            content: req.transcoder.decode(resp.value, resp.flags),
            cas: resp.cas,
          })
        return obsReqHandler ? obsReqHandler.endAfter(toResult) : toResult()
      }, callback)
    } catch (e) {
      obsReqHandler?.endWithError(e)
      throw e
    }
  }

  /**
   * Updates the expiry on an existing document.
   *
   * @param key The document key to touch.
   * @param expiry The new expiry to set for the document, specified in seconds.
   *   The expiry can be provided as:
   *   - A `number` of seconds relative to the current time.
   *   - A `Date` object for an absolute expiry time.
   *
   *   **IMPORTANT:** To use a Unix timestamp for expiry, construct a Date from it ( new Date(UNIX_TIMESTAMP * 1000) ).
   * @param options Optional parameters for this operation.
   * @param callback A node-style callback to be invoked after execution.
   *   Deprecated: await the returned promise instead.
   */
  touch(
    key: string,
    expiry: number | Date,
    options?: TouchOptions,
    callback?: NodeCallback<MutationResult>
  ): Promise<MutationResult> {
    callback = callbackOf(options, callback)
    options = optionsOf(options)

    const obsReqHandler = this._requestHandler(KeyValueOp.Touch, options)

    try {
      const req: KvTouchRequest = {
        id: this._cppDocId(key),
        timeout: this._kvTimeout(options),
        obs: obsReqHandler,
        expiry: parseExpiry(expiry),
      }

      obsReqHandler?.setRequestKeyValueAttributes(req.id)

      const backend = this.cluster.backend
      if (backend) {
        return this._onBackend(
          obsReqHandler,
          () => backend.kv.touch(req),
          callback
        )
      }

      return PromiseHelper.wrapAsync(async () => {
        const [err, resp] = await wrapObservableBindingCall(
          this._conn.touch.bind(this._conn),
          {
            id: req.id,
            expiry: req.expiry,
            timeout: req.timeout,
            partition: 0,
            opaque: 0,
          },
          obsReqHandler
        )

        if (err) {
          obsReqHandler?.endWithError(err)
          throw err
        }

        obsReqHandler?.end()
        return new MutationResult({
          cas: resp.cas,
        })
      }, callback)
    } catch (e) {
      obsReqHandler?.endWithError(e)
      throw e
    }
  }

  /**
   * Locks a document and retrieves the value of that document at the time it is locked.
   *
   * @param key The document key to retrieve and lock.
   * @param lockTime The amount of time to lock the document for, specified in seconds.
   * @param options Optional parameters for this operation.
   * @param callback A node-style callback to be invoked after execution.
   *   Deprecated: await the returned promise instead.
   */
  getAndLock(
    key: string,
    lockTime: number,
    options?: GetAndLockOptions,
    callback?: NodeCallback<GetResult>
  ): Promise<GetResult> {
    callback = callbackOf(options, callback)
    options = optionsOf(options)

    const obsReqHandler = this._requestHandler(KeyValueOp.GetAndLock, options)

    try {
      const req: KvGetAndLockRequest = {
        id: this._cppDocId(key),
        timeout: this._kvTimeout(options),
        obs: obsReqHandler,
        transcoder: this._transcoder(options),
        lockTime,
      }

      obsReqHandler?.setRequestKeyValueAttributes(req.id)

      const backend = this.cluster.backend
      if (backend) {
        return this._onBackend(
          obsReqHandler,
          () => backend.kv.getAndLock(req),
          callback
        )
      }

      return PromiseHelper.wrapAsync(async () => {
        const [err, resp] = await wrapObservableBindingCall(
          this._conn.getAndLock.bind(this._conn),
          {
            id: req.id,
            lock_time: req.lockTime,
            timeout: req.timeout,
            partition: 0,
            opaque: 0,
          },
          obsReqHandler
        )

        if (err) {
          obsReqHandler?.endWithError(err)
          throw err
        }

        const toResult = () =>
          new GetResult({
            content: req.transcoder.decode(resp.value, resp.flags),
            cas: resp.cas,
          })
        return obsReqHandler ? obsReqHandler.endAfter(toResult) : toResult()
      }, callback)
    } catch (e) {
      obsReqHandler?.endWithError(e)
      throw e
    }
  }

  /**
   * Unlocks a previously locked document.
   *
   * @param key The document key to unlock.
   * @param cas The CAS of the document, used to validate lock ownership.
   * @param options Optional parameters for this operation.
   * @param callback A node-style callback to be invoked after execution.
   *   Deprecated: await the returned promise instead.
   */
  unlock(
    key: string,
    cas: CasInput,
    options?: UnlockOptions,
    callback?: NodeCallback<void>
  ): Promise<void> {
    callback = callbackOf(options, callback)
    options = optionsOf(options)

    const obsReqHandler = this._requestHandler(KeyValueOp.Unlock, options)

    try {
      const req: KvUnlockRequest = {
        id: this._cppDocId(key),
        timeout: this._kvTimeout(options),
        obs: obsReqHandler,
        cas,
      }

      obsReqHandler?.setRequestKeyValueAttributes(req.id)

      const backend = this.cluster.backend
      if (backend) {
        return this._onBackend(
          obsReqHandler,
          () => backend.kv.unlock(req),
          callback
        )
      }

      const cppCas = casToCpp(req.cas) ?? zeroCas
      return PromiseHelper.wrapAsync(async () => {
        const [err, _] = await wrapObservableBindingCall(
          this._conn.unlock.bind(this._conn),
          {
            id: req.id,
            cas: cppCas,
            timeout: req.timeout,
            partition: 0,
            opaque: 0,
          },
          obsReqHandler
        )
        if (err) {
          obsReqHandler?.endWithError(err)
          throw err
        }
        obsReqHandler?.end()
      }, callback)
    } catch (e) {
      obsReqHandler?.endWithError(e)
      throw e
    }
  }

  /**
   * @internal
   */
  _continueScan(
    iterator: CppScanIterator,
    transcoder: Transcoder,
    emitter: StreamableScanPromise<ScanResult[], ScanResult>,
    endScan: (err?: Error) => void
  ): void {
    iterator.next((cppErr, resp) => {
      const err = errorFromCpp(cppErr)
      if (err) {
        endScan(err)
        emitter.emit('error', err)
        emitter.emit('end')
        return
      }

      if (typeof resp === 'undefined') {
        endScan()
        emitter.emit('end')
        return
      }

      const key = resp.key
      if (typeof resp.body !== 'undefined') {
        const cas = resp.body.cas
        const expiry = resp.body.expiry
        this._decodeDoc(
          transcoder,
          resp.body.value,
          resp.body.flags,
          (err, content) => {
            if (err) {
              endScan(err)
              emitter.emit('error', err)
              emitter.emit('end')
              return
            }

            emitter.emit(
              'result',
              new ScanResult({
                id: key,
                content: content,
                cas: cas,
                expiryTime: expiry,
              })
            )
          }
        )
      } else {
        emitter.emit(
          'result',
          new ScanResult({
            id: key,
          })
        )
      }

      if (emitter.cancelRequested && !iterator.cancelled) {
        iterator.cancel()
      }

      this._continueScan(iterator, transcoder, emitter, endScan)
      return
    })
  }

  /**
   * @internal
   */
  _doScan(
    scanType: RangeScan | SamplingScan | PrefixScan,
    options: CppRangeScanOrchestratorOptions,
    transcoder: Transcoder,
    obsReqHandler: ObservableRequestHandler | null,
    callback?: NodeCallback<ScanResult[]>
  ): StreamableScanPromise<ScanResult[], ScanResult> {
    const bucketName = this._scope.bucket.name
    const scopeName = this._scope.name
    const collectionName = this._name

    return PromiseHelper.wrapAsync(() => {
      // The binding traces the scan only when it has a span to put the
      // core's spans under. The span then ends from the binding, once the
      // scan's last partition span has closed, which can be after its last
      // item. Not under the threshold tracer: RFC 73 excludes range scans
      // from threshold logging.
      const traced =
        !!obsReqHandler?.wrapperSpanName &&
        !(
          this.observabilityInstruments.tracer instanceof ThresholdLoggingTracer
        )
      let scanError: Error | undefined
      let spanCallback:
        | ((cppErr: CppError | null, coreSpan?: CppWrapperSdkSpan) => void)
        | undefined
      if (obsReqHandler) {
        obsReqHandler.setRequestKeyValueAttributes({
          bucket: bucketName,
          scope: scopeName,
          collection: collectionName,
        })
        if (traced) {
          options.wrapper_span_name = obsReqHandler.wrapperSpanName
          spanCallback = (cppErr, coreSpan) => {
            // A scan that failed to start was ended here when it failed.
            if (obsReqHandler.requestHasEnded) {
              return
            }
            // The binding dropped the scan unfinished, as on shutdown.
            if (cppErr || !coreSpan) {
              obsReqHandler.endWithError(scanError ?? errorFromCpp(cppErr))
              return
            }
            const wrappedSpan = obsReqHandler.wrappedSpan
            if (wrappedSpan) {
              for (const name of RANGE_SCAN_SPAN_ATTRIBUTES) {
                const value = coreSpan.attributes[name]
                if (typeof value !== 'undefined') {
                  wrappedSpan.setAttribute(name, value)
                }
              }
            }
            obsReqHandler.processCoreSpan(coreSpan)
            if (scanError) {
              obsReqHandler.endWithError(scanError)
            } else {
              obsReqHandler.end()
            }
          }
        }
      }

      let iterator: CppScanIterator
      try {
        const { cppErr, result } = this._conn.scan(
          bucketName,
          scopeName,
          collectionName,
          scanType.getScanType(),
          scanTypeToCpp(scanType),
          options,
          spanCallback
        )

        const err = errorFromCpp(cppErr)
        if (err) {
          throw err
        }
        iterator = result
      } catch (e) {
        obsReqHandler?.endWithError(e)
        throw e
      }

      // Records the meter now, and for a traced scan tells the binding to end
      // the span. Called once, before the stream emits its end.
      let scanEnded = false
      const endScan = (err?: Error) => {
        if (scanEnded || !obsReqHandler) {
          return
        }
        scanEnded = true
        if (!traced) {
          if (err) {
            obsReqHandler.endWithError(err)
          } else {
            obsReqHandler.end()
          }
          return
        }
        scanError = err
        obsReqHandler.endMeter(err)
        iterator.endSpan()
      }

      const emitter = new StreamableScanPromise<ScanResult[], ScanResult>(
        (results: ScanResult[]) => results
      )

      this._continueScan(iterator, transcoder, emitter, endScan)

      return emitter
    }, callback)
  }
  /**
   * Performs a key-value scan operation.
   *
   * Use this API for low concurrency batch queries where latency is not a critical as the system
   * may have to scan a lot of documents to find the matching documents.
   * For low latency range queries, it is recommended that you use SQL++ with the necessary indexes.
   *
   * @param scanType The type of scan to execute.
   * @param options Optional parameters for the scan operation.
   * @param callback A node-style callback to be invoked after execution.
   *   Deprecated: await the returned promise instead.
   */
  scan(
    scanType: RangeScan | SamplingScan | PrefixScan,
    options?: ScanOptions,
    callback?: NodeCallback<ScanResult[]>
  ): Promise<ScanResult[]> {
    callback = callbackOf(options, callback)
    options = optionsOf(options)

    const transcoder = this._transcoder(options)
    const timeout = options.timeout || this._kvScanTimeout
    const idsOnly = options.idsOnly || false
    const batchByteLimit =
      typeof options.batchByteLimit !== 'undefined'
        ? options.batchByteLimit
        : this._scanBatchByteLimit
    const batchItemLimit =
      typeof options.batchItemLimit !== 'undefined'
        ? options.batchItemLimit
        : this._scanBatchItemLimit

    if (typeof options.concurrency !== 'undefined' && options.concurrency < 1) {
      throw new InvalidArgumentError(
        new Error('Concurrency option must be positive')
      )
    }
    const concurrency = options.concurrency || 1

    if (scanType instanceof SamplingScan && scanType.limit < 1) {
      throw new InvalidArgumentError(
        new Error('Sampling scan limit must be positive')
      )
    }

    const backend = this.cluster.backend
    if (backend) {
      const req: KvScanRequest = {
        collection: this,
        scanType,
        transcoder,
        timeout,
        idsOnly,
        consistentWith: options.consistentWith,
        batchByteLimit,
        batchItemLimit,
        concurrency,
      }
      return this._onBackend(null, () => backend.kv.scan(req), callback)
    }

    const orchestratorOptions: CppRangeScanOrchestratorOptions = {
      ids_only: idsOnly,
      consistent_with: mutationStateToCpp(options.consistentWith),
      batch_item_limit: batchItemLimit,
      batch_byte_limit: batchByteLimit,
      concurrency: concurrency,
      timeout: timeout,
    }

    return this._doScan(
      scanType,
      orchestratorOptions,
      transcoder,
      this._requestHandler(KeyValueOp.RangeScan, options),
      callback
    )
  }

  /**
   * Performs a lookup-in operation against a document, fetching individual fields or
   * information about specific fields inside the document value.
   *
   * @param key The document key to look in.
   * @param specs A list of specs describing the data to fetch from the document.
   * @param options Optional parameters for this operation.
   * @param callback A node-style callback to be invoked after execution.
   *   Deprecated: await the returned promise instead.
   */
  lookupIn(
    key: string,
    specs: LookupInSpec[],
    options?: LookupInOptions,
    callback?: NodeCallback<LookupInResult>
  ): Promise<LookupInResult> {
    callback = callbackOf(options, callback)
    options = optionsOf(options)

    const obsReqHandler = this._requestHandler(KeyValueOp.LookupIn, options)

    try {
      if (specs.length === 0) {
        throw new InvalidArgumentError(
          new Error('At least one lookup spec must be provided.')
        )
      }
      const req: KvLookupInRequest = {
        id: this._cppDocId(key),
        timeout: this._kvTimeout(options),
        obs: obsReqHandler,
        specs,
        accessDeleted: options.accessDeleted || false,
      }
      obsReqHandler?.setRequestKeyValueAttributes(req.id)

      const backend = this.cluster.backend
      if (backend) {
        return this._onBackend(
          obsReqHandler,
          () => backend.kv.lookupIn(req),
          callback
        )
      }

      const cppSpecs = specs.map((spec, i) => lookupInSpecToCpp(spec, i))
      return PromiseHelper.wrapAsync(async () => {
        const [err, resp] = await wrapObservableBindingCall(
          this._conn.lookupIn.bind(this._conn),
          {
            id: req.id,
            specs: cppSpecs,
            timeout: req.timeout,
            partition: 0,
            opaque: 0,
            access_deleted: req.accessDeleted,
          },
          obsReqHandler
        )
        if (err) {
          obsReqHandler?.endWithError(err)
          throw err
        }

        const content: LookupInResultEntry[] = []

        for (let i = 0; i < resp.fields.length; ++i) {
          const itemRes = resp.fields[i]

          const error = errorFromCpp(itemRes.ec)

          let value: any = undefined
          if (itemRes.value && itemRes.value.length > 0) {
            value = this._subdocDecode(itemRes.value)
          }

          if (itemRes.opcode === binding.protocol_subdoc_opcode.exists) {
            value = itemRes.exists
          }

          content.push(
            new LookupInResultEntry({
              error,
              value,
              status: subdocumentStatusFromCpp(itemRes.status),
            })
          )
        }
        obsReqHandler?.end()
        return new LookupInResult({
          content: content,
          cas: resp.cas,
        })
      }, callback)
    } catch (e) {
      obsReqHandler?.endWithError(e)
      throw e
    }
  }

  /**
   * @internal
   */
  _lookupInReplica(
    key: string,
    opType: KeyValueOp,
    obsReqHandler: ObservableRequestHandler | null,
    specs: LookupInSpec[],
    options: {
      timeout?: number
      readPreference?: ReadPreference
      parentSpan?: RequestSpan
    },
    callback?: NodeCallback<LookupInReplicaResult[]>
  ): StreamableReplicasPromise<LookupInReplicaResult[], LookupInReplicaResult> {
    const cppDocId = this._cppDocId(key)
    obsReqHandler?.setRequestKeyValueAttributes(cppDocId)
    if (specs.length === 0) {
      throw new InvalidArgumentError(
        new Error('At least one lookup spec must be provided.')
      )
    }
    const readPreference = readPreferenceToCpp(options.readPreference)
    const emitter = new StreamableReplicasPromise<
      LookupInReplicaResult[],
      LookupInReplicaResult
    >((replicas: LookupInReplicaResult[]) => replicas)

    const cppSpecs = specs.map((spec, i) => lookupInSpecToCpp(spec, i))

    const timeout = this._kvTimeout(options)

    if (opType == KeyValueOp.LookupInAllReplicas) {
      PromiseHelper.wrapAsync(async () => {
        const [err, resp] = await wrapObservableBindingCall(
          this._conn.lookupInAllReplicas.bind(this._conn),
          {
            id: cppDocId,
            specs: cppSpecs,
            timeout: timeout,
            read_preference: readPreference,
            access_deleted: false, // only used in core transactions; false otherwise
          },
          obsReqHandler
        )

        if (err) {
          obsReqHandler?.endWithError(err)
          emitter.emit('error', err)
          emitter.emit('end')
          return
        }

        resp.entries.forEach((replica) => {
          const content: LookupInResultEntry[] = []

          for (let i = 0; i < replica.fields.length; ++i) {
            const itemRes = replica.fields[i]

            const error = errorFromCpp(itemRes.ec)

            let value: any = undefined
            if (itemRes.value && itemRes.value.length > 0) {
              value = this._subdocDecode(itemRes.value)
            }

            if (itemRes.opcode === binding.protocol_subdoc_opcode.exists) {
              value = itemRes.exists
            }

            content.push(
              new LookupInResultEntry({
                error,
                value,
                status: subdocumentStatusFromCpp(itemRes.status),
              })
            )
          }
          emitter.emit(
            'replica',
            new LookupInReplicaResult({
              content: content,
              cas: replica.cas,
              isReplica: replica.is_replica,
            })
          )
        })
        obsReqHandler?.end()
        emitter.emit('end')
      })
    } else {
      PromiseHelper.wrapAsync(async () => {
        const [err, resp] = await wrapObservableBindingCall(
          this._conn.lookupInAnyReplica.bind(this._conn),
          {
            id: cppDocId,
            specs: cppSpecs,
            timeout: timeout,
            read_preference: readPreference,
            access_deleted: false, // only used in core transactions; false otherwise
          },
          obsReqHandler
        )

        if (err) {
          obsReqHandler?.endWithError(err)
          emitter.emit('error', err)
          emitter.emit('end')
          return
        }

        const content: LookupInResultEntry[] = []

        for (let i = 0; i < resp.fields.length; ++i) {
          const itemRes = resp.fields[i]

          const error = errorFromCpp(itemRes.ec)

          let value: any = undefined
          if (itemRes.value && itemRes.value.length > 0) {
            value = this._subdocDecode(itemRes.value)
          }

          if (itemRes.opcode === binding.protocol_subdoc_opcode.exists) {
            value = itemRes.exists
          }

          content.push(
            new LookupInResultEntry({
              error,
              value,
              status: subdocumentStatusFromCpp(itemRes.status),
            })
          )
        }
        emitter.emit(
          'replica',
          new LookupInReplicaResult({
            content: content,
            cas: resp.cas,
            isReplica: resp.is_replica,
          })
        )
        obsReqHandler?.end()
        emitter.emit('end')
      })
    }
    return PromiseHelper.wrapAsync(() => emitter, callback)
  }

  /**
   * Performs a lookup-in operation against a document, fetching individual fields or
   * information about specific fields inside the document value from any of the available
   * replicas in the cluster.
   *
   * @param key The document key to look in.
   * @param specs A list of specs describing the data to fetch from the document.
   * @param options Optional parameters for this operation.
   * @param callback A node-style callback to be invoked after execution.
   *   Deprecated: await the returned promise instead.
   */
  lookupInAnyReplica(
    key: string,
    specs: LookupInSpec[],
    options?: LookupInAnyReplicaOptions,
    callback?: NodeCallback<LookupInReplicaResult>
  ): Promise<LookupInReplicaResult> {
    callback = callbackOf(options, callback)
    options = optionsOf(options)
    const obsReqHandler = this._requestHandler(
      KeyValueOp.LookupInAnyReplica,
      options
    )
    try {
      const backend = this.cluster.backend
      if (backend) {
        const req = this._lookupInReplicaRequest(
          key,
          specs,
          obsReqHandler,
          options
        )
        return this._onBackend(
          obsReqHandler,
          () => backend.kv.lookupInAnyReplica(req),
          callback
        )
      }

      const replicas = this._lookupInReplica(
        key,
        KeyValueOp.LookupInAnyReplica,
        obsReqHandler,
        specs,
        options
      )
      return PromiseHelper.wrapAsync(async () => (await replicas)[0], callback)
    } catch (e) {
      obsReqHandler?.endWithError(e)
      throw e
    }
  }

  /**
   * Performs a lookup-in operation against a document, fetching individual fields or
   * information about specific fields inside the document value from all available replicas.
   * Note that as replication is asynchronous, each node may return a different value.
   *
   * @param key The document key to look in.
   * @param specs A list of specs describing the data to fetch from the document.
   * @param options Optional parameters for this operation.
   * @param callback A node-style callback to be invoked after execution.
   *   Deprecated: await the returned promise instead.
   */
  lookupInAllReplicas(
    key: string,
    specs: LookupInSpec[],
    options?: LookupInAllReplicasOptions,
    callback?: NodeCallback<LookupInReplicaResult[]>
  ): Promise<LookupInReplicaResult[]> {
    callback = callbackOf(options, callback)
    options = optionsOf(options)
    const obsReqHandler = this._requestHandler(
      KeyValueOp.LookupInAllReplicas,
      options
    )
    try {
      const backend = this.cluster.backend
      if (backend) {
        const req = this._lookupInReplicaRequest(
          key,
          specs,
          obsReqHandler,
          options
        )
        return this._onBackend(
          obsReqHandler,
          () => backend.kv.lookupInAllReplicas(req),
          callback
        )
      }

      return this._lookupInReplica(
        key,
        KeyValueOp.LookupInAllReplicas,
        obsReqHandler,
        specs,
        options,
        callback
      )
    } catch (e) {
      obsReqHandler?.endWithError(e)
      throw e
    }
  }

  /**
   * Performs a mutate-in operation against a document.  Allowing atomic modification of
   * specific fields within a document.  Also enables access to document extended-attributes.
   *
   * @param key The document key to mutate.
   * @param specs A list of specs describing the operations to perform on the document.
   * @param options Optional parameters for this operation.
   * @param callback A node-style callback to be invoked after execution.
   *   Deprecated: await the returned promise instead.
   */
  mutateIn(
    key: string,
    specs: MutateInSpec[],
    options?: MutateInOptions,
    callback?: NodeCallback<MutateInResult>
  ): Promise<MutateInResult> {
    callback = callbackOf(options, callback)
    options = optionsOf(options)

    const obsReqHandler = this._requestHandler(KeyValueOp.MutateIn, options)

    try {
      if (specs.length === 0) {
        throw new InvalidArgumentError(
          new Error('At least one lookup spec must be provided.')
        )
      }

      const id = this._cppDocId(key)
      const durability = durabilityLevelOf(options.durabilityLevel)

      const encodedSpecs: EncodedMutateInSpec[] = []
      for (let i = 0; i < specs.length; ++i) {
        let value: Buffer | undefined = undefined
        if (specs[i]._data) {
          const [bytesValue] = obsReqHandler?.maybeAddEncodingSpan(() => {
            const encoded = this._subdocEncode(specs[i]._data)
            return [encoded, 0]
          }) ?? [this._subdocEncode(specs[i]._data), 0]
          value = bytesValue
        }
        encodedSpecs.push({ spec: specs[i], value })
      }

      const req: KvMutateInRequest = {
        id,
        timeout: this._mutationTimeout(options),
        obs: obsReqHandler,
        specs: encodedSpecs,
        storeSemantics: options.upsertDocument
          ? StoreSemantics.Upsert
          : options.storeSemantics,
        expiry: parseExpiry(options.expiry),
        preserveExpiry: options.preserveExpiry || false,
        cas: options.cas,
        durabilityLevel: durability ?? DurabilityLevel.None,
        persistTo: options.durabilityPersistTo,
        replicateTo: options.durabilityReplicateTo,
      }

      obsReqHandler?.setRequestKeyValueAttributes(id, durability)

      const backend = this.cluster.backend
      if (backend) {
        return this._onBackend(
          obsReqHandler,
          () => backend.kv.mutateIn(req),
          callback
        )
      }

      const cppDurability = durabilityToCpp(req.durabilityLevel)
      const cppSpecs: CppImplSubdocCommand[] = req.specs.map(
        ({ spec, value }) => mutateInSpecToCpp(spec, value, 0)
      )
      const persistTo = req.persistTo
      const replicateTo = req.replicateTo
      const mutateInReq = {
        id: req.id,
        store_semantics: storeSemanticToCpp(req.storeSemantics),
        specs: cppSpecs,
        expiry: req.expiry,
        preserve_expiry: req.preserveExpiry,
        cas: casToCpp(req.cas) ?? zeroCas,
        timeout: req.timeout,
        partition: 0,
        opaque: 0,
        access_deleted: false,
        create_as_deleted: false,
      }

      return PromiseHelper.wrapAsync(async () => {
        let err = null
        let resp = null
        if (persistTo || replicateTo) {
          ;[err, resp] = await wrapObservableBindingCall(
            this._conn.mutateInWithLegacyDurability.bind(this._conn),
            {
              ...mutateInReq,
              persist_to: persistToToCpp(persistTo),
              replicate_to: replicateToToCpp(replicateTo),
            },
            obsReqHandler
          )
        } else {
          ;[err, resp] = await wrapObservableBindingCall(
            this._conn.mutateIn.bind(this._conn),
            {
              ...mutateInReq,
              durability_level: cppDurability,
            },
            obsReqHandler
          )
        }
        if (err) {
          obsReqHandler?.endWithError(err)
          throw err
        }
        const content: MutateInResultEntry[] = []

        for (let i = 0; i < resp.fields.length; ++i) {
          const itemRes = resp.fields[i]

          let value: any = undefined
          if (itemRes.value && itemRes.value.length > 0) {
            value = this._subdocDecode(itemRes.value)
          }

          content.push(
            new MutateInResultEntry({
              value,
            })
          )
        }
        obsReqHandler?.end()
        return new MutateInResult({
          content: content,
          cas: resp.cas,
          token: resp.token,
        })
      }, callback)
    } catch (e) {
      obsReqHandler?.endWithError(e)
      throw e
    }
  }

  /**
   * Returns a CouchbaseList permitting simple list storage in a document.
   *
   * @param key The document key the data-structure resides in.
   */
  list(key: string): CouchbaseList {
    return new CouchbaseList(this, key)
  }

  /**
   * Returns a CouchbaseQueue permitting simple queue storage in a document.
   *
   * @param key The document key the data-structure resides in.
   */
  queue(key: string): CouchbaseQueue {
    return new CouchbaseQueue(this, key)
  }

  /**
   * Returns a CouchbaseMap permitting simple map storage in a document.
   *
   * @param key The document key the data-structure resides in.
   */
  map(key: string): CouchbaseMap {
    return new CouchbaseMap(this, key)
  }

  /**
   * Returns a CouchbaseSet permitting simple set storage in a document.
   *
   * @param key The document key the data-structure resides in.
   */
  set(key: string): CouchbaseSet {
    return new CouchbaseSet(this, key)
  }

  /**
   * Returns a BinaryCollection object reference, allowing access to various
   * binary operations possible against a collection.
   */
  binary(): BinaryCollection {
    return new BinaryCollection(this)
  }

  /**
   * @internal
   */
  _binaryIncrement(
    key: string,
    delta: number | bigint,
    options?: IncrementOptions,
    callback?: NodeCallback<CounterResult>
  ): Promise<CounterResult> {
    callback = callbackOf(options, callback)
    options = optionsOf(options)

    const obsReqHandler = this._requestHandler(KeyValueOp.Increment, options)

    try {
      const id = this._cppDocId(key)
      const durability = durabilityLevelOf(options.durabilityLevel)
      const expiry = parseExpiry(options.expiry)
      const timeout = this._mutationTimeout(options)
      obsReqHandler?.setRequestKeyValueAttributes(id, durability)

      const req: KvCounterRequest = {
        id,
        timeout,
        obs: obsReqHandler,
        delta,
        initial: options.initial,
        expiry,
        durabilityLevel: durability ?? DurabilityLevel.None,
        persistTo: options.durabilityPersistTo,
        replicateTo: options.durabilityReplicateTo,
      }

      const backend = this.cluster.backend
      if (backend) {
        return this._onBackend(
          obsReqHandler,
          () => backend.kv.increment(req),
          callback
        )
      }

      const cppDurability = durabilityToCpp(req.durabilityLevel)
      const incrementReq = {
        id: req.id,
        delta: req.delta,
        initial_value: req.initial,
        expiry: req.expiry,
        timeout: req.timeout,
        partition: 0,
        opaque: 0,
      }

      return PromiseHelper.wrapAsync(async () => {
        let err = null
        let resp = null
        if (req.persistTo || req.replicateTo) {
          ;[err, resp] = await wrapObservableBindingCall(
            this._conn.incrementWithLegacyDurability.bind(this._conn),
            {
              ...incrementReq,
              persist_to: persistToToCpp(req.persistTo),
              replicate_to: replicateToToCpp(req.replicateTo),
            },
            obsReqHandler
          )
        } else {
          ;[err, resp] = await wrapObservableBindingCall(
            this._conn.increment.bind(this._conn),
            {
              ...incrementReq,
              durability_level: cppDurability,
            },
            obsReqHandler
          )
        }

        if (err) {
          obsReqHandler?.endWithError(err)
          throw err
        }

        obsReqHandler?.end()
        return new CounterResult({
          cas: resp.cas,
          token: resp.token,
          // resp.content is an exact bigint from the binding; `value` keeps the
          // historical `number` shape (lossy above 2^53), `value64` is exact.
          value: Number(resp.content),
          value64: resp.content,
        })
      }, callback)
    } catch (e) {
      obsReqHandler?.endWithError(e)
      throw e
    }
  }

  /**
   * @internal
   */
  _binaryDecrement(
    key: string,
    delta: number | bigint,
    options?: DecrementOptions,
    callback?: NodeCallback<CounterResult>
  ): Promise<CounterResult> {
    callback = callbackOf(options, callback)
    options = optionsOf(options)

    const obsReqHandler = this._requestHandler(KeyValueOp.Decrement, options)

    try {
      const id = this._cppDocId(key)
      const durability = durabilityLevelOf(options.durabilityLevel)
      const expiry = parseExpiry(options.expiry)
      const timeout = this._mutationTimeout(options)
      obsReqHandler?.setRequestKeyValueAttributes(id, durability)

      const req: KvCounterRequest = {
        id,
        timeout,
        obs: obsReqHandler,
        delta,
        initial: options.initial,
        expiry,
        durabilityLevel: durability ?? DurabilityLevel.None,
        persistTo: options.durabilityPersistTo,
        replicateTo: options.durabilityReplicateTo,
      }

      const backend = this.cluster.backend
      if (backend) {
        return this._onBackend(
          obsReqHandler,
          () => backend.kv.decrement(req),
          callback
        )
      }

      const cppDurability = durabilityToCpp(req.durabilityLevel)
      const decrementReq = {
        id: req.id,
        delta: req.delta,
        initial_value: req.initial,
        expiry: req.expiry,
        timeout: req.timeout,
        partition: 0,
        opaque: 0,
      }

      return PromiseHelper.wrapAsync(async () => {
        let err = null
        let resp = null
        if (req.persistTo || req.replicateTo) {
          ;[err, resp] = await wrapObservableBindingCall(
            this._conn.decrementWithLegacyDurability.bind(this._conn),
            {
              ...decrementReq,
              persist_to: persistToToCpp(req.persistTo),
              replicate_to: replicateToToCpp(req.replicateTo),
            },
            obsReqHandler
          )
        } else {
          ;[err, resp] = await wrapObservableBindingCall(
            this._conn.decrement.bind(this._conn),
            {
              ...decrementReq,
              durability_level: cppDurability,
            },
            obsReqHandler
          )
        }

        if (err) {
          obsReqHandler?.endWithError(err)
          throw err
        }

        obsReqHandler?.end()
        return new CounterResult({
          cas: resp.cas,
          token: resp.token,
          // resp.content is an exact bigint from the binding; `value` keeps the
          // historical `number` shape (lossy above 2^53), `value64` is exact.
          value: Number(resp.content),
          value64: resp.content,
        })
      }, callback)
    } catch (e) {
      obsReqHandler?.endWithError(e)
      throw e
    }
  }

  /**
   * @internal
   */
  _binaryAppend(
    key: string,
    value: string | Buffer,
    options?: AppendOptions,
    callback?: NodeCallback<MutationResult>
  ): Promise<MutationResult> {
    callback = callbackOf(options, callback)
    options = optionsOf(options)

    const obsReqHandler = this._requestHandler(KeyValueOp.Append, options)

    try {
      const id = this._cppDocId(key)
      const durability = durabilityLevelOf(options.durabilityLevel)
      const timeout = this._mutationTimeout(options)
      obsReqHandler?.setRequestKeyValueAttributes(id, durability)

      const req: KvAppendRequest = {
        id,
        timeout,
        obs: obsReqHandler,
        value: Buffer.isBuffer(value) ? value : Buffer.from(value),
        cas: options.cas,
        durabilityLevel: durability ?? DurabilityLevel.None,
        persistTo: options.durabilityPersistTo,
        replicateTo: options.durabilityReplicateTo,
      }

      const backend = this.cluster.backend
      if (backend) {
        return this._onBackend(
          obsReqHandler,
          () => backend.kv.append(req),
          callback
        )
      }

      const cppDurability = durabilityToCpp(req.durabilityLevel)
      const appendReq = {
        id: req.id,
        value: req.value,
        cas: casToCpp(req.cas) ?? zeroCas,
        timeout: req.timeout,
        partition: 0,
        opaque: 0,
      }

      return PromiseHelper.wrapAsync(async () => {
        let err = null
        let resp = null
        if (req.persistTo || req.replicateTo) {
          ;[err, resp] = await wrapObservableBindingCall(
            this._conn.appendWithLegacyDurability.bind(this._conn),
            {
              ...appendReq,
              persist_to: persistToToCpp(req.persistTo),
              replicate_to: replicateToToCpp(req.replicateTo),
            },
            obsReqHandler
          )
        } else {
          ;[err, resp] = await wrapObservableBindingCall(
            this._conn.append.bind(this._conn),
            {
              ...appendReq,
              durability_level: cppDurability,
            },
            obsReqHandler
          )
        }

        if (err) {
          obsReqHandler?.endWithError(err)
          throw err
        }

        obsReqHandler?.end()
        return new MutationResult({
          cas: resp.cas,
          token: resp.token,
        })
      }, callback)
    } catch (e) {
      obsReqHandler?.endWithError(e)
      throw e
    }
  }

  /**
   * @internal
   */
  _binaryPrepend(
    key: string,
    value: string | Buffer,
    options?: PrependOptions,
    callback?: NodeCallback<MutationResult>
  ): Promise<MutationResult> {
    callback = callbackOf(options, callback)
    options = optionsOf(options)

    const obsReqHandler = this._requestHandler(KeyValueOp.Prepend, options)

    try {
      const id = this._cppDocId(key)
      const durability = durabilityLevelOf(options.durabilityLevel)
      const timeout = this._mutationTimeout(options)
      obsReqHandler?.setRequestKeyValueAttributes(id, durability)

      const req: KvPrependRequest = {
        id,
        timeout,
        obs: obsReqHandler,
        value: Buffer.isBuffer(value) ? value : Buffer.from(value),
        cas: options.cas,
        durabilityLevel: durability ?? DurabilityLevel.None,
        persistTo: options.durabilityPersistTo,
        replicateTo: options.durabilityReplicateTo,
      }

      const backend = this.cluster.backend
      if (backend) {
        return this._onBackend(
          obsReqHandler,
          () => backend.kv.prepend(req),
          callback
        )
      }

      const cppDurability = durabilityToCpp(req.durabilityLevel)
      const prependReq = {
        id: req.id,
        value: req.value,
        cas: casToCpp(req.cas) ?? zeroCas,
        timeout: req.timeout,
        partition: 0,
        opaque: 0,
      }

      return PromiseHelper.wrapAsync(async () => {
        let err = null
        let resp = null
        if (req.persistTo || req.replicateTo) {
          ;[err, resp] = await wrapObservableBindingCall(
            this._conn.prependWithLegacyDurability.bind(this._conn),
            {
              ...prependReq,
              persist_to: persistToToCpp(req.persistTo),
              replicate_to: replicateToToCpp(req.replicateTo),
            },
            obsReqHandler
          )
        } else {
          ;[err, resp] = await wrapObservableBindingCall(
            this._conn.prepend.bind(this._conn),
            {
              ...prependReq,
              durability_level: cppDurability,
            },
            obsReqHandler
          )
        }

        if (err) {
          obsReqHandler?.endWithError(err)
          throw err
        }

        obsReqHandler?.end()
        return new MutationResult({
          cas: resp.cas,
          token: resp.token,
        })
      }, callback)
    } catch (e) {
      obsReqHandler?.endWithError(e)
      throw e
    }
  }

  /**
   * Returns a CollectionQueryIndexManager which can be used to manage the query indexes
   * of this collection.
   */
  queryIndexes(): CollectionQueryIndexManager {
    return new CollectionQueryIndexManager(this)
  }
}
