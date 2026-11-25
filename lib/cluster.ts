import { AnalyticsExecutor } from './analyticsexecutor'
import { AnalyticsIndexManager } from './analyticsindexmanager'
import {
  AnalyticsMetaData,
  AnalyticsQueryOptions,
  AnalyticsResult,
} from './analyticstypes'
import {
  Authenticator,
  PasswordAuthenticator,
  CertificateAuthenticator,
  JwtAuthenticator,
} from './authenticators'
import type { ImplementedBackend } from './backends'
import binding, { CppClusterCredentials, CppConnection } from './binding'
import { errorFromCpp } from './bindingutilities'
import { Bucket } from './bucket'
import { BucketManager } from './bucketmanager'
import { knownProfiles } from './configProfile'
import { ConnSpec } from './connspec'
import { ConversationalQuery } from './conversationalquery'
import { DiagnoticsExecutor, PingExecutor } from './diagnosticsexecutor'
import { FeatureNotAvailableError } from './errors'
import {
  DiagnosticsOptions,
  DiagnosticsResult,
  PingOptions,
  PingResult,
  WaitUntilReadyOptions,
} from './diagnosticstypes'
import {
  WaitUntilReadyExecutor,
  checkWaitUntilReadyArgs,
} from './waituntilreadyexecutor'
import { EventingFunctionManager } from './eventingfunctionmanager'
import {
  CouchbaseLogger,
  createConsoleLogger,
  Logger,
  NoOpLogger,
  parseLogLevel,
} from './logger'
import { LoggingMeter } from './loggingmeter'
import { warnIfLoggingUnconfigured } from './loggingwarning'
import { Meter } from './metrics'
import { NoOpMeter, NoOpTracer } from './observability'
import { ObservableRequestHandler } from './observabilityhandler'
import { ObservabilityInstruments, StreamingOp } from './observabilitytypes'
import { HttpOpAttributesOptions } from './observabilityutilities'
import {
  CancellableIterator,
  OpenQueryStream,
  QueryExecutor,
} from './queryexecutor'
import { QueryIndexManager } from './queryindexmanager'
import { QueryMetaData, QueryOptions, QueryResult } from './querytypes'
import { SearchExecutor } from './searchexecutor'
import { SearchIndexManager } from './searchindexmanager'
import { SearchQuery } from './searchquery'
import {
  SearchMetaData,
  SearchQueryOptions,
  SearchRequest,
  SearchResult,
  SearchRow,
} from './searchtypes'
import { StreamableRowPromise } from './streamablepromises'
import { ThresholdLoggingTracer } from './thresholdlogging'
import { RequestSpan, RequestTracer } from './tracing'
import { Transactions, TransactionsConfig } from './transactions'
import { Transcoder, DefaultTranscoder } from './transcoders'
import { UserManager } from './usermanager'
import { PromiseHelper, NodeCallback, callbackOf, optionsOf } from './utilities'
import { generateClientString } from './utilities_internal'
import { inspect } from 'util'
/**
 * Specifies the timeout options for the client.
 *
 * @category Core
 */
export interface TimeoutConfig {
  /**
   * Specifies the default timeout for KV operations, specified in millseconds.
   */
  kvTimeout?: number

  /**
   * Specifies the default timeout for durable KV operations, specified in millseconds.
   */
  kvDurableTimeout?: number

  /**
   * Specifies the default timeout for views operations, specified in millseconds.
   */
  viewTimeout?: number

  /**
   * Specifies the default timeout for query operations, specified in millseconds.
   */
  queryTimeout?: number

  /**
   * Specifies the default timeout for analytics query operations, specified in millseconds.
   */
  analyticsTimeout?: number

  /**
   * Specifies the default timeout for search query operations, specified in millseconds.
   */
  searchTimeout?: number

  /**
   * Specifies the default timeout for management operations, specified in millseconds.
   */
  managementTimeout?: number

  /**
   * Specifies the default timeout allocated to complete bootstrap, specified in millseconds.
   */
  bootstrapTimeout?: number

  /**
   * Specifies the default timeout for attempting to connect to a node’s KV service via a socket, specified in millseconds.
   */
  connectTimeout?: number

  /**
   * Specifies the default timeout to resolve DNS name of the node to IP address, specified in millseconds.
   */
  resolveTimeout?: number
}

/**
 * Specifies security options for the client.
 *
 * @category Core
 */
export interface SecurityConfig {
  /**
   * Specifies the path to a trust store file to be used when validating the
   * authenticity of the server when connecting over SSL.
   */
  trustStorePath?: string
}

/**
 * Specifies DNS options for the client.
 *
 * Volatile: This API is subject to change at any time.
 *
 * @category Core
 */
export interface DnsConfig {
  /**
   * Specifies the nameserver to be used for DNS query when connecting.
   */
  nameserver?: string

  /**
   * Specifies the port to be used for DNS query when connecting.
   */
  port?: number

  /**
   * Specifies the default timeout for DNS SRV operations, specified in millseconds.
   */
  dnsSrvTimeout?: number
}

/**
 * Specifies Application Telemetry options for the client.
 *
 * @category Core
 */
