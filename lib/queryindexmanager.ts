import { CppQueryContext } from './binding'
import { Cluster } from './cluster'
import { Collection } from './collection'
import { CouchbaseError, IndexNotFoundError, InvalidArgumentError } from './errors'
import { wrapObservableBindingCall } from './observability'
import { ObservableRequestHandler } from './observabilityhandler'
import {
  ObservabilityInstruments,
  QueryIndexMgmtOp,
} from './observabilitytypes'
import { RequestSpan } from './tracing'
import { CompoundTimeout, NodeCallback, PromiseHelper } from './utilities'

/**
 * Contains a specific index configuration for the query service.
 *
 * @category Management
 */
export class QueryIndex {
  /**
   * The name of the index.
   */
  name: string

  /**
   * Whether this is a primary or secondary index.
   */
  isPrimary: boolean

  /**
   * The type of index.
   */
  type: string

  /**
   * The current state of the index.
   */
  state: string

  /**
   * The keys for this index.
   */
  indexKey: string[]

  /**
   * The conditional expression to limit the indexes scope.
   */
  condition?: string

  /**
   * Information about the partitioning of this index.
   */
  partition?: string

  /**
   * The collection that this index is for.
   */
  collectionName?: string

  /**
   * The scope that this index is for.
   */
  scopeName?: string

  /**
   * The bucket that this index is for.
   */
  bucketName?: string

  /**
   * @internal
   */
  constructor(data: QueryIndex) {
    this.name = data.name
    this.isPrimary = data.isPrimary
    this.type = data.type
    this.state = data.state
    this.indexKey = data.indexKey
    this.condition = data.condition
    this.partition = data.partition
    this.collectionName = data.collectionName
    this.scopeName = data.scopeName
    this.bucketName = data.bucketName
  }
}

/**
 * @category Management
 */
export interface CreateQueryIndexOptions {
  /**
   * Specifies the collection of this index.
   *
   * @deprecated Use {@link CollectionQueryIndexManager} instead.
   */
  collectionName?: string

  /**
   * Specifies the collection scope of this index.
   *
   * @deprecated Use {@link CollectionQueryIndexManager} instead.
   */
  scopeName?: string

  /**
   * Whether or not the call should ignore the index already existing when
   * determining whether the call was successful.
   */
  ignoreIfExists?: boolean

  /**
   * The number of replicas of this index that should be created.
   */
  numReplicas?: number

  /**
   * Specifies whether this index creation should be deferred until a later
   * point in time when they can be explicitly built together.
   */
  deferred?: boolean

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
 * @category Management
 */
export interface CreatePrimaryQueryIndexOptions {
  /**
   * Specifies the collection of this index.
   *
   * @deprecated Use {@link CollectionQueryIndexManager} instead.
   */
  collectionName?: string

  /**
   * Specifies the collection scope of this index.
   *
   * @deprecated Use {@link CollectionQueryIndexManager} instead.
   */
  scopeName?: string

  /**
   * The name of this primary index.
   */
  name?: string

  /**
   * Whether or not the call should ignore the index already existing when
   * determining whether the call was successful.
   */
  ignoreIfExists?: boolean

  /**
   * The number of replicas of this index that should be created.
   */
  numReplicas?: number

  /**
   * Specifies whether this index creation should be deferred until a later
   * point in time when they can be explicitly built together.
   */
  deferred?: boolean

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
 * @category Management
 */
export interface DropQueryIndexOptions {
  /**
   * Specifies the collection of this index.
   *
   * @deprecated Use {@link CollectionQueryIndexManager} instead.
   */
  collectionName?: string

  /**
   * Specifies the collection scope of this index.
   *
   * @deprecated Use {@link CollectionQueryIndexManager} instead.
   */
  scopeName?: string

  /**
   * Whether or not the call should ignore the index already existing when
   * determining whether the call was successful.
   */
  ignoreIfNotExists?: boolean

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
 * @category Management
 */
export interface DropPrimaryQueryIndexOptions {
  /**
   * Specifies the collection of this index.
   *
   * @deprecated Use {@link CollectionQueryIndexManager} instead.
   */
  collectionName?: string

