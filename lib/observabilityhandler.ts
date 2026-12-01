import { CppWrapperSdkChildSpan, CppWrapperSdkSpan, HiResTime } from './binding'
import { DurabilityLevel } from './generaltypes'
import { NoOpMeter, NoOpTracer } from './observability'
import { Meter } from './metrics'
import { ObservabilityInstruments } from './observabilitytypes'
import {
  AttributeValue,
  CppOpAttributeName,
  CppOpAttributeNameToOpAttributeNameMap,
  DatastructureOp,
  HttpOpType,
  KeyValueOp,
  isCppAttribute,
  OpType,
  OpAttributeName,
  SpanStatus,
  SpanStatusCode,
  serviceNameFromOpType,
  ServiceName,
} from './observabilitytypes'
import {
  durabilityAttributeOf,
  getAttributesForHttpOpType,
  getAttributesForKeyValueOpType,
  getCoreSpanEndTime,
  getLatestTime,
  HttpOpAttributesOptions,
  KeyValueKeyspace,
  timeInputToHiResTime,
} from './observabilityutilities'
import { hiResTimeToMicros, getHiResTimeDelta } from './observabilityutilities'
import { RequestSpan, RequestTracer } from './tracing'
import { getErrorMessage } from './utilities'

const _DATASTRUCTURE_OPS = new Set<string>(Object.values(DatastructureOp))

/**
 * @internal
 */
class ObservableRequestHandlerTracerImpl {
  private readonly _tracer: RequestTracer
  private readonly _getClusterLabelsFn:
    | (() => Record<string, string | undefined>)
    | undefined
  private _opType: OpType
  private _serviceName: ServiceName
  private _startTime: HiResTime
  private _wrappedSpan: WrappedSpan
  private _processedCoreSpan: boolean
  private _endTime: HiResTime | undefined
  private _retries: number | undefined
  constructor(
    opType: OpType,
    observabilityInstruments: ObservabilityInstruments,
    parentSpan?: RequestSpan,
    startTime?: HiResTime
  ) {
    this._startTime = startTime ?? timeInputToHiResTime()
    this._opType = opType
    this._serviceName = serviceNameFromOpType(opType)
    this._tracer = observabilityInstruments.tracer
    this._getClusterLabelsFn = observabilityInstruments.clusterLabelsFn
    this._wrappedSpan = new WrappedSpan(
      this._serviceName,
      this._opType,
      this._tracer,
      this._startTime,
      parentSpan
    )
    this._processedCoreSpan = false
  }

  /**
   * @internal
   */
  get clusterName(): string | undefined {
    return this._wrappedSpan.clusterName
  }

  /**
   * @internal
   */
  get clusterUUID(): string | undefined {
    return this._wrappedSpan.clusterUUID
  }

  /**
   * @internal
   */
  get wrapperSpanName(): string {
    return this._wrappedSpan.name
  }

  /**
   * @internal
   */
  get wrappedSpan(): WrappedSpan {
    return this._wrappedSpan
  }

  /**
   * @internal
   */
  maybeAddEncodingSpan(encodeFn: () => [Buffer, number]): [Buffer, number] {
    return this._wrappedSpan.maybeAddEncodingSpan(encodeFn)
  }

  /**
   * @internal
   */
  maybeCreateEncodingSpan(encodeFn: () => [Buffer, number]): [Buffer, number] {
    return this._wrappedSpan.maybeCreateEncodingSpan(encodeFn)
  }

  /**
   * @internal
   */
  end(): void {
    if (!this._processedCoreSpan && this._retries !== undefined) {
      this._wrappedSpan.setRetryAttribute(this._retries)
    }
    this._endTime = timeInputToHiResTime()
    this._wrappedSpan.end(this._endTime)
  }

  /**
   * @internal
   */
  endWithError(error?: any): void {
    // Without a core span the request either failed before reaching the core
    // or retries outside it, so its retries are the ones recorded here.
    if (!this._processedCoreSpan) {
      if (this._getClusterLabelsFn) {
        this._wrappedSpan.setClusterLabels(this._getClusterLabelsFn())
      }
      this._wrappedSpan.setRetryAttribute(this._retries ?? 0)
    }
    if (error) {
      this._wrappedSpan.setStatus({
        code: SpanStatusCode.ERROR,
        message: getErrorMessage(error),
      })
    } else {
      this._wrappedSpan.setStatus({
        code: SpanStatusCode.ERROR,
      })
    }
    this.end()
  }