export interface AppTelemetryConfig {
  /**
   * Specifies if application telemetry feature should be enabled or not.
   */
  enabled?: boolean

  /**
   * Specifies an endpoint to override the application metrics endpoint discovered during configuration.
   */
  endpoint?: string

  /**
   * Specifies the time to wait before attempting a websocket reconnection, specified in millseconds.
   */
  backoff?: number

  /**
   * Specifies the time to wait between sending consecutive websocket PING commands to the server, specified in millseconds.
   */
  pingInterval?: number

  /**
   * Specifies the time allowed for the server to respond to websocket PING command, specified in millseconds.
   */
  pingTimeout?: number
}

/**
 * Specifies threshold logging options for the client.
 *
 * NOTE:  These options are used to configure the underlying C++ core threshold logging.
 *
 * @category Core
 */
export interface TracingConfig {
  /**
   * Specifies to enable or disable threshold logging.
   * Defaults to true (enabled) if not specified.
   */
  enableTracing?: boolean

  /**
   * Specifies the interval after which the aggregated trace information is logged, specified in millseconds.
   * Defaults to 10000 (10 seconds) if not specified.
   */
  emitInterval?: number

  /**
   * Specifies how many entries to sample per service in each emit interval.
   * Defaults to 64 if not specified.
   */
  sampleSize?: number

  /**
   * Threshold over which the request is taken into account for the KV service, specified in millseconds.
   * Defaults to 500ms if not specified.
   */
  kvThreshold?: number

  /**
   * Threshold over which the request is taken into account for the query service, specified in millseconds.
   * Defaults to 1000ms if not specified.
   */
  queryThreshold?: number

  /**
   * Threshold over which the request is taken into account for the search service, specified in millseconds.
   * Defaults to 1000ms if not specified.
   */
  searchThreshold?: number

  /**
   * Threshold over which the request is taken into account for the analytics service, specified in millseconds.
   * Defaults to 1000ms if not specified.
   */
  analyticsThreshold?: number

  /**
   * Threshold over which the request is taken into account for management operations, specified in millseconds.
   * Defaults to 1000ms if not specified.
   */
  managementThreshold?: number

  /**
   * Threshold over which the request is taken into account for eventing service, specified in millseconds.
   * Defaults to 1000ms if not specified.
   */
  eventingThreshold?: number

  /**
   * Threshold over which the request is taken into account for the views service, specified in millseconds.
   * Defaults to 1000ms if not specified.
   */
  viewsThreshold?: number
}

/**
 * Specifies orphan report logging options for the client.
 *
 * NOTE:  These options are used to configure the underlying C++ core orphan report logging.
 *
 * @category Core
 */
export interface OrphanReporterConfig {
  /**
   * Specifies to enable or disable orphaned response logging.
   * Defaults to true (enabled) if not specified.
   */
  enableOrphanReporting?: boolean

  /**
   * Specifies the interval after which the aggregated orphaned response information is logged, specified in millseconds.
   * Defaults to 10000 (10 seconds) if not specified.
   */
  emitInterval?: number

  /**
   * Specifies how many orphaned response entries to sample per service in each emit interval.
   * Defaults to 64 if not specified.
   */
  sampleSize?: number
}

/**
 * Specifies metrics logging options for the client.
 *
 * NOTE:  These options are used to configure the underlying C++ core metrics logging.
 *
 * @category Core
 */
export interface MetricsConfig {
  /**
   * Specifies to enable or disable metrics logging.
   * Defaults to true (enabled) if not specified.
   */
  enableMetrics?: boolean

  /**
   * Specifies the interval after which metrics information is logged, specified in millseconds.
   * Defaults to 10 minutes if not specified.
   */
  emitInterval?: number
}

/**
 * Specifies the options which can be specified when connecting
 * to a cluster.
 *
 * @category Core
 */
export interface ConnectOptions {
  /**
   * Specifies a username to use for an implicitly created IPasswordAuthenticator
   * used for authentication with the cluster.
   */
  username?: string

  /**
   * Specifies a password to be used in concert with username for authentication.
   *
   * @see ConnectOptions.username
   */
  password?: string

  /**
   * Specifies a specific authenticator to use when connecting to the cluster.
   */
  authenticator?: Authenticator

  /**
   * Specifies the security config for connections of this cluster.
   */
  security?: SecurityConfig

  /**
   * Specifies the default timeouts for various operations performed by the SDK.
   */
  timeouts?: TimeoutConfig

  /**
   * Specifies the default transcoder to use when encoding or decoding document values.
   */
  transcoder?: Transcoder

  /**
   * Specifies the options for transactions.
   */
  transactions?: TransactionsConfig

  /**
   * Specifies the DNS config for connections of this cluster.
   *
   * Volatile: This API is subject to change at any time.
   *
   */
  dnsConfig?: DnsConfig

  /**
   * Applies the specified ConfigProfile options to the cluster.
   *
   * Volatile: This API is subject to change at any time.
   *
   */
  configProfile?: string

  /**
   * Specifies the preferred server group to use for replica operations that specify a non-default
   * read preference.
   */
  preferredServerGroup?: string