  /**
   * Specifies the collection scope of this index.
   *
   * @deprecated Use {@link CollectionQueryIndexManager} instead.
   */
  scopeName?: string

  /**
   * The name of the primary index to drop.
   */
  name?: string

  /**
   * Whether or not the call should ignore the index already existing when
   * determining whether the call was successful.
   */
  ignoreIfNotExists?: boolean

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
 * @category Management
 */
export interface GetAllQueryIndexesOptions {
  /**
   * Specifies the collection of this index.
   *
   * @deprecated Use {@link CollectionQueryIndexManager} instead.
   */
  collectionName?: string

  /**
   * Specifies the collection scope of this index.
   *
   * @deprecated Use {@link CollectionQueryIndexManager} instead.
   */
  scopeName?: string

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
 * @category Management
 */
export interface BuildQueryIndexOptions {
  /**
   * Specifies the collection of this index.
   *
   * @deprecated Use {@link CollectionQueryIndexManager} instead.
   */
  collectionName?: string

  /**
   * Specifies the collection scope of this index.
   *
   * @deprecated Use {@link CollectionQueryIndexManager} instead.
   */
  scopeName?: string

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
 * @category Management
 */
export interface WatchQueryIndexOptions {
  /**
   * Specifies the collection of this index.
   *
   * @deprecated Use {@link CollectionQueryIndexManager} instead.
   */
  collectionName?: string

  /**
   * Specifies the collection scope of this index.
   *
   * @deprecated Use {@link CollectionQueryIndexManager} instead.
   */
  scopeName?: string

  /**
   * Specifies whether the primary indexes should be watched as well.
   */
  watchPrimary?: boolean

  /**
   * Specifies the parent span for this specific operation.
   */
  parentSpan?: RequestSpan
}

/**
 * @internal
 */
class InternalQueryIndexManager {
  private _cluster: Cluster
  private _queryContext: CppQueryContext

  /**
   * @internal
   */
  constructor(cluster: Cluster) {
    this._cluster = cluster
    this._queryContext = {
      bucket_name: '',
      scope_name: '',
    }
  }

  /**
   * @internal
   */
  get observabilityInstruments(): ObservabilityInstruments {
    return this._cluster.observabilityInstruments
  }

  /**
   * @internal
   */
  async createIndex(
    bucketName: string,
    isPrimary: boolean,
    options: {
      collectionName?: string
      scopeName?: string
      name?: string
      keys?: string[]
      ignoreIfExists?: boolean
      numReplicas?: number
      deferred?: boolean
      timeout?: number
      queryContext?: CppQueryContext
    },
    obsReqHandler: ObservableRequestHandler,
    callback?: NodeCallback<void>
  ): Promise<void> {
    const timeout = options.timeout || this._cluster.managementTimeout

    return PromiseHelper.wrapAsync(async () => {
      const [err, _] = await wrapObservableBindingCall(
        this._cluster.conn.managementQueryIndexCreate.bind(this._cluster.conn),
        {
          bucket_name: bucketName,
          scope_name: options.scopeName || '',
          collection_name: options.collectionName || '',
          index_name: options.name || '',
          keys: options.keys || [],
          query_ctx: options.queryContext || this._queryContext,
          is_primary: isPrimary,
          ignore_if_exists: options.ignoreIfExists || false,
          deferred: options.deferred,
          num_replicas: options.numReplicas,
          timeout: timeout,
          condition: undefined,
        },
        obsReqHandler
      )

      if (err) {
        obsReqHandler.endWithError(err)
        throw err
      }

      obsReqHandler.end()
    }, callback)
  }