  /**
   * @internal
   */
  reset(
    opType: OpType,
    parentSpan?: RequestSpan,
    withError: boolean = false
  ): void {
    if (withError) {
      this.endWithError()
    }
    this._startTime = timeInputToHiResTime()
    this._opType = opType
    this._serviceName = serviceNameFromOpType(opType)
    this._endTime = undefined
    this._wrappedSpan = new WrappedSpan(
      this._serviceName,
      this._opType,
      this._tracer,
      this._startTime,
      parentSpan
    )
  }

  /**
   * @internal
   */
  processCoreSpan(coreSpan?: CppWrapperSdkSpan): void {
    if (!coreSpan) {
      return
    }
    this._wrappedSpan.processCoreSpan(coreSpan)
    this._processedCoreSpan = true
  }

  /**
   * @internal
   */
  recordRetries(count: number): void {
    this._retries = count
  }

  /**
   * @internal
   */
  setRequestHttpAttributes(options?: HttpOpAttributesOptions): void {
    const opAttrs = getAttributesForHttpOpType(
      this._opType as HttpOpType,
      options
    )
    for (const [k, v] of Object.entries(opAttrs)) {
      this._wrappedSpan.setAttribute(k, v)
    }
  }

  /**
   * @internal
   */
  setRequestKeyValueAttributes(
    keyspace: KeyValueKeyspace,
    durability?: DurabilityLevel
  ): void {
    this._wrappedSpan.setAttribute(OpAttributeName.SystemName, 'couchbase')
    this._wrappedSpan.setAttribute(
      OpAttributeName.Service,
      ServiceName.KeyValue
    )
    this._wrappedSpan.setAttribute(OpAttributeName.OperationName, this._opType)
    this._wrappedSpan.setAttribute(OpAttributeName.BucketName, keyspace.bucket)
    this._wrappedSpan.setAttribute(OpAttributeName.ScopeName, keyspace.scope)
    this._wrappedSpan.setAttribute(
      OpAttributeName.CollectionName,
      keyspace.collection
    )
    const durabilityAttr = durabilityAttributeOf(durability)
    if (durabilityAttr) {
      this._wrappedSpan.setAttribute(
        OpAttributeName.DurabilityLevel,
        durabilityAttr
      )
    }
  }
}

/**
 * @internal
 */
class ObservableRequestHandlerNoOpTracerImpl {
  private _opType: OpType
  private _wrappedSpan: WrappedSpan | undefined
  constructor(
    opType: OpType,
    _observabilityInstruments: ObservabilityInstruments,
    _parentSpan?: RequestSpan
  ) {
    this._opType = opType
  }

  /**
   * @internal
   */
  get clusterName(): string | undefined {
    return undefined
  }

  /**
   * @internal
   */
  get clusterUUID(): string | undefined {
    return undefined
  }

  /**
   * @internal
   */
  get wrapperSpanName(): string {
    return ''
  }

  /**
   * @internal
   */
  get wrappedSpan(): WrappedSpan | undefined {
    return this._wrappedSpan
  }

  /**
   * @internal
   */
  end(): void {}

  /**
   * @internal
   */
  endWithError(_error?: any): void {}

  /**
   * @internal
   */
  maybeAddEncodingSpan(encodeFn: () => [Buffer, number]): [Buffer, number] {
    return encodeFn()
  }

  /**
   * @internal
   */
  maybeCreateEncodingSpan(encodeFn: () => [Buffer, number]): [Buffer, number] {
    return encodeFn()
  }

  /**
   * @internal
   */
  processCoreSpan(_coreSpan?: CppWrapperSdkSpan): void {}

  /**
   * @internal
   */
  recordRetries(_count: number): void {}

  /**
   * @internal
   */
  reset(
    _opType: OpType,
    _parentSpan?: RequestSpan,
    _withError: boolean = false
  ): void {}

