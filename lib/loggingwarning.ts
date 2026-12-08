import { CppCoreLoggerState } from './binding'
import { parseLogLevel } from './logger'

const LOGGING_DOCS_URL =
  'https://docs.couchbase.com/sdk-api/couchbase-node-client/documents/Logging.html'

/**
 * @internal
 */
export const LOGGING_WARNING_CODE = 'CBJS_LOGGING_NOT_CONFIGURED'

/**
 * @internal
 */
export interface LoggingSetup {
  /** The cluster connects over couchbase2://. */
  couchbase2: boolean
  /** Undefined over couchbase2://, which never loads the addon. */
  coreLoggerState?: CppCoreLoggerState
  /** A logger was passed in the connect options. */
  hasLogger: boolean
  /** The process environment. */
  env: NodeJS.ProcessEnv
}

let checked = false

/**
 * @internal
 */
export function loggingUnconfiguredMessage(
  setup: LoggingSetup
): string | undefined {
  const cnLogLevel = setup.env.CNLOGLEVEL
  const hasJsLogging =
    setup.hasLogger || (!!cnLogLevel && parseLogLevel(cnLogLevel) !== undefined)
  let remedy: string
  let note = ''
  if (!setup.couchbase2) {
    // A JS logger does not carry the native core's logs yet.
    if (setup.coreLoggerState !== 'unset') {
      return undefined
    }
    remedy =
      'set CBPPLOGLEVEL (e.g. CBPPLOGLEVEL=info) before starting the process'
    if (hasJsLogging) {
      note =
        'The logger connect option and CNLOGLEVEL do not receive the core ' +
        'logs yet. '
    }
  } else {
    if (
      hasJsLogging ||
      setup.env.CBPPLOGLEVEL?.trim().toLowerCase() === 'off'
    ) {
      return undefined
    }
    remedy = 'pass a logger in the connect options or set CNLOGLEVEL'
  }
  return (
    'Couchbase SDK logging is not configured, which limits what Couchbase ' +
    `Support can diagnose. ${note}` +
    `To enable it, ${remedy}; see ${LOGGING_DOCS_URL}. ` +
    'To silence this warning, set CBPPLOGLEVEL=off or run node with ' +
    `--disable-warning=${LOGGING_WARNING_CODE}.`
  )
}

/**
 * Checked once, at the first cluster, since applications often configure
 * logging after importing the SDK.
 *
 * @internal
 */
export function warnIfLoggingUnconfigured(setup: LoggingSetup): void {
  if (checked) {
    return
  }
  checked = true
  const message = loggingUnconfiguredMessage(setup)
  if (message) {
    process.emitWarning(message, {
      type: 'CouchbaseWarning',
      code: LOGGING_WARNING_CODE,
    })
  }
}

/**
 * @internal
 */
export function resetLoggingWarning(): void {
  checked = false
}