  /**
   * @internal
   */
  async dropIndex(
    bucketName: string,
    isPrimary: boolean,
    options: {
      collectionName?: string
      scopeName?: string
      name?: string
      ignoreIfNotExists?: boolean
      timeout?: number
      queryContext?: CppQueryContext
    },
    obsReqHandler: ObservableRequestHandler,
    callback?: NodeCallback<void>
  ): Promise<void> {
    const timeout = options.timeout || this._cluster.managementTimeout

    // BUG(JSCBC-1066): We need to use a normal drop index for named primary indexes.
    if (options.name) {
      isPrimary = false
    }

    return PromiseHelper.wrapAsync(async () => {
      const [err, _] = await wrapObservableBindingCall(
        this._cluster.conn.managementQueryIndexDrop.bind(this._cluster.conn),
        {
          bucket_name: bucketName,
          scope_name: options.scopeName || '',
          collection_name: options.collectionName || '',
          index_name: options.name || '',
          query_ctx: options.queryContext || this._queryContext,
          is_primary: isPrimary,
          ignore_if_does_not_exist: options.ignoreIfNotExists || false,
          timeout: timeout,
        },
        obsReqHandler
      )
      if (err) {
        obsReqHandler.endWithError(err)
        throw err
      }

      obsReqHandler.end()
    }, callback)
  }

  /**
   * @internal
   */
  async getAllIndexes(
    bucketName: string,
    options: {
      collectionName?: string
      scopeName?: string
      timeout?: number
      queryContext?: CppQueryContext
    },
    obsReqHandler: ObservableRequestHandler,
    callback?: NodeCallback<QueryIndex[]>
  ): Promise<QueryIndex[]> {
    const timeout = options.timeout || this._cluster.managementTimeout

    return PromiseHelper.wrapAsync(async () => {
      const [err, resp] = await wrapObservableBindingCall(
        this._cluster.conn.managementQueryIndexGetAll.bind(this._cluster.conn),
        {
          bucket_name: bucketName,
          scope_name: options.scopeName || '',
          collection_name: options.collectionName || '',
          query_ctx: options.queryContext || this._queryContext,
          timeout: timeout,
        },
        obsReqHandler
      )
      if (err) {
        obsReqHandler.endWithError(err)
        throw err
      }

      obsReqHandler.end()
      return resp.indexes.map(
        (row) =>
          new QueryIndex({
            isPrimary: row.is_primary,
            name: row.name,
            state: row.state,
            type: row.type,
            indexKey: row.index_key,
            partition: row.partition,
            condition: row.condition,
            bucketName: row.bucket_name,
            scopeName: row.scope_name,
            collectionName: row.collection_name,
          })
      )
    }, callback)
  }

  /**
   * @internal
   */
  async buildDeferredIndexes(
    bucketName: string,
    options: {
      collectionName?: string
      scopeName?: string
      timeout?: number
      queryContext?: CppQueryContext
    },
    obsReqHandler: ObservableRequestHandler,
    callback?: NodeCallback<string[]>
  ): Promise<string[]> {
    const timeout = options.timeout || this._cluster.managementTimeout

    return PromiseHelper.wrapAsync(async () => {
      const [err, _] = await wrapObservableBindingCall(
        this._cluster.conn.managementQueryIndexBuildDeferred.bind(
          this._cluster.conn
        ),
        {
          bucket_name: bucketName,
          scope_name: options.scopeName || '',
          collection_name: options.collectionName || '',
          query_ctx: options.queryContext || this._queryContext,
          timeout: timeout,
        },
        obsReqHandler
      )

      if (err) {
        obsReqHandler.endWithError(err)
        throw err
      }

      obsReqHandler.end()
      return []
    }, callback)
  }