  /**
   * @internal
   */
  setRequestHttpAttributes(_options?: HttpOpAttributesOptions): void {}

  /**
   * @internal
   */
  setRequestKeyValueAttributes(
    _keyspace: KeyValueKeyspace,
    _durability?: DurabilityLevel
  ): void {}
}

/**
 * @internal
 */
class ObservableRequestHandlerNoOpMeterImpl {
  private _opType: OpType
  constructor(
    opType: OpType,
    _observabilityInstruments: ObservabilityInstruments
  ) {
    this._opType = opType
  }

  /**
   * @internal
   */
  setRequestKeyValueAttributes(
    _keyspace: KeyValueKeyspace,
    _durability?: DurabilityLevel
  ): void {}

  /**
   * @internal
   */
  setRequestHttpAttributes(_options?: HttpOpAttributesOptions): void {}

  /**
   * @internal
   */
  processEnd(
    _clusterName?: string,
    _clusterUUID?: string,
    _error?: any
  ): void {}

  /**
   * @internal
   */
  reset(
    _opType: OpType,
    _clusterName?: string,
    _clusterUUID?: string,
    _error?: any
  ): void {}
}

/**
 * @internal
 */
class ObservableRequestHandlerMeterImpl {
  private _opType: OpType
  private _serviceName: ServiceName
  private readonly _meter: Meter
  private readonly _getClusterLabelsFn:
    | (() => Record<string, string | undefined>)
    | undefined
  private readonly _ignoreTopLevelOp: boolean
  private _startTime: HiResTime
  private _attrs: Record<string, AttributeValue> = {}

  constructor(
    opType: OpType,
    observabilityInstruments: ObservabilityInstruments,
    startTime?: HiResTime
  ) {
    this._opType = opType
    this._serviceName = serviceNameFromOpType(opType)
    this._meter = observabilityInstruments.meter
    this._getClusterLabelsFn = observabilityInstruments.clusterLabelsFn
    this._startTime = startTime ?? timeInputToHiResTime()
    this._ignoreTopLevelOp = _DATASTRUCTURE_OPS.has(opType as string)
  }

  /**
   * @internal
   */
  setRequestKeyValueAttributes(keyspace: KeyValueKeyspace): void {
    this._attrs = getAttributesForKeyValueOpType(
      this._opType as KeyValueOp,
      keyspace
    )
  }

  /**
   * @internal
   */
  setRequestHttpAttributes(options?: HttpOpAttributesOptions): void {
    this._attrs = getAttributesForHttpOpType(
      this._opType as HttpOpType,
      options
    )
  }

  /**
   * @internal
   */
  processEnd(clusterName?: string, clusterUUID?: string, error?: any): void {
    const endTime = timeInputToHiResTime()
    const duration = hiResTimeToMicros(
      getHiResTimeDelta(this._startTime, endTime)
    )
    if (this._ignoreTopLevelOp) {
      return
    }

    // Get cluster labels if not provided
    if (
      this._getClusterLabelsFn &&
      (clusterName === undefined || clusterUUID === undefined)
    ) {
      const clusterLabels = this._getClusterLabelsFn()
      clusterName = clusterName || clusterLabels.clusterName
      clusterUUID = clusterUUID || clusterLabels.clusterUUID
    }

    // Build final tags
    const tags: Record<string, string> = {
      ...(this._attrs as Record<string, string>),
    }

    if (Object.keys(tags).length === 0) {
      tags[OpAttributeName.SystemName] = 'couchbase'
      tags[OpAttributeName.Service] = this._serviceName
      tags[OpAttributeName.OperationName] = this._getOpName()
      tags[OpAttributeName.ReservedUnit] = OpAttributeName.ReservedUnitSeconds
    } else {
      tags[OpAttributeName.ReservedUnit] = OpAttributeName.ReservedUnitSeconds
    }

    // Add cluster labels
    if (clusterName) {
      tags[OpAttributeName.ClusterName] = clusterName
    }
    if (clusterUUID) {
      tags[OpAttributeName.ClusterUUID] = clusterUUID
    }

    // Handle error
    if (error) {
      this._handleError(tags, error)
    }

    // Record the duration
    this._meter
      .valueRecorder(OpAttributeName.MeterNameOpDuration, tags)
      .recordValue(duration)
  }