  /**
   * Specifies the Application Telemetry config for connections of this cluster.
   *
   */
  appTelemetryConfig?: AppTelemetryConfig

  /**
   * Specifies the request tracer for this cluster.
   */
  tracer?: RequestTracer

  /**
   * Specifies the tracing (threshold logging) config for connections of this cluster.
   */
  tracingConfig?: TracingConfig

  /**
   * Specifies the orphan report logging config for connections of this cluster.
   */
  orphanReporterConfig?: OrphanReporterConfig

  /**
   * Specifies the meter for this cluster.
   */
  meter?: Meter

  /**
   * Specifies the metrics config for connections of this cluster.
   */
  metricsConfig?: MetricsConfig

  /**
   * Provides an implementation of the {@link Logger} interface to be used by the SDK.
   *
   * The native core's logs do not go through this logger yet; the `CBPPLOGLEVEL`
   * environment variable turns them on. See the Logging document.
   */
  logger?: Logger

  /**
   * Wraps sensitive values in the SDK's log output in redaction tags (`<ud>`, `<md>` and `<sd>`),
   * so that a log redaction tool can strip or hash them. The SDK does not remove anything itself.
   *
   * Overrides the `log_redaction` connection string option. Redaction applies to the whole
   * process, and once any cluster enables it, it stays enabled.
   */
  logRedaction?: boolean
}

/**
 * Exposes the operations which are available to be performed against a cluster.
 * Namely the ability to access to Buckets as well as performing management
 * operations against the cluster.
 *
 * @category Core
 */
export class Cluster {
  private _connStr: string
  private _trustStorePath: string
  private _kvTimeout: number
  private _kvDurableTimeout: number
  private _viewTimeout: number
  private _queryTimeout: number
  private _analyticsTimeout: number
  private _searchTimeout: number
  private _managementTimeout: number
  private _connectTimeout: number | undefined
  private _bootstrapTimeout: number | undefined
  private _resolveTimeout: number | undefined
  private _auth: Authenticator
  private _connStrSaslMechanisms: string[] | undefined
  private _conn: CppConnection | undefined
  private _transcoder: Transcoder
  private _txnConfig: TransactionsConfig
  private _transactions?: Transactions
  private _openBuckets: string[]
  private _dnsConfig: DnsConfig | null
  private _preferredServerGroup: string | undefined
  private _logRedaction: boolean | undefined
  private _appTelemetryConfig: AppTelemetryConfig | null
  private _tracer: RequestTracer | undefined
  private _observabilityInstruments: ObservabilityInstruments | undefined
  private _tracingConfig: TracingConfig | null
  private _orphanReporterConfig: OrphanReporterConfig | null
  private _metricsConfig: MetricsConfig | null
  private _meter: Meter | undefined
  private _logger: CouchbaseLogger
  private _closing: boolean
  private _openQueryStreams: Set<OpenQueryStream<CancellableIterator>>
  private _backend: ImplementedBackend | undefined

  /**
   * @internal
   */
  get conn(): CppConnection {
    if (!this._conn) {
      throw new FeatureNotAvailableError(
        new Error('A couchbase2:// cluster has no native addon connection.')
      )
    }
    return this._conn
  }

  /**
   * The protocol backend, set only on a couchbase2 cluster. A facade method
   * that finds one hands the resolved request to it.
   *
   * @internal
   */
  get backend(): ImplementedBackend | undefined {
    return this._backend
  }

  /**
   * @internal
   */
  get closing(): boolean {
    return this._closing
  }

  /**
   * @internal
   */
  get openQueryStreams(): Set<OpenQueryStream<CancellableIterator>> {
    return this._openQueryStreams
  }

  /**
  @internal
  */
  get transcoder(): Transcoder {
    return this._transcoder
  }

  /**
  @internal
  */
  get kvTimeout(): number {
    return this._kvTimeout
  }

  /**
  @internal
  */
  get kvDurableTimeout(): number {
    return this._kvDurableTimeout
  }

  /**
  @internal
  */
  get viewTimeout(): number {
    return this._viewTimeout
  }

  /**
  @internal
  */
  get queryTimeout(): number {
    return this._queryTimeout
  }

  /**
  @internal
  */
  get analyticsTimeout(): number {
    return this._analyticsTimeout
  }

  /**
  @internal
  */
  get searchTimeout(): number {
    return this._searchTimeout
  }

  /**
  @internal
  */
  get managementTimeout(): number {
    return this._managementTimeout
  }

  /**
  @internal
  */
  get bootstrapTimeout(): number | undefined {
    return this._bootstrapTimeout
  }

  /**
  @internal
  */
  get connectTimeout(): number | undefined {
    return this._connectTimeout
  }

  /**
  @internal
  */
  get resolveTimeout(): number | undefined {
    return this._resolveTimeout
  }

  /**
  @internal
  */
  get logger(): CouchbaseLogger {
    return this._logger
  }

  /**
   * @internal
   */
  get observabilityInstruments(): ObservabilityInstruments {
    return this._observabilityInstruments as ObservabilityInstruments
  }