  /**
   * @internal
   */
  async watchIndexes(
    bucketName: string,
    indexNames: string[],
    timeout: number,
    options: {
      collectionName?: string
      scopeName?: string
      watchPrimary?: boolean
    },
    obsReqHandler: ObservableRequestHandler,
    callback?: NodeCallback<void>
  ): Promise<void> {
    if (options.watchPrimary) {
      indexNames = [...indexNames, '#primary']
    }

    const timer = new CompoundTimeout(timeout)

    return PromiseHelper.wrapAsync(async () => {
      let curInterval = 50
      for (;;) {
        const subObsReqHandler = new ObservableRequestHandler(
          QueryIndexMgmtOp.QueryIndexGetAll,
          this.observabilityInstruments,
          obsReqHandler.wrappedSpan
        )
        subObsReqHandler.setRequestHttpAttributes()

        // Get all the indexes that are currently registered
        const foundIdxs = await this.getAllIndexes(
          bucketName,
          {
            collectionName: options.collectionName,
            scopeName: options.scopeName,
            timeout: timer.left(),
          },
          subObsReqHandler
        )
        const foundIndexNames = foundIdxs.map((idx) => idx.name)
        const onlineIdxs = foundIdxs.filter((idx) => idx.state === 'online')
        const onlineIdxNames = onlineIdxs.map((idx) => idx.name)

        // Check if all the indexes we want are online
        let allOnline = true
        indexNames.forEach((indexName) => {
          if (!foundIndexNames.includes(indexName)) {
            throw new IndexNotFoundError(
              new Error(`Cannot find index with name ${indexName}`)
            )
          }
          allOnline = allOnline && onlineIdxNames.indexOf(indexName) !== -1
        })

        // If all the indexes are online, we've succeeded
        if (allOnline) {
          obsReqHandler.end()
          break
        }

        // Add 500 to our interval to a max of 1000
        curInterval = Math.min(1000, curInterval + 500)

        // Make sure we don't go past our user-specified duration
        const userTimeLeft = timer.left()
        if (userTimeLeft !== undefined) {
          curInterval = Math.min(curInterval, userTimeLeft)
        }

        if (curInterval <= 0) {
          // We don't need to end the top-level span here b/c the caller wraps this in a try/catch that
          // will end the span w/ an error accordingly.  But we do need end the sub-span we created for
          // the getAllIndexes() call
          const err = new CouchbaseError(
            'Failed to find all indexes online within the alloted time.'
          )
          if (!subObsReqHandler.requestHasEnded) {
            subObsReqHandler.endWithError(err)
          }
          throw err
        }

        // Wait until curInterval expires
        await new Promise((resolve) =>
          setTimeout(() => resolve(true), curInterval)
        )
      }
    }, callback)
  }
}

/**
 * @internal
 */
function _checkCollectionQueryIndexManagerOptions(options: {
  collectionName?: string
  scopeName?: string
}): void {
  if (options.collectionName !== undefined || options.scopeName !== undefined) {
    throw new InvalidArgumentError(
      new Error(
        'collectionName and scopeName are not supported on CollectionQueryIndexManager. Use CollectionQueryIndexManager directly instead.'
      )
    )
  }
}

/**
 * CollectionQueryIndexManager provides an interface for managing the
 * query indexes on the collection.
 *
 * @category Management
 */
export class CollectionQueryIndexManager {
  private _bucketName: string
  private _collectionName: string
  private _manager: InternalQueryIndexManager
  private _scopeName: string

  /**
   * @internal
   */
  constructor(collection: Collection) {
    this._bucketName = collection.scope.bucket.name
    this._collectionName = collection.name
    this._scopeName = collection.scope.name
    this._manager = new InternalQueryIndexManager(collection.cluster)
  }

  /**
   * Creates a new query index.
   *
   * @param indexName The name of the new index.
   * @param keys The keys which this index should cover.
   * @param options Optional parameters for this operation.
   * @param callback A node-style callback to be invoked after execution.
   */
  async createIndex(
    indexName: string,
    keys: string[],
    options?: CreateQueryIndexOptions,
    callback?: NodeCallback<void>
  ): Promise<void> {
    if (options instanceof Function) {
      callback = arguments[2]
      options = undefined
    }
    if (!options) {
      options = {}
    }

    _checkCollectionQueryIndexManagerOptions(options)

    const obsReqHandler = new ObservableRequestHandler(
      QueryIndexMgmtOp.QueryIndexCreate,
      this._manager.observabilityInstruments,
      options?.parentSpan
    )
    obsReqHandler.setRequestHttpAttributes()

    try {
      return this._manager.createIndex(
        this._bucketName,
        false,
        {
          collectionName: this._collectionName,
          scopeName: this._scopeName,
          name: indexName,
          keys: keys,
          ignoreIfExists: options.ignoreIfExists,
          numReplicas: options.numReplicas,
          deferred: options.deferred,
          timeout: options.timeout,
        },
        obsReqHandler,
        callback
      )
    } catch (err) {
      obsReqHandler.endWithError(err)
      throw err
    }
  }