  /**
   * @internal
   */
  reset(
    opType: OpType,
    clusterName?: string,
    clusterUUID?: string,
    error?: any
  ): void {
    this.processEnd(clusterName, clusterUUID, error)
    this._opType = opType
    this._serviceName = serviceNameFromOpType(opType)
    this._startTime = timeInputToHiResTime()
    this._attrs = {}
  }

  private _getOpName(): string {
    return this._opType.toString()
  }

  private _handleError(tags: Record<string, string>, error: any): void {
    if (typeof error !== 'object' || error === null) {
      tags[OpAttributeName.ErrorType] = '_OTHER'
      return
    }

    let errorType = error?.name || error?.constructor?.name || '_OTHER'

    if (errorType.endsWith('Error')) {
      errorType = errorType.slice(0, -5)
    }

    tags[OpAttributeName.ErrorType] = errorType
  }
}

/**
 * @internal
 */
type TracerImpl =
  | ObservableRequestHandlerTracerImpl
  | ObservableRequestHandlerNoOpTracerImpl

/**
 * @internal
 */
type MeterImpl =
  | ObservableRequestHandlerMeterImpl
  | ObservableRequestHandlerNoOpMeterImpl

const _NOOP_TRACER_IMPL = new ObservableRequestHandlerNoOpTracerImpl(
  '' as OpType,
  null as unknown as ObservabilityInstruments
)
const _NOOP_METER_IMPL = new ObservableRequestHandlerNoOpMeterImpl(
  '' as OpType,
  null as unknown as ObservabilityInstruments
)

/**
 * Returns true when both tracer and meter are NoOp, enabling the fast-path bypass in KV ops.
 * @internal
 */
export function isNoopObservabilityInstruments(
  instruments: ObservabilityInstruments
): boolean {
  return (
    (!instruments.tracer || instruments.tracer instanceof NoOpTracer) &&
    instruments.meter instanceof NoOpMeter
  )
}

/**
 * @internal
 */
export class ObservableRequestHandler {
  private _opType: OpType
  private _requestHasEnded: boolean
  private _meterHasEnded: boolean
  private readonly _observabilityInstruments: ObservabilityInstruments
  private readonly _tracerImpl: TracerImpl
  private readonly _meterImpl: MeterImpl

  constructor(
    opType: OpType,
    observabilityInstruments: ObservabilityInstruments,
    parentSpan?: RequestSpan
  ) {
    this._opType = opType
    this._requestHasEnded = false
    this._meterHasEnded = false
    this._observabilityInstruments = observabilityInstruments
    const startTime = timeInputToHiResTime()
    if (
      !observabilityInstruments.tracer ||
      observabilityInstruments.tracer instanceof NoOpTracer
    ) {
      this._tracerImpl = _NOOP_TRACER_IMPL
    } else {
      this._tracerImpl = new ObservableRequestHandlerTracerImpl(
        opType,
        observabilityInstruments,
        parentSpan,
        startTime
      )
    }
    if (observabilityInstruments.meter instanceof NoOpMeter) {
      this._meterImpl = _NOOP_METER_IMPL
    } else {
      this._meterImpl = new ObservableRequestHandlerMeterImpl(
        opType,
        observabilityInstruments,
        startTime
      )
    }
  }

  /**
   * @internal
   */
  get opType(): OpType {
    return this._opType
  }

  /**
   * Starts a handler for an operation nested in this one, whose span is a
   * child of this handler's span.
   *
   * @internal
   */
  child(opType: OpType): ObservableRequestHandler {
    return new ObservableRequestHandler(
      opType,
      this._observabilityInstruments,
      this.wrappedSpan
    )
  }

  /**
   * @internal
   */
  get requestHasEnded(): boolean {
    return this._requestHasEnded
  }

  /**
   * @internal
   */
  get wrapperSpanName(): string {
    return this._tracerImpl.wrapperSpanName
  }

  /**
   * @internal
   */
  get wrappedSpan(): WrappedSpan | undefined {
    return this._tracerImpl.wrappedSpan
  }