  /**
   * @internal
   */
  [inspect.custom](): Record<string, any> {
    const { _auth, ...rest } = this
    return { ...rest, _auth: '***hidden***' }
  }

  /**
   * @internal
   */
  toJSON(): Record<string, any> {
    const { _auth, ...rest } = this
    return { ...rest, _auth: '***hidden***' }
  }

  /**
  @internal
  @deprecated Use the static sdk-level {@link connect} method instead.
  */
  constructor(connStr: string, options?: ConnectOptions) {
    // Copy before normalising: the options object belongs to the caller, and
    // the defaulting below, plus any config profile, writes to it.
    options = { ...options }

    if (!options.security) {
      options.security = {}
    }
    if (!options.timeouts) {
      options.timeouts = {}
    }

    this._connStr = connStr
    this._trustStorePath = options.security.trustStorePath || ''

    if (options.configProfile) {
      knownProfiles.applyProfile(options.configProfile, options)
    }
    this._kvTimeout = options.timeouts.kvTimeout || 2500
    this._kvDurableTimeout = options.timeouts.kvDurableTimeout || 10000
    this._viewTimeout = options.timeouts.viewTimeout || 75000
    this._queryTimeout = options.timeouts.queryTimeout || 75000
    this._analyticsTimeout = options.timeouts.analyticsTimeout || 75000
    this._searchTimeout = options.timeouts.searchTimeout || 75000
    this._managementTimeout = options.timeouts.managementTimeout || 75000
    this._bootstrapTimeout = options.timeouts?.bootstrapTimeout
    this._connectTimeout = options.timeouts?.connectTimeout
    this._resolveTimeout = options.timeouts?.resolveTimeout

    if (options.transcoder) {
      this._transcoder = options.transcoder
    } else {
      this._transcoder = new DefaultTranscoder()
    }

    if (options.preferredServerGroup) {
      this._preferredServerGroup = options.preferredServerGroup
    }

    this._logRedaction = options.logRedaction

    if (options.transactions) {
      this._txnConfig = options.transactions
    } else {
      this._txnConfig = {}
    }

    if (options.username || options.password) {
      if (options.authenticator) {
        throw new Error(
          'Cannot specify authenticator along with username/password.'
        )
      }

      this._auth = {
        username: options.username || '',
        password: options.password || '',
      }
    } else if (options.authenticator) {
      this._auth = options.authenticator
    } else {
      this._auth = {
        username: '',
        password: '',
      }
    }

    if (
      options.dnsConfig &&
      (options.dnsConfig.nameserver ||
        options.dnsConfig.port ||
        options.dnsConfig.dnsSrvTimeout)
    ) {
      this._dnsConfig = {
        nameserver: options.dnsConfig.nameserver,
        port: options.dnsConfig.port,
        dnsSrvTimeout: options.dnsConfig.dnsSrvTimeout || 500,
      }
    } else {
      this._dnsConfig = null
    }

    if (options.appTelemetryConfig) {
      this._appTelemetryConfig = {
        enabled: options.appTelemetryConfig.enabled,
        endpoint: options.appTelemetryConfig.endpoint,
        backoff: options.appTelemetryConfig.backoff,
        pingInterval: options.appTelemetryConfig.pingInterval,
        pingTimeout: options.appTelemetryConfig.pingTimeout,
      }
    } else {
      this._appTelemetryConfig = null
    }

    if (options.tracer) {
      this._tracer = options.tracer
    }

    if (options.tracingConfig) {
      this._tracingConfig = {
        enableTracing: options.tracingConfig.enableTracing,
        emitInterval: options.tracingConfig.emitInterval,
        sampleSize: options.tracingConfig.sampleSize,
        kvThreshold: options.tracingConfig.kvThreshold,
        queryThreshold: options.tracingConfig.queryThreshold,
        searchThreshold: options.tracingConfig.searchThreshold,
        analyticsThreshold: options.tracingConfig.analyticsThreshold,
        managementThreshold: options.tracingConfig.managementThreshold,
        eventingThreshold: options.tracingConfig.eventingThreshold,
        viewsThreshold: options.tracingConfig.viewsThreshold,
      }
    } else {
      this._tracingConfig = null
    }

    if (options.orphanReporterConfig) {
      this._orphanReporterConfig = {
        enableOrphanReporting:
          options.orphanReporterConfig.enableOrphanReporting,
        emitInterval: options.orphanReporterConfig.emitInterval,
        sampleSize: options.orphanReporterConfig.sampleSize,
      }
    } else {
      this._orphanReporterConfig = null
    }

    if (options.meter) {
      this._meter = options.meter
    }

    if (options.metricsConfig) {
      this._metricsConfig = {
        enableMetrics: options.metricsConfig.enableMetrics,
        emitInterval: options.metricsConfig.emitInterval,
      }
    } else {
      this._metricsConfig = null
    }

    if (!options.logger) {
      const envLogLevel = process.env.CNLOGLEVEL
      if (envLogLevel) {
        const level = parseLogLevel(envLogLevel)
        if (level !== undefined) {
          this._logger = createConsoleLogger(level)
        } else {
          this._logger = new CouchbaseLogger(new NoOpLogger())
        }
      } else {
        this._logger = new CouchbaseLogger(new NoOpLogger())
      }
    } else {
      this._logger =
        options.logger instanceof CouchbaseLogger
          ? options.logger
          : new CouchbaseLogger(options.logger)
    }

    this._openBuckets = []
    this._closing = false
    this._openQueryStreams = new Set()
    // A couchbase2:// cluster never creates the addon's connection, so it does
    // not load the addon.
    const couchbase2 = ConnSpec.parse(connStr).scheme === 'couchbase2'
    if (!couchbase2) {
      this._conn = new binding.Connection()
    }
    warnIfLoggingUnconfigured({
      couchbase2,
      coreLoggerState: couchbase2 ? undefined : binding.coreLoggerState,
      hasLogger: options.logger !== undefined,
      env: process.env,
    })
  }