  /**
   * Creates a new primary query index.
   *
   * @param options Optional parameters for this operation.
   * @param callback A node-style callback to be invoked after execution.
   */
  async createPrimaryIndex(
    options?: CreatePrimaryQueryIndexOptions,
    callback?: NodeCallback<void>
  ): Promise<void> {
    if (options instanceof Function) {
      callback = arguments[0]
      options = undefined
    }
    if (!options) {
      options = {}
    }

    _checkCollectionQueryIndexManagerOptions(options)

    const obsReqHandler = new ObservableRequestHandler(
      QueryIndexMgmtOp.QueryIndexCreate,
      this._manager.observabilityInstruments,
      options?.parentSpan
    )
    obsReqHandler.setRequestHttpAttributes()

    try {
      return this._manager.createIndex(
        this._bucketName,
        true,
        {
          collectionName: this._collectionName,
          scopeName: this._scopeName,
          name: options.name,
          ignoreIfExists: options.ignoreIfExists,
          deferred: options.deferred,
          timeout: options.timeout,
        },
        obsReqHandler,
        callback
      )
    } catch (err) {
      obsReqHandler.endWithError(err)
      throw err
    }
  }

  /**
   * Drops an existing query index.
   *
   * @param indexName The name of the index to drop.
   * @param options Optional parameters for this operation.
   * @param callback A node-style callback to be invoked after execution.
   */
  async dropIndex(
    indexName: string,
    options?: DropQueryIndexOptions,
    callback?: NodeCallback<void>
  ): Promise<void> {
    if (options instanceof Function) {
      callback = arguments[1]
      options = undefined
    }
    if (!options) {
      options = {}
    }

    _checkCollectionQueryIndexManagerOptions(options)

    const obsReqHandler = new ObservableRequestHandler(
      QueryIndexMgmtOp.QueryIndexDrop,
      this._manager.observabilityInstruments,
      options?.parentSpan
    )
    obsReqHandler.setRequestHttpAttributes()

    try {
      return this._manager.dropIndex(
        this._bucketName,
        false,
        {
          collectionName: this._collectionName,
          scopeName: this._scopeName,
          name: indexName,
          ignoreIfNotExists: options.ignoreIfNotExists,
          timeout: options.timeout,
        },
        obsReqHandler,
        callback
      )
    } catch (err) {
      obsReqHandler.endWithError(err)
      throw err
    }
  }

  /**
   * Drops an existing primary index.
   *
   * @param options Optional parameters for this operation.
   * @param callback A node-style callback to be invoked after execution.
   */
  async dropPrimaryIndex(
    options?: DropPrimaryQueryIndexOptions,
    callback?: NodeCallback<void>
  ): Promise<void> {
    if (options instanceof Function) {
      callback = arguments[0]
      options = undefined
    }
    if (!options) {
      options = {}
    }

    _checkCollectionQueryIndexManagerOptions(options)

    const obsReqHandler = new ObservableRequestHandler(
      QueryIndexMgmtOp.QueryIndexDrop,
      this._manager.observabilityInstruments,
      options?.parentSpan
    )
    obsReqHandler.setRequestHttpAttributes()

    try {
      return this._manager.dropIndex(
        this._bucketName,
        true,
        {
          collectionName: this._collectionName,
          scopeName: this._scopeName,
          name: options.name,
          ignoreIfNotExists: options.ignoreIfNotExists,
          timeout: options.timeout,
        },
        obsReqHandler,
        callback
      )
    } catch (err) {
      obsReqHandler.endWithError(err)
      throw err
    }
  }

