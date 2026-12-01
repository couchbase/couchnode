import { describe, expect } from 'vitest'

import type { Collection, ScanOptions } from '../../../lib/collection'
import { ScanResult } from '../../../lib/crudoptypes'
import { CollectionNotFoundError } from '../../../lib/errors'
import { MutationState, MutationToken } from '../../../lib/mutationstate'
import { KeyValueOp } from '../../../lib/observabilitytypes'
import {
  PrefixScan,
  RangeScan,
  SamplingScan,
  ScanTerm,
} from '../../../lib/rangeScan'
import { StreamableScanPromise } from '../../../lib/streamablepromises'
import { expectThrows } from '../../asserts/errors'
import { ServerFeature } from '../../infra/capabilities'
import { TestEnv } from '../../infra/env'
import type { CollectionLease } from '../../infra/leases/collection-lease'
import { CollectionStrategy } from '../../infra/requirements'
import { defineSuite } from '../../infra/suite'
import {
  METER_KINDS,
  MeterKind,
  MeteredTarget,
  meteredCollection,
  meteredTarget,
} from '../../observability/metrics/target'
import { TestMeter } from '../../observability/metrics/metertypes'
import {
  MetricsValidator,
  createKeyValueValidator,
} from '../../observability/metrics/validators'

// RFC 73 says nothing about metrics, so RFC 67 applies: a scan records one
// operation-duration value named `range_scan`, when the stream ends. The
// create, continue and cancel requests under it record nothing, and a caller's
// cancel is measured as a success.
//
// The documents are written through the lease's own connection, which the
// meter does not see.

const DOC_COUNT = 20
const SAMPLE_LIMIT = 5
const CANCEL_AFTER = 1
const MISSING_COLLECTION = 'not-a-collection'

interface ScanData {
  readonly uid: string
  readonly mutationState: MutationState
}

async function writeDocs(
  env: TestEnv,
  lease: CollectionLease
): Promise<ScanData> {
  const uid = env.key()
  const written = await Promise.all(
    Array.from({ length: DOC_COUNT }, async (_unused, index) => {
      const id = `${uid}::${index}`
      const res = await lease.collection.upsert(id, { id })
      return { id, token: res.token }
    })
  )
  env.registerCleanup(async () => {
    await Promise.allSettled(
      written.map((doc) => lease.collection.remove(doc.id))
    )
  })
  const tokens = written
    .map((doc) => doc.token)
    .filter((token): token is MutationToken => token !== undefined)
  return { uid, mutationState: new MutationState(...tokens) }
}

/** Cancels after `cancelAt` items. `scan` hides its emitter (JSCBC-1463). */
function streamScan(
  collection: Collection,
  scanType: RangeScan | SamplingScan | PrefixScan,
  options: ScanOptions,
  cancelAt: number
): Promise<ScanResult[]> {
  return new Promise<ScanResult[]>((resolve, reject) => {
    const results: ScanResult[] = []
    const emitter = collection.scan(scanType, options) as StreamableScanPromise<
      ScanResult[],
      ScanResult
    >
    emitter
      .on('result', (res: ScanResult) => {
        results.push(res)
        if (results.length === cancelAt) {
          emitter.cancelStreaming()
        }
      })
      .on('end', () => resolve(results))
      .on('error', (err: Error) => reject(err))
  })
}

function validatorFor(
  target: MeteredTarget,
  lease: CollectionLease,
  collectionName = lease.collectionName
): MetricsValidator {
  return createKeyValueValidator(
    target.meter,
    {
      bucketName: lease.bucketName,
      scopeName: lease.scopeName,
      collectionName,
    },
    target.clusterName
  )
}

/**
 * The validator checks the recorder; this checks the scan recorded one value
 * and none of its requests recorded anything. The no-op meter holds nothing.
 */
function expectOneScanValue(target: MeteredTarget): void {
  if (!(target.meter instanceof TestMeter)) {
    return
  }
  const values = target.meter
    .getValueRecordersByOpName(KeyValueOp.RangeScan)
    .flatMap((recorder) => recorder.values)
  expect(values, 'range_scan values').toHaveLength(1)
  for (const op of [
    KeyValueOp.RangeScanCreate,
    KeyValueOp.RangeScanContinue,
    KeyValueOp.RangeScanCancel,
  ]) {
    expect(
      target.meter.getValueRecordersByOpName(op),
      `${op} recorders`
    ).toHaveLength(0)
  }
}