  /**
  @internal
  */
  static connect(
    connStr: string,
    options?: ConnectOptions,
    callback?: NodeCallback<Cluster>
  ): Promise<Cluster> {
    return PromiseHelper.wrapAsync(async () => {
      const cluster = new Cluster(connStr, options)
      await cluster._connect()
      return cluster
    }, callback)
  }

  /**
   * Creates a Bucket object reference to a specific bucket.
   *
   * @param bucketName The name of the bucket to reference.
   */
  bucket(bucketName: string): Bucket {
    if (this._conn && !this._openBuckets.includes(bucketName)) {
      this._conn.openBucket(bucketName, (err) => {
        if (err) {
          // BUG(JSCBC-1011): Move this to log framework once it is implemented.
          console.error(`failed to open bucket: ${bucketName}`, err)
        }
      })
      this._openBuckets.push(bucketName)
    }

    return new Bucket(this, bucketName)
  }

  /**
   * Returns a UserManager which can be used to manage the users
   * of this cluster.
   */
  users(): UserManager {
    return new UserManager(this)
  }

  /**
   * Returns a BucketManager which can be used to manage the buckets
   * of this cluster.
   */
  buckets(): BucketManager {
    return new BucketManager(this)
  }

  /**
   * Returns a QueryIndexManager which can be used to manage the query indexes
   * of this cluster.
   */
  queryIndexes(): QueryIndexManager {
    return new QueryIndexManager(this)
  }

  /**
   * Returns a AnalyticsIndexManager which can be used to manage the analytics
   * indexes of this cluster.
   */
  analyticsIndexes(): AnalyticsIndexManager {
    return new AnalyticsIndexManager(this)
  }

  /**
   * Returns a SearchIndexManager which can be used to manage the search
   * indexes of this cluster.
   */
  searchIndexes(): SearchIndexManager {
    return new SearchIndexManager(this)
  }

  /**
   * Returns a EventingFunctionManager which can be used to manage the eventing
   * functions of this cluster.
   * Uncommitted: This API is subject to change in the future.
   */
  eventingFunctions(): EventingFunctionManager {
    return new EventingFunctionManager(this)
  }

  /**
   * Returns a Transactions object which can be used to perform transactions
   * on this cluster.
   */
  transactions(): Transactions {
    if (!this._transactions) {
      this._transactions = new Transactions(this, this._txnConfig)
    }
    return this._transactions
  }

  /**
   * Executes a N1QL query against the cluster.
   *
   * @param statement The N1QL statement to execute.
   * @param options Optional parameters for this operation.
   * @param callback A node-style callback to be invoked after execution.
   *   Deprecated: await the returned promise instead.
   */
  query<TRow = any>(
    statement: string,
    options?: QueryOptions,
    callback?: NodeCallback<QueryResult<TRow>>
  ): StreamableRowPromise<QueryResult<TRow>, TRow, QueryMetaData> {
    callback = callbackOf(options, callback)
    options = optionsOf(options)

    const options_ = options
    const backend = this._backend
    if (backend) {
      const obs = this._streamingRequestHandler(
        StreamingOp.Query,
        options_.parentSpan,
        {
          statement,
          queryContext: options_.queryContext,
          queryOptions: options_,
        }
      )
      return PromiseHelper.wrapAsync(
        () => backend.query.query<TRow>(statement, options_, undefined, obs),
        callback
      )
    }

    const exec = new QueryExecutor(this)
    return PromiseHelper.wrapAsync(
      () => exec.query<TRow>(statement, options_),
      callback
    )
  }

  /**
   * Returns a ConversationalQuery, for one-shot natural-language queries and
   * multi-turn chats.
   *
   * @throws {@link FeatureNotAvailableError} On a couchbase2:// cluster.
   */
  conversationalQuery(): ConversationalQuery {
    if (this._backend) {
      throw new FeatureNotAvailableError(
        new Error(
          'Conversational Query is not supported on a couchbase2:// connection.'
        )
      )
    }
    return new ConversationalQuery(this)
  }