  /**
   * Returns a list of indexes for a specific bucket.
   *
   * @param options Optional parameters for this operation.
   * @param callback A node-style callback to be invoked after execution.
   */
  async getAllIndexes(
    options?: GetAllQueryIndexesOptions,
    callback?: NodeCallback<QueryIndex[]>
  ): Promise<QueryIndex[]> {
    if (options instanceof Function) {
      callback = arguments[0]
      options = undefined
    }
    if (!options) {
      options = {}
    }

    _checkCollectionQueryIndexManagerOptions(options)

    const obsReqHandler = new ObservableRequestHandler(
      QueryIndexMgmtOp.QueryIndexGetAll,
      this._manager.observabilityInstruments,
      options?.parentSpan
    )
    obsReqHandler.setRequestHttpAttributes()

    try {
      return this._manager.getAllIndexes(
        this._bucketName,
        {
          collectionName: this._collectionName,
          scopeName: this._scopeName,
          timeout: options.timeout,
        },
        obsReqHandler,
        callback
      )
    } catch (err) {
      obsReqHandler.endWithError(err)
      throw err
    }
  }

  /**
   * Starts building any indexes which were previously created with deferred=true.
   *
   * @param options Optional parameters for this operation.
   * @param callback A node-style callback to be invoked after execution.
   */
  async buildDeferredIndexes(
    options?: BuildQueryIndexOptions,
    callback?: NodeCallback<string[]>
  ): Promise<string[]> {
    if (options instanceof Function) {
      callback = arguments[0]
      options = undefined
    }
    if (!options) {
      options = {}
    }

    _checkCollectionQueryIndexManagerOptions(options)

    const obsReqHandler = new ObservableRequestHandler(
      QueryIndexMgmtOp.QueryIndexBuildDeferred,
      this._manager.observabilityInstruments,
      options?.parentSpan
    )
    obsReqHandler.setRequestHttpAttributes()

    try {
      return this._manager.buildDeferredIndexes(
        this._bucketName,
        {
          collectionName: this._collectionName,
          scopeName: this._scopeName,
          timeout: options.timeout,
        },
        obsReqHandler,
        callback
      )
    } catch (err) {
      obsReqHandler.endWithError(err)
      throw err
    }
  }

  /**
   * Waits for a number of indexes to finish creation and be ready to use.
   *
   * @param indexNames The names of the indexes to watch.
   * @param timeout The maximum time to wait for the index, expressed in milliseconds.
   * @param options Optional parameters for this operation.
   * @param callback A node-style callback to be invoked after execution.
   */
  async watchIndexes(
    indexNames: string[],
    timeout: number,
    options?: WatchQueryIndexOptions,
    callback?: NodeCallback<void>
  ): Promise<void> {
    if (options instanceof Function) {
      callback = arguments[2]
      options = undefined
    }
    if (!options) {
      options = {}
    }

    _checkCollectionQueryIndexManagerOptions(options)

    const obsReqHandler = new ObservableRequestHandler(
      QueryIndexMgmtOp.QueryIndexWatchIndexes,
      this._manager.observabilityInstruments,
      options?.parentSpan
    )
    obsReqHandler.setRequestHttpAttributes()

    try {
      return this._manager.watchIndexes(
        this._bucketName,
        indexNames,
        timeout,
        {
          collectionName: this._collectionName,
          scopeName: this._scopeName,
          watchPrimary: options.watchPrimary,
        },
        obsReqHandler,
        callback
      )
    } catch (err) {
      obsReqHandler.endWithError(err)
      throw err
    }
  }
}

/**
 * QueryIndexManager provides an interface for managing the
 * query indexes on the cluster.
 *
 * @category Management
 */
export class QueryIndexManager {
  private _manager: InternalQueryIndexManager

  /**
   * @internal
   */
  constructor(cluster: Cluster) {
    this._manager = new InternalQueryIndexManager(cluster)
  }