  /**
   * @internal
   */
  get clusterName(): string | undefined {
    return this._tracerImpl.clusterName
  }

  /**
   * @internal
   */
  get clusterUUID(): string | undefined {
    return this._tracerImpl.clusterUUID
  }

  /**
   * Ends the request.  A request is recorded once, so a call after the
   * request has ended does nothing.
   *
   * @internal
   */
  end(): void {
    if (this._requestHasEnded) {
      return
    }
    this._requestHasEnded = true
    this._tracerImpl.end()
    this.endMeter()
  }

  /**
   * Records the operation's duration now, for a request whose span ends
   * later, as a range scan's waits for its partition spans. A later end or
   * endWithError then ends only the span.
   *
   * @internal
   */
  endMeter(error?: any): void {
    if (this._meterHasEnded) {
      return
    }
    this._meterHasEnded = true
    this._meterImpl.processEnd(this.clusterName, this.clusterUUID, error)
  }

  /**
   * Ends the request with an error.  As with end, a call after the request
   * has ended does nothing.
   *
   * @internal
   */
  endWithError(error?: any): void {
    if (this._requestHasEnded) {
      return
    }
    this._requestHasEnded = true
    this._tracerImpl.endWithError(error)
    this.endMeter(error)
  }

  /**
   * Runs fn, then ends the request, so that a failure in fn is recorded as
   * an error rather than as a success.
   *
   * @internal
   */
  endAfter<T>(fn: () => T): T {
    let result: T
    try {
      result = fn()
    } catch (e) {
      this.endWithError(e)
      throw e
    }
    this.end()
    return result
  }

  /**
   * @internal
   */
  maybeAddEncodingSpan(encodeFn: () => [Buffer, number]): [Buffer, number] {
    return this._tracerImpl.maybeAddEncodingSpan(encodeFn)
  }

  /**
   * @internal
   */
  maybeCreateEncodingSpan(encodeFn: () => [Buffer, number]): [Buffer, number] {
    return this._tracerImpl.maybeCreateEncodingSpan(encodeFn)
  }

  /**
   * @internal
   */
  reset(
    opType: OpType,
    parentSpan?: RequestSpan,
    withError: boolean = false
  ): void {
    this._opType = opType
    this._tracerImpl.reset(opType, parentSpan, withError)
    this._meterImpl.reset(
      opType,
      this.clusterName,
      this.clusterUUID,
      withError ? undefined : undefined
    )
  }

  /**
   * @internal
   */
  processCoreSpan(coreSpan?: CppWrapperSdkSpan): void {
    this._tracerImpl.processCoreSpan(coreSpan)
  }

  /**
   * Records how many times a request that retries outside the core, as a
   * couchbase2 request does, has retried so far. The span reports the last
   * count recorded when it ends.
   *
   * @internal
   */
  recordRetries(count: number): void {
    this._tracerImpl.recordRetries(count)
  }

  /**
   * @internal
   */
  setRequestHttpAttributes(options?: HttpOpAttributesOptions): void {
    this._tracerImpl.setRequestHttpAttributes(options)
    this._meterImpl.setRequestHttpAttributes(options)
  }

  /**
   * @internal
   */
  setRequestKeyValueAttributes(
    keyspace: KeyValueKeyspace,
    durability?: DurabilityLevel
  ): void {
    this._tracerImpl.setRequestKeyValueAttributes(keyspace, durability)
    this._meterImpl.setRequestKeyValueAttributes(keyspace)
  }
}

/**
 * @internal
 */
class WrappedEncodingSpan {
  constructor(
    public span: RequestSpan,
    public endTime: HiResTime
  ) {}
}

/**
 * @internal
 */
export class WrappedSpan implements RequestSpan {
  private readonly _serviceName: ServiceName
  private readonly _opType: OpType
  private readonly _tracer: RequestTracer
  private readonly _hasMultipleEncodingSpans: boolean
  readonly _requestSpan: RequestSpan
  private readonly _isRecording: boolean
  private _parentSpan: RequestSpan | WrappedSpan | undefined
  private _endedEncodingSpans: boolean
  private _encodingSpan: WrappedEncodingSpan | undefined
  private _encodingSpans: WrappedEncodingSpan[] | undefined
  private _clusterName: string | undefined
  private _clusterUUID: string | undefined
  private _startTime: HiResTime
  private _endTimeWatermark: HiResTime