  /**
   * Executes an analytics query against the cluster.
   *
   * @param statement The analytics statement to execute.
   * @param options Optional parameters for this operation.
   * @param callback A node-style callback to be invoked after execution.
   *   Deprecated: await the returned promise instead.
   */
  analyticsQuery<TRow = any>(
    statement: string,
    options?: AnalyticsQueryOptions,
    callback?: NodeCallback<AnalyticsResult<TRow>>
  ): StreamableRowPromise<AnalyticsResult<TRow>, TRow, AnalyticsMetaData> {
    callback = callbackOf(options, callback)
    options = optionsOf(options)

    const exec = new AnalyticsExecutor(this)

    const options_ = options
    return PromiseHelper.wrapAsync(
      () => exec.query<TRow>(statement, options_),
      callback
    )
  }

  /**
   * Executes a search query against the cluster.
   *
   * @param indexName The name of the index to query.
   * @param query The SearchQuery describing the query to execute.
   * @param options Optional parameters for this operation.
   * @param callback A node-style callback to be invoked after execution.
   *   Deprecated: await the returned promise instead.
   */
  searchQuery(
    indexName: string,
    query: SearchQuery,
    options?: SearchQueryOptions,
    callback?: NodeCallback<SearchResult>
  ): StreamableRowPromise<SearchResult, SearchRow, SearchMetaData> {
    callback = callbackOf(options, callback)
    options = optionsOf(options)

    const options_ = options
    const backend = this._backend
    if (backend) {
      const obs = this._streamingRequestHandler(
        StreamingOp.Search,
        options_.parentSpan,
        {}
      )
      return PromiseHelper.wrapAsync(
        () => backend.search.search(indexName, query, options_, undefined, obs),
        callback
      )
    }

    const exec = new SearchExecutor(this)
    return PromiseHelper.wrapAsync(
      () => exec.query(indexName, query, options_),
      callback
    )
  }

  /**
   * Executes a search query against the cluster.
   *
   * @param indexName The name of the index to query.
   * @param request The SearchRequest describing the search to execute.
   * @param options Optional parameters for this operation.
   * @param callback A node-style callback to be invoked after execution.
   *   Deprecated: await the returned promise instead.
   */
  search(
    indexName: string,
    request: SearchRequest,
    options?: SearchQueryOptions,
    callback?: NodeCallback<SearchResult>
  ): StreamableRowPromise<SearchResult, SearchRow, SearchMetaData> {
    callback = callbackOf(options, callback)
    options = optionsOf(options)

    const options_ = options
    const backend = this._backend
    if (backend) {
      const obs = this._streamingRequestHandler(
        StreamingOp.Search,
        options_.parentSpan,
        {}
      )
      return PromiseHelper.wrapAsync(
        () =>
          backend.search.search(indexName, request, options_, undefined, obs),
        callback
      )
    }

    const exec = new SearchExecutor(this)
    return PromiseHelper.wrapAsync(
      () => exec.query(indexName, request, options_),
      callback
    )
  }

  /**
   * Returns a diagnostics report about the currently active connections with the
   * cluster.  Includes information about remote and local addresses, last activity,
   * and other diagnostics information.
   *
   * @param options Optional parameters for this operation.
   * @param callback A node-style callback to be invoked after execution.
   *   Deprecated: await the returned promise instead.
   */
  diagnostics(
    options?: DiagnosticsOptions,
    callback?: NodeCallback<DiagnosticsResult>
  ): Promise<DiagnosticsResult> {
    callback = callbackOf(options, callback)
    options = optionsOf(options)

    const exec = new DiagnoticsExecutor(this)

    const options_ = options
    return PromiseHelper.wrapAsync(() => exec.diagnostics(options_), callback)
  }

  /**
   * Performs a ping operation against the cluster.  Pinging the services which
   * are specified (or all services if none are specified).  Returns a report
   * which describes the outcome of the ping operations which were performed.
   *
   * @param options Optional parameters for this operation.
   * @param callback A node-style callback to be invoked after execution.
   *   Deprecated: await the returned promise instead.
   */
  ping(
    options?: PingOptions,
    callback?: NodeCallback<PingResult>
  ): Promise<PingResult> {
    callback = callbackOf(options, callback)
    options = optionsOf(options)

    const exec = new PingExecutor(this)

    const options_ = options
    return PromiseHelper.wrapAsync(() => exec.ping(options_), callback)
  }

  /**
   * Waits until the cluster reaches the desired state or the timeout elapses.
   * The default desired state is ClusterState.Online.
   *
   * On a couchbase2:// cluster this waits for the gateway's health check,
   * which covers the whole cluster, and does not use `serviceTypes` or
   * `desiredState`.
   *
   * @param timeout The time in milliseconds to wait for the cluster to become ready.
   * @param options Optional parameters for this operation.
   * @param callback A callback to be invoked after execution.
   *   Deprecated: await the returned promise instead.
   */
  waitUntilReady(
    timeout: number,
    options?: WaitUntilReadyOptions,
    callback?: NodeCallback<void>
  ): Promise<void> {
    callback = callbackOf(options, callback)
    options = optionsOf(options)

    const timeout_ = timeout
    const options_ = options
    const backend = this._backend
    if (backend) {
      return PromiseHelper.wrapAsync(async () => {
        if (checkWaitUntilReadyArgs(timeout_, options_)) {
          await backend.waitUntilReady(timeout_, options_)
        }
      }, callback)
    }

    const exec = new WaitUntilReadyExecutor(this)
    return PromiseHelper.wrapAsync(
      () => exec.waitUntilReady(timeout_, options_),
      callback
    )
  }