for (const kind of METER_KINDS) {
  defineSuite(
    `${kind.suiteName} range scan`,
    {
      tier: 'slow',
      features: [
        ServerFeature.RangeScan,
        ServerFeature.KeyValue,
        ServerFeature.Collections,
      ],
      collection: CollectionStrategy.Named,
    },
    ({ test }) => {
      async function metered(
        env: TestEnv,
        lease: CollectionLease,
        meterKind: MeterKind
      ): Promise<{ target: MeteredTarget; collection: Collection }> {
        const target = await meteredTarget(env, meterKind)
        return { target, collection: meteredCollection(target, lease) }
      }

      describe('#range scan metrics', () => {
        test('should record a prefix scan', async ({
          env,
          collectionLease,
        }) => {
          const data = await writeDocs(env, collectionLease)
          const { target, collection } = await metered(
            env,
            collectionLease,
            kind
          )
          const validator = validatorFor(target, collectionLease)

          validator.reset().op(KeyValueOp.RangeScan)
          const res = await collection.scan(new PrefixScan(data.uid), {
            idsOnly: true,
            consistentWith: data.mutationState,
          })
          expect(res).toHaveLength(DOC_COUNT)
          validator.validate()
          expectOneScanValue(target)
        })

        test('should record a range scan with content', async ({
          env,
          collectionLease,
        }) => {
          const data = await writeDocs(env, collectionLease)
          const { target, collection } = await metered(
            env,
            collectionLease,
            kind
          )
          const validator = validatorFor(target, collectionLease)

          validator.reset().op(KeyValueOp.RangeScan)
          const res = await collection.scan(
            new RangeScan(
              new ScanTerm(`${data.uid}::0`),
              new ScanTerm(`${data.uid}::9`)
            ),
            { consistentWith: data.mutationState }
          )
          expect(res.length).toBeGreaterThan(0)
          validator.validate()
          expectOneScanValue(target)
        })

        test('should record a cancelled scan as a success', async ({
          env,
          collectionLease,
        }) => {
          const data = await writeDocs(env, collectionLease)
          const { target, collection } = await metered(
            env,
            collectionLease,
            kind
          )
          const validator = validatorFor(target, collectionLease)

          validator.reset().op(KeyValueOp.RangeScan)
          const res = await streamScan(
            collection,
            new PrefixScan(data.uid),
            { idsOnly: true, consistentWith: data.mutationState },
            CANCEL_AFTER
          )
          expect(res).toHaveLength(CANCEL_AFTER)
          validator.validate()
          expectOneScanValue(target)
        })

        test('should record a sampling scan', async ({
          env,
          collectionLease,
        }) => {
          const data = await writeDocs(env, collectionLease)
          const { target, collection } = await metered(
            env,
            collectionLease,
            kind
          )
          const validator = validatorFor(target, collectionLease)

          validator.reset().op(KeyValueOp.RangeScan)
          const res = await collection.scan(new SamplingScan(SAMPLE_LIMIT), {
            idsOnly: true,
            consistentWith: data.mutationState,
          })
          expect(res).toHaveLength(SAMPLE_LIMIT)
          validator.validate()
          expectOneScanValue(target)
        })

        test('should record a failed scan with an error', async ({
          env,
          collectionLease,
        }) => {
          const { target } = await metered(env, collectionLease, kind)
          const missing = target.cluster
            .bucket(collectionLease.bucketName)
            .scope(collectionLease.scopeName)
            .collection(MISSING_COLLECTION)
          const validator = validatorFor(
            target,
            collectionLease,
            MISSING_COLLECTION
          )

          validator.reset().op(KeyValueOp.RangeScan).error(true)
          await expectThrows(
            () => missing.scan(new PrefixScan('missing'), { timeout: 2_000 }),
            CollectionNotFoundError
          )
          validator.validate()
          expectOneScanValue(target)
        })
      })
    }
  )
}
