/* eslint jsdoc/require-jsdoc: off */
import {
  endpointStateFromCpp,
  errorFromCpp,
  pingStateFromCpp,
  serviceTypeFromCpp,
  serviceTypeToCpp,
} from './bindingutilities'
import { Cluster } from './cluster'
import {
  DiagnosticsEndpoint,
  DiagnosticsOptions,
  DiagnosticsResult,
  PingEndpoint,
  PingOptions,
  PingResult,
} from './diagnosticstypes'

/**
 * @internal
 */
export class DiagnoticsExecutor {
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
  async diagnostics(options: DiagnosticsOptions): Promise<DiagnosticsResult> {
    return new Promise((resolve, reject) => {
      this._cluster.conn.diagnostics(
        {
          report_id: options.reportId,
        },
        (cppErr, resp) => {
          const err = errorFromCpp(cppErr)
          if (err || !resp) {
            reject(err)
            return
          }

          resolve(
            new DiagnosticsResult({
              version: resp.version,
              id: resp.id,
              sdk: resp.sdk,
              services: Object.fromEntries(
                Object.entries(resp.services).map(([serviceType, services]) => {
                  return [
                    serviceTypeFromCpp(parseInt(serviceType)),
                    services.map((svc) => {
                      return new DiagnosticsEndpoint({
                        type: serviceTypeFromCpp(svc.type),
                        id: svc.id,
                        local: svc.local,
                        remote: svc.remote,
                        lastActivity: svc.last_activity,
                        state: endpointStateFromCpp(svc.state),
                        bucket: svc.bucket,
                        details: svc.details,
                      })
                    }),
                  ]
                })
              ),
            })
          )
        }
      )
    })
  }
}

/**
 * @internal
 */
export class PingExecutor {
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
  async ping(options: PingOptions): Promise<PingResult> {
    return new Promise((resolve, reject) => {
      this._cluster.conn.ping(
        {
          report_id: options.reportId,
          bucket_name: options.bucket,
          services: options.serviceTypes
            ? options.serviceTypes.map((svc) => serviceTypeToCpp(svc))
            : undefined,
          timeout: options.timeout,
        },
        (cppErr, resp) => {
          const err = errorFromCpp(cppErr)
          if (err || !resp) {
            reject(err)
            return
          }

          resolve(
            new PingResult({
              version: resp.version,
              id: resp.id,
              sdk: resp.sdk,
              services: Object.fromEntries(
                Object.entries(resp.services).map(([serviceType, services]) => {
                  return [
                    serviceTypeFromCpp(parseInt(serviceType)),
                    services.map((svc) => {
                      return new PingEndpoint({
                        type: serviceTypeFromCpp(svc.type),
                        id: svc.id,
                        latency: svc.latency,
                        remote: svc.remote,
                        local: svc.local,
                        state: pingStateFromCpp(svc.state),
                        bucket: svc.bucket,
                        error: svc.error,
                      })
                    }),
                  ]
                })
              ),
            })
          )
        }
      )
    })
  }
}