  /**
   * Creates a new query index.
   *
   * @param bucketName The name of the bucket this index is for.
   * @param indexName The name of the new index.
   * @param keys The keys which this index should cover.
   * @param options Optional parameters for this operation.
   * @param callback A node-style callback to be invoked after execution.
   */
  async createIndex(
    bucketName: string,
    indexName: string,
    keys: string[],
    options?: CreateQueryIndexOptions,
    callback?: NodeCallback<void>
  ): Promise<void> {
    if (options instanceof Function) {
      callback = arguments[3]
      options = undefined
    }
    if (!options) {
      options = {}
    }

    const obsReqHandler = new ObservableRequestHandler(
      QueryIndexMgmtOp.QueryIndexCreate,
      this._manager.observabilityInstruments,
      options?.parentSpan
    )
    obsReqHandler.setRequestHttpAttributes()

    try {
      return this._manager.createIndex(
        bucketName,
        false,
        {
          collectionName: options.collectionName,
          scopeName: options.scopeName,
          name: indexName,
          keys: keys,
          ignoreIfExists: options.ignoreIfExists,
          numReplicas: options.numReplicas,
          deferred: options.deferred,
          timeout: options.timeout,
        },
        obsReqHandler,
        callback
      )
    } catch (err) {
      obsReqHandler.endWithError(err)
      throw err
    }
  }

  /**
   * Creates a new primary query index.
   *
   * @param bucketName The name of the bucket this index is for.
   * @param options Optional parameters for this operation.
   * @param callback A node-style callback to be invoked after execution.
   */
  async createPrimaryIndex(
    bucketName: string,
    options?: CreatePrimaryQueryIndexOptions,
    callback?: NodeCallback<void>
  ): Promise<void> {
    if (options instanceof Function) {
      callback = arguments[1]
      options = undefined
    }
    if (!options) {
      options = {}
    }

    const obsReqHandler = new ObservableRequestHandler(
      QueryIndexMgmtOp.QueryIndexCreate,
      this._manager.observabilityInstruments,
      options?.parentSpan
    )
    obsReqHandler.setRequestHttpAttributes()

    try {
      return this._manager.createIndex(
        bucketName,
        true,
        {
          collectionName: options.collectionName,
          scopeName: options.scopeName,
          name: options.name,
          ignoreIfExists: options.ignoreIfExists,
          deferred: options.deferred,
          timeout: options.timeout,
        },
        obsReqHandler,
        callback
      )
    } catch (err) {
      obsReqHandler.endWithError(err)
      throw err
    }
  }

  /**
   * Drops an existing query index.
   *
   * @param bucketName The name of the bucket containing the index to drop.
   * @param indexName The name of the index to drop.
   * @param options Optional parameters for this operation.
   * @param callback A node-style callback to be invoked after execution.
   */
  async dropIndex(
    bucketName: string,
    indexName: string,
    options?: DropQueryIndexOptions,
    callback?: NodeCallback<void>
  ): Promise<void> {
    if (options instanceof Function) {
      callback = arguments[2]
      options = undefined
    }
    if (!options) {
      options = {}
    }

    const obsReqHandler = new ObservableRequestHandler(
      QueryIndexMgmtOp.QueryIndexDrop,
      this._manager.observabilityInstruments,
      options?.parentSpan
    )
    obsReqHandler.setRequestHttpAttributes()

    try {
      return this._manager.dropIndex(
        bucketName,
        false,
        {
          collectionName: options.collectionName,
          scopeName: options.scopeName,
          name: indexName,
          ignoreIfNotExists: options.ignoreIfNotExists,
          timeout: options.timeout,
        },
        obsReqHandler,
        callback
      )
    } catch (err) {
      obsReqHandler.endWithError(err)
      throw err
    }
  }

  /**
   * Drops an existing primary index.
   *
   * @param bucketName The name of the bucket containing the primary index to drop.
   * @param options Optional parameters for this operation.
   * @param callback A node-style callback to be invoked after execution.
   */
  async dropPrimaryIndex(
    bucketName: string,
    options?: DropPrimaryQueryIndexOptions,
    callback?: NodeCallback<void>
  ): Promise<void> {
    if (options instanceof Function) {
      callback = arguments[1]
      options = undefined
    }
    if (!options) {
      options = {}
    }

    const obsReqHandler = new ObservableRequestHandler(
      QueryIndexMgmtOp.QueryIndexDrop,
      this._manager.observabilityInstruments,
      options?.parentSpan
    )
    obsReqHandler.setRequestHttpAttributes()

    try {
      return this._manager.dropIndex(
        bucketName,
        true,
        {
          collectionName: options.collectionName,
          scopeName: options.scopeName,
          name: options.name,
          ignoreIfNotExists: options.ignoreIfNotExists,
          timeout: options.timeout,
        },
        obsReqHandler,
        callback
      )
    } catch (err) {
      obsReqHandler.endWithError(err)
      throw err
    }
  }