  constructor(
    serviceName: ServiceName,
    opType: OpType,
    tracer: RequestTracer,
    startTime: HiResTime,
    parentSpan?: RequestSpan | WrappedSpan
  ) {
    this._serviceName = serviceName
    this._opType = opType
    this._tracer = tracer
    this._parentSpan = parentSpan
    // requestSpan's parent needs to be a RequestSpan
    const pSpan =
      this._parentSpan instanceof WrappedSpan
        ? this._parentSpan._requestSpan
        : this._parentSpan
    this._hasMultipleEncodingSpans = this._opType == KeyValueOp.MutateIn
    this._requestSpan = this._createRequestSpan(this._opType, startTime, pSpan)
    this._isRecording = this._requestSpan.isRecording?.() ?? true
    this._endedEncodingSpans = false
    this._startTime = startTime
    this._endTimeWatermark = timeInputToHiResTime()
  }

  /**
   * @internal
   */
  get clusterName(): string | undefined {
    return this._clusterName
  }

  /**
   * @internal
   */
  get clusterUUID(): string | undefined {
    return this._clusterUUID
  }

  /**
   * @internal
   */
  get name(): string {
    return this._opType
  }

  /**
   * @internal
   */
  get requestSpan(): RequestSpan {
    return this._requestSpan
  }

  /**
   * @internal
   */
  isRecording(): boolean {
    return this._isRecording
  }

  /**
   * @internal
   */
  maybeAddEncodingSpan(encodeFn: () => [Buffer, number]): [Buffer, number] {
    if (!this._hasMultipleEncodingSpans) {
      return encodeFn()
    }

    if (!this._encodingSpans) {
      this._encodingSpans = []
    }
    const encodingSpan = this._tracer.requestSpan(
      OpAttributeName.EncodingSpanName,
      this._requestSpan,
      timeInputToHiResTime()
    )
    encodingSpan.setAttribute(OpAttributeName.SystemName, 'couchbase')
    try {
      const encodedOutput = encodeFn()
      return encodedOutput
    } catch (e) {
      encodingSpan.setStatus({
        code: SpanStatusCode.ERROR,
        message: getErrorMessage(e),
      })
      throw e
    } finally {
      // we wait to set the end time until we process the underylying
      // core span so that we can add the cluster_[name|uuid] attributes
      this._encodingSpans.push(
        new WrappedEncodingSpan(encodingSpan, timeInputToHiResTime())
      )
    }
  }

  /**
   * @internal
   */
  maybeCreateEncodingSpan(encodeFn: () => [Buffer, number]): [Buffer, number] {
    // mutateIn can have multiple encoding spans, should use maybeAddEncodingSpan instead
    if (this._hasMultipleEncodingSpans) {
      return encodeFn()
    }
    const encodingSpan = this._tracer.requestSpan(
      OpAttributeName.EncodingSpanName,
      this._requestSpan,
      timeInputToHiResTime()
    )
    encodingSpan.setAttribute(OpAttributeName.SystemName, 'couchbase')
    try {
      const encodedOutput = encodeFn()
      return encodedOutput
    } catch (e) {
      encodingSpan.setStatus({
        code: SpanStatusCode.ERROR,
        message: getErrorMessage(e),
      })
      throw e
    } finally {
      // we wait to set the end time until we process the underylying
      // core span so that we can add the cluster_[name|uuid] attributes
      this._encodingSpan = new WrappedEncodingSpan(
        encodingSpan,
        timeInputToHiResTime()
      )
    }
  }

  /**
   * @internal
   */
  maybeUpdateEndTimeWatermark(endTime: HiResTime): void {
    this._endTimeWatermark = getLatestTime(this._endTimeWatermark, endTime)
  }