  /**
   * Shuts down this cluster object.  Cleaning up all resources associated with it.
   *
   * @param callback A node-style callback to be invoked after execution.
   *   Deprecated: await the returned promise instead.
   */
  close(callback?: NodeCallback<void>): Promise<void> {
    return PromiseHelper.wrapAsync(async () => {
      this._closing = true
      await this._cancelQueryStreams()

      if (this._transactions) {
        await this._transactions._close()
        this._transactions = undefined
      }

      if (this._tracer instanceof ThresholdLoggingTracer) {
        this._tracer.cleanup()
      }

      if (this._meter instanceof LoggingMeter) {
        this._meter.cleanup()
      }

      if (this._backend) {
        await this._backend.close()
      }

      const conn = this._conn
      if (!conn) {
        return
      }

      return PromiseHelper.wrap<void>((wrapCallback) => {
        conn.shutdown((cppErr) => {
          wrapCallback(errorFromCpp(cppErr))
        })
      })
    }, callback)
  }

  /**
   * @internal
   */
  async _cancelQueryStreams(): Promise<void> {
    const streams = Array.from(this._openQueryStreams)
    streams.forEach((stream) => stream.cancel())
    await Promise.all(streams.map((stream) => stream.ended))
  }

  /**
   * Update the credentials used by this cluster.
   *
   * @param auth The new credentials to use.
   */
  updateCredentials(auth: Authenticator): void {
    if (this._backend) {
      this._backend.updateCredentials(auth)
      return
    }
    const cppErr = this.conn.updateCredentials(
      this._getCppCredentials(auth, this._connStrSaslMechanisms)
    )
    if (cppErr) {
      const err = errorFromCpp(cppErr)
      throw err
    }
  }

  /**
   * The handler a query or search over a backend is traced and metered
   * with. The backend ends it when the stream ends.
   *
   * @internal
   */
  _streamingRequestHandler(
    op: StreamingOp,
    parentSpan: RequestSpan | undefined,
    attributes: HttpOpAttributesOptions
  ): ObservableRequestHandler {
    const obs = new ObservableRequestHandler(
      op,
      this.observabilityInstruments,
      parentSpan
    )
    obs.setRequestHttpAttributes(attributes)
    return obs
  }

  /**
   * @internal
   */
  _getClusterLabels(): Record<string, string | undefined> {
    if (!this._conn) {
      return { clusterName: undefined, clusterUUID: undefined }
    }
    const resp = this._conn.getClusterLabels()
    return { clusterName: resp.clusterName, clusterUUID: resp.clusterUUID }
  }

  private _getCppCredentials(
    auth: Authenticator,
    saslMechanisms?: string[]
  ): CppClusterCredentials {
    const authOpts: CppClusterCredentials = {}

    if (auth) {
      const passAuth = auth as PasswordAuthenticator
      if (passAuth.username || passAuth.password) {
        authOpts.username = passAuth.username
        authOpts.password = passAuth.password

        // Authenticator mechanisms override the connstr's.
        const mechanisms = passAuth.allowed_sasl_mechanisms ?? saslMechanisms
        if (mechanisms) {
          authOpts.allowed_sasl_mechanisms = mechanisms
        }
      }

      const certAuth = auth as CertificateAuthenticator
      if (certAuth.certificatePath || certAuth.keyPath) {
        authOpts.certificate_path = certAuth.certificatePath
        authOpts.key_path = certAuth.keyPath
      }

      const jwtAuth = auth as JwtAuthenticator
      if (jwtAuth.token) {
        authOpts.jwt_token = jwtAuth.token
      }
    }

    return authOpts
  }

  private _setupObservability(): [boolean, boolean] {
    // [tracing|metrics] is explicitly disabled IFF:
    //            we have a [tracing|metrics]Config AND [tracing|metrics]Config.enable[Tracing|Metrics] === false
    // _[tracing|metrics]Config = null                          => FALSE
    // _[tracing|metrics]Config = undefined                     => FALSE
    // _[tracing|metrics]Config.enable[Tracing|Metrics] = true  => FALSE
    // _[tracing|metrics]Config.enable[Tracing|Metrics] = false => TRUE

    const tracingExplicitlyDisabled =
      (this._tracingConfig ?? false) && !this._tracingConfig?.enableTracing
    // we want to enable tracing IFF we don't have a tracer && tracing was NOT explicitly disabled
    const enableTracing =
      typeof this._tracer !== 'undefined' || !tracingExplicitlyDisabled

    // if tracing is enabled, but we don't have a tracer, default to the ThresholdLoggingTracer
    if (enableTracing && !this._tracer) {
      this._tracer = new ThresholdLoggingTracer(
        this._logger,
        this._tracingConfig
      )
    }
    // if we don't have a tracer at this point, tracing is NOT enabled, use the NoOpTracer
    if (!this._tracer) {
      this._tracer = new NoOpTracer()
    }

    const metricsExplicitlyDisabled =
      (this._metricsConfig ?? false) && !this._metricsConfig?.enableMetrics
    // we want to enable metrics IFF we don't have a meter && metrics was NOT explicitly disabled
    const enableMetrics =
      typeof this._meter !== 'undefined' || !metricsExplicitlyDisabled

    // if metrics is enabled, but we don't have a meter, default to the LoggingMeter
    if (enableMetrics && !this._meter) {
      this._meter = new LoggingMeter(
        this._logger,
        this._metricsConfig?.emitInterval
      )
    }
    // if we don't have a meter at this point, metrics is NOT enabled, use the NoOpMeter
    if (!this._meter) {
      this._meter = new NoOpMeter()
    }

    this._observabilityInstruments = new ObservabilityInstruments(
      this._tracer,
      this._meter,
      () => this._getClusterLabels()
    )

    return [enableTracing, enableMetrics]
  }