  /**
   * Returns a list of indexes for a specific bucket.
   *
   * @param bucketName The name of the bucket to fetch indexes for.
   * @param options Optional parameters for this operation.
   * @param callback A node-style callback to be invoked after execution.
   */
  async getAllIndexes(
    bucketName: string,
    options?: GetAllQueryIndexesOptions,
    callback?: NodeCallback<QueryIndex[]>
  ): Promise<QueryIndex[]> {
    if (options instanceof Function) {
      callback = arguments[1]
      options = undefined
    }
    if (!options) {
      options = {}
    }

    const obsReqHandler = new ObservableRequestHandler(
      QueryIndexMgmtOp.QueryIndexGetAll,
      this._manager.observabilityInstruments,
      options?.parentSpan
    )
    obsReqHandler.setRequestHttpAttributes()

    try {
      return this._manager.getAllIndexes(
        bucketName,
        {
          collectionName: options.collectionName,
          scopeName: options.scopeName,
          timeout: options.timeout,
        },
        obsReqHandler,
        callback
      )
    } catch (err) {
      obsReqHandler.endWithError(err)
      throw err
    }
  }

  /**
   * Starts building any indexes which were previously created with deferred=true.
   *
   * @param bucketName The name of the bucket to perform the build on.
   * @param options Optional parameters for this operation.
   * @param callback A node-style callback to be invoked after execution.
   */
  async buildDeferredIndexes(
    bucketName: string,
    options?: BuildQueryIndexOptions,
    callback?: NodeCallback<string[]>
  ): Promise<string[]> {
    if (options instanceof Function) {
      callback = arguments[1]
      options = undefined
    }
    if (!options) {
      options = {}
    }

    const obsReqHandler = new ObservableRequestHandler(
      QueryIndexMgmtOp.QueryIndexBuildDeferred,
      this._manager.observabilityInstruments,
      options?.parentSpan
    )
    obsReqHandler.setRequestHttpAttributes()

    try {
      return this._manager.buildDeferredIndexes(
        bucketName,
        {
          collectionName: options.collectionName,
          scopeName: options.scopeName,
          timeout: options.timeout,
        },
        obsReqHandler,
        callback
      )
    } catch (err) {
      obsReqHandler.endWithError(err)
      throw err
    }
  }

  /**
   * Waits for a number of indexes to finish creation and be ready to use.
   *
   * @param bucketName The name of the bucket to watch for indexes on.
   * @param indexNames The names of the indexes to watch.
   * @param timeout The maximum time to wait for the index, expressed in milliseconds.
   * @param options Optional parameters for this operation.
   * @param callback A node-style callback to be invoked after execution.
   */
  async watchIndexes(
    bucketName: string,
    indexNames: string[],
    timeout: number,
    options?: WatchQueryIndexOptions,
    callback?: NodeCallback<void>
  ): Promise<void> {
    if (options instanceof Function) {
      callback = arguments[3]
      options = undefined
    }
    if (!options) {
      options = {}
    }

    const obsReqHandler = new ObservableRequestHandler(
      QueryIndexMgmtOp.QueryIndexWatchIndexes,
      this._manager.observabilityInstruments,
      options?.parentSpan
    )
    obsReqHandler.setRequestHttpAttributes()

    try {
      return this._manager.watchIndexes(
        bucketName,
        indexNames,
        timeout,
        {
          collectionName: options.collectionName,
          scopeName: options.scopeName,
          watchPrimary: options.watchPrimary,
        },
        obsReqHandler,
        callback
      )
    } catch (err) {
      obsReqHandler.endWithError(err)
      throw err
    }
  }
}