  /**
   * @internal
   */
  _setAttributeOnAllSpans(
    attrName: OpAttributeName,
    attrValue: AttributeValue,
    skip_encoding_span?: boolean
  ): void {
    this.setAttribute(attrName, attrValue)
    if (this._parentSpan instanceof WrappedSpan) {
      this._parentSpan._setAttributeOnAllSpans(attrName, attrValue)
    }
    if (skip_encoding_span) {
      return
    }
    if (this._encodingSpans instanceof Array) {
      for (const span of this._encodingSpans) {
        span.span.setAttribute(attrName, attrValue)
      }
    } else if (this._encodingSpan) {
      this._encodingSpan.span.setAttribute(attrName, attrValue)
    }
  }

  /**
   * @internal
   */
  _maybeSetAttributeFromCoreSpan(
    coreSpan: CppWrapperSdkSpan,
    attrName: CppOpAttributeName | OpAttributeName,
    skip_encoding_span?: boolean
  ): void {
    let attrVal: AttributeValue | undefined
    const coreSpanAttr = coreSpan.attributes?.[attrName as string]
    // A false bool tag is still a value; empty strings and 0 stay skipped.
    if (coreSpanAttr || typeof coreSpanAttr === 'boolean') {
      attrVal = coreSpanAttr
    }

    if (typeof attrVal === 'undefined' && (attrName as string) == 'retries') {
      attrVal = 0
    }

    if (typeof attrVal !== 'undefined') {
      let filteredAttrName
      if (isCppAttribute(attrName)) {
        filteredAttrName = CppOpAttributeNameToOpAttributeNameMap[attrName]
      } else {
        filteredAttrName = attrName
      }
      this._setAttributeOnAllSpans(
        filteredAttrName,
        attrVal,
        skip_encoding_span
      )
    }
  }

  /**
   * @internal
   */
  _buildCoreSpans(
    coreSpans: CppWrapperSdkChildSpan[],
    parentSpan?: RequestSpan | WrappedSpan
  ): void {
    for (const span of coreSpans) {
      if (span.name === OpAttributeName.DispatchSpanName) {
        this._buildDispatchCoreSpan(span, parentSpan)
      } else {
        this._buildNonDispatchCoreSpan(span, parentSpan)
      }
    }
  }

  /**
   * @internal
   */
  _buildDispatchCoreSpan(
    coreSpan: CppWrapperSdkChildSpan,
    parentSpan?: RequestSpan | WrappedSpan
  ): void {
    const pSpan =
      parentSpan instanceof WrappedSpan ? parentSpan.requestSpan : parentSpan
    const latestStartTime = getLatestTime(this._startTime, coreSpan.start)
    const newSpan = this._createRequestSpan(
      coreSpan.name,
      latestStartTime,
      pSpan
    )
    const children = coreSpan.children
    if (children) {
      this._buildCoreSpans(children, newSpan)
    }
    for (const [attrName, attrVal] of Object.entries(
      coreSpan.attributes ?? {}
    )) {
      newSpan.setAttribute(attrName, attrVal)
    }
    const coreSpanEndTime = getCoreSpanEndTime(coreSpan.end)
    this._endTimeWatermark = getLatestTime(
      this._endTimeWatermark,
      coreSpanEndTime
    )
    newSpan.end(coreSpanEndTime)
  }

  /**
   * @internal
   */
  _buildNonDispatchCoreSpan(
    coreSpan: CppWrapperSdkChildSpan,
    parentSpan?: RequestSpan | WrappedSpan
  ): void {
    const pSpan =
      parentSpan instanceof WrappedSpan ? parentSpan.requestSpan : parentSpan
    const latestStartTime = getLatestTime(this._startTime, coreSpan.start)
    const newSpan = new WrappedSpan(
      this._serviceName,
      coreSpan.name as OpType,
      this._tracer,
      latestStartTime,
      pSpan
    )
    const children = coreSpan.children
    if (children) {
      this._buildCoreSpans(children, newSpan)
    }
    for (const [attrName, attrVal] of Object.entries(
      coreSpan.attributes ?? {}
    )) {
      newSpan.setAttribute(attrName, attrVal)
    }
    const coreSpanEndTime = getCoreSpanEndTime(coreSpan.end)
    this._endTimeWatermark = getLatestTime(
      this._endTimeWatermark,
      coreSpanEndTime
    )
    newSpan.end(coreSpanEndTime)
  }