  private async _connect() {
    const conn = this._conn
    if (!conn) {
      await this._connectCouchbase2()
      return
    }

    return new Promise((resolve, reject) => {
      const dsnObj = ConnSpec.parse(this._connStr)

      dsnObj.options.user_agent_extra = generateClientString()

      //trust_store_path is legacy, C++ SDK expects trust_certificate
      if (
        'trust_store_path' in dsnObj.options &&
        !('trust_certificate' in dsnObj.options)
      ) {
        dsnObj.options.trust_certificate = dsnObj.options.trust_store_path
        delete dsnObj.options['trust_store_path']
      }
      //if trust store was passed in via `SecurityConfig` override connstr
      if (this._trustStorePath) {
        dsnObj.options.trust_certificate = this._trustStorePath
      }

      if (this.bootstrapTimeout) {
        dsnObj.options['bootstrap_timeout'] = this.bootstrapTimeout.toString()
      }
      if (this.connectTimeout) {
        dsnObj.options['kv_connect_timeout'] = this.connectTimeout.toString()
      }
      if (this.resolveTimeout) {
        dsnObj.options['resolve_timeout'] = this.resolveTimeout.toString()
      }
      if (this._preferredServerGroup) {
        dsnObj.options['server_group'] = this._preferredServerGroup
      }
      if (this._logRedaction !== undefined) {
        dsnObj.options['log_redaction'] = this._logRedaction ? 'true' : 'false'
      }

      const connStr = dsnObj.toString()
      // lets allow `allowed_sasl_mechanisms` to override legacy connstr option
      let saslMechansims: string[] | undefined
      for (const saslKey of ['sasl_mech_force', 'allowed_sasl_mechanisms']) {
        if (!(saslKey in dsnObj.options)) {
          continue
        }
        if (typeof dsnObj.options[saslKey] === 'string') {
          saslMechansims = [dsnObj.options[saslKey] as string]
        } else {
          saslMechansims = dsnObj.options[saslKey] as string[]
        }
        delete dsnObj.options[saslKey]
      }

      this._connStrSaslMechanisms = saslMechansims
      const authOpts = this._getCppCredentials(this._auth, saslMechansims)

      const [enableTracing, _enableMetrics] = this._setupObservability()

      conn.connect(
        connStr,
        authOpts,
        this._dnsConfig,
        this._appTelemetryConfig,
        enableTracing,
        this._orphanReporterConfig,
        (cppErr) => {
          if (cppErr) {
            const err = errorFromCpp(cppErr)
            return reject(err)
          }
          resolve(null)
        }
      )
    })
  }

  /**
   * Opens the couchbase2 backend. Nothing is sent: the channel connects on
   * the first call.
   */
  private async _connectCouchbase2(): Promise<void> {
    // grpc-js loads only here, so a classic cluster never loads it. A require
    // rather than an import(), so a module loader that installs no dynamic
    // import callback can still connect.
    const { Couchbase2Backend } =
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      require('./couchbase2/backend') as typeof import('./couchbase2/backend.js')

    const ignoredConnectOptions: string[] = []
    const unused: [string, unknown][] = [
      ['timeouts.bootstrapTimeout', this._bootstrapTimeout],
      ['timeouts.connectTimeout', this._connectTimeout],
      ['timeouts.resolveTimeout', this._resolveTimeout],
      ['dnsConfig', this._dnsConfig],
      ['preferredServerGroup', this._preferredServerGroup],
      ['appTelemetryConfig', this._appTelemetryConfig],
    ]
    for (const [name, value] of unused) {
      if (value !== undefined && value !== null) {
        ignoredConnectOptions.push(name)
      }
    }

    this._backend = new Couchbase2Backend({
      connStr: this._connStr,
      auth: this._auth,
      trustStorePath: this._trustStorePath,
      logger: this._logger,
      queryTimeout: this._queryTimeout,
      searchTimeout: this._searchTimeout,
      ignoredConnectOptions,
      logRedaction: this._logRedaction,
    })
    this._setupObservability()
  }
}
