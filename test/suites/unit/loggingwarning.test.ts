import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { CppCoreLoggerState } from '../../../lib/binding'
import { Cluster } from '../../../lib/cluster'
import {
  LOGGING_WARNING_CODE,
  LoggingSetup,
  loggingUnconfiguredMessage,
  resetLoggingWarning,
  warnIfLoggingUnconfigured,
} from '../../../lib/loggingwarning'

function classic(
  coreLoggerState: CppCoreLoggerState,
  extra: Partial<LoggingSetup> = {}
): LoggingSetup {
  return {
    couchbase2: false,
    coreLoggerState,
    hasLogger: false,
    env: {},
    ...extra,
  }
}

function couchbase2(extra: Partial<LoggingSetup> = {}): LoggingSetup {
  return { couchbase2: true, hasLogger: false, env: {}, ...extra }
}

describe('#logging not configured warning', () => {
  describe('classic', () => {
    it('warns when the core logger is unset', () => {
      const message = loggingUnconfiguredMessage(classic('unset'))
      expect(message).toContain('set CBPPLOGLEVEL')
      expect(message).toContain('documents/Logging.html')
      expect(message).toContain(`--disable-warning=${LOGGING_WARNING_CODE}`)
    })

    for (const state of ['enabled', 'disabled'] as const) {
      it(`does not warn when the core logger is ${state}`, () => {
        expect(loggingUnconfiguredMessage(classic(state))).toBeUndefined()
      })
    }

    it('does not mention the JS logger when none is configured', () => {
      expect(loggingUnconfiguredMessage(classic('unset'))).not.toContain(
        'do not receive the core logs'
      )
    })

    for (const [name, extra] of [
      ['a logger option', { hasLogger: true }],
      ['a valid CNLOGLEVEL', { env: { CNLOGLEVEL: 'info' } }],
    ] as [string, Partial<LoggingSetup>][]) {
      it(`still warns with only ${name}, and says why`, () => {
        const message = loggingUnconfiguredMessage(classic('unset', extra))
        expect(message).toContain('do not receive the core logs')
        expect(message).toContain('set CBPPLOGLEVEL')
      })
    }
  })

  describe('couchbase2', () => {
    it('warns with no logger configured', () => {
      const message = loggingUnconfiguredMessage(couchbase2())
      expect(message).toContain('pass a logger')
      expect(message).toContain('CNLOGLEVEL')
    })

    const configured: [string, Partial<LoggingSetup>][] = [
      ['a logger option', { hasLogger: true }],
      ['a valid CNLOGLEVEL', { env: { CNLOGLEVEL: 'INFO' } }],
      ['CBPPLOGLEVEL=off', { env: { CBPPLOGLEVEL: 'off' } }],
      ['CBPPLOGLEVEL=OFF', { env: { CBPPLOGLEVEL: ' OFF ' } }],
    ]
    for (const [name, extra] of configured) {
      it(`does not warn with ${name}`, () => {
        expect(loggingUnconfiguredMessage(couchbase2(extra))).toBeUndefined()
      })
    }

    const unconfigured: [string, Partial<LoggingSetup>][] = [
      ['an invalid CNLOGLEVEL', { env: { CNLOGLEVEL: 'verbose' } }],
      ['a CBPPLOGLEVEL level', { env: { CBPPLOGLEVEL: 'info' } }],
    ]
    for (const [name, extra] of unconfigured) {
      it(`warns with only ${name}`, () => {
        expect(loggingUnconfiguredMessage(couchbase2(extra))).toBeDefined()
      })
    }
  })

  describe('emitting', () => {
    let emitWarning: ReturnType<typeof vi.spyOn>

    beforeEach(() => {
      resetLoggingWarning()
      emitWarning = vi
        .spyOn(process, 'emitWarning')
        .mockImplementation(() => {})
    })

    afterEach(() => {
      emitWarning.mockRestore()
      vi.unstubAllEnvs()
      resetLoggingWarning()
    })

    it('warns once per process', () => {
      warnIfLoggingUnconfigured(classic('unset'))
      warnIfLoggingUnconfigured(classic('unset'))
      expect(emitWarning).toHaveBeenCalledTimes(1)
      expect(emitWarning).toHaveBeenCalledWith(expect.any(String), {
        type: 'CouchbaseWarning',
        code: LOGGING_WARNING_CODE,
      })
    })

    it('checks only the first cluster', () => {
      warnIfLoggingUnconfigured(classic('enabled'))
      warnIfLoggingUnconfigured(classic('unset'))
      expect(emitWarning).not.toHaveBeenCalled()
    })

    it('warns from the Cluster constructor, before connecting', () => {
      vi.stubEnv('CBPPLOGLEVEL', undefined)
      vi.stubEnv('CNLOGLEVEL', undefined)
      new Cluster('couchbase2://localhost')
      expect(emitWarning).toHaveBeenCalledTimes(1)
      expect(emitWarning.mock.calls[0][1]).toMatchObject({
        code: LOGGING_WARNING_CODE,
      })
    })
  })
})