  /**
   * @internal
   */
  _endEncodingSpans(): void {
    if (this._endedEncodingSpans) {
      return
    }
    this._endedEncodingSpans = true
    if (this._encodingSpans instanceof Array) {
      for (const span of this._encodingSpans) {
        span.span.end(span.endTime)
      }
    } else if (this._encodingSpan) {
      this._encodingSpan.span.end(this._encodingSpan.endTime)
    }
  }

  /**
   * @internal
   */
  processCoreSpan(coreSpan: CppWrapperSdkSpan): void {
    if (!this._isRecording) {
      return
    }
    this._maybeSetAttributeFromCoreSpan(
      coreSpan,
      CppOpAttributeName.ClusterName
    )
    this._maybeSetAttributeFromCoreSpan(
      coreSpan,
      CppOpAttributeName.ClusterUUID
    )
    this._maybeSetAttributeFromCoreSpan(
      coreSpan,
      CppOpAttributeName.RetryCount,
      true
    )
    // we can now end encoding spans since we have added (or atleast attempted) the cluster_[name|uuid] attributes
    this._endEncodingSpans()
    if (coreSpan.children) {
      this._buildCoreSpans(coreSpan.children, this)
    }
  }

  /**
   * Starts a child span for one dispatch made outside the core, as each
   * attempt of a couchbase2 request is. The threshold logging tracer counts
   * it as a dispatch whatever its name.
   *
   * @internal
   */
  startDispatchSpan(name: string): RequestSpan {
    const span = this._createRequestSpan(
      name,
      timeInputToHiResTime(),
      this._requestSpan
    )
    ;(span as { markDispatch?: () => void }).markDispatch?.()
    return span
  }

  /**
   * Ends a span from {@link startDispatchSpan}, marking it failed if the
   * dispatch failed.
   *
   * @internal
   */
  endDispatchSpan(span: RequestSpan, failed: boolean): void {
    if (failed) {
      span.setStatus({ code: SpanStatusCode.ERROR })
    }
    const endTime = timeInputToHiResTime()
    this.maybeUpdateEndTimeWatermark(endTime)
    span.end(endTime)
  }

  /**
   * @internal
   */
  setClusterLabels(clusterLabels: Record<string, string | undefined>): void {
    if (clusterLabels.clusterName) {
      this._setAttributeOnAllSpans(
        OpAttributeName.ClusterName,
        clusterLabels.clusterName
      )
    }
    if (clusterLabels.clusterUUID) {
      this._setAttributeOnAllSpans(
        OpAttributeName.ClusterUUID,
        clusterLabels.clusterUUID
      )
    }
  }

  /**
   * @internal
   */
  setRetryAttribute(retrCount: number = 0): void {
    this._setAttributeOnAllSpans(OpAttributeName.RetryCount, retrCount, true)
  }

  /**
   * @internal
   */
  addEvent(): void {}

  /**
   * @internal
   */
  end(endTime: HiResTime): void {
    this._endTimeWatermark = getLatestTime(this._endTimeWatermark, endTime)
    if (this._parentSpan && this._parentSpan instanceof WrappedSpan) {
      this._parentSpan.maybeUpdateEndTimeWatermark(this._endTimeWatermark)
    }
    this._endEncodingSpans()
    this._requestSpan.end(this._endTimeWatermark)
  }

  /**
   * @internal
   */
  setAttribute(key: string, value: AttributeValue): void {
    if (!this._isRecording) {
      return
    }
    if (key === OpAttributeName.ClusterName) {
      this._clusterName = value as string
    } else if (key === OpAttributeName.ClusterUUID) {
      this._clusterUUID = value as string
    }
    this._requestSpan.setAttribute(key, value)
  }

  /**
   * @internal
   */
  setStatus(status: SpanStatus): void {
    this._requestSpan?.setStatus(status)
  }

  /**
   * @internal
   */
  _createRequestSpan(
    spanName: string,
    startTime: HiResTime,
    parentSpan?: RequestSpan
  ): RequestSpan {
    if (typeof startTime === 'undefined') {
      startTime = timeInputToHiResTime()
    }
    return this._tracer.requestSpan(spanName, parentSpan, startTime)
  }
}
