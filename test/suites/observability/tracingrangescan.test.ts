import { describe, expect, vi } from 'vitest'

import type { Collection, ScanOptions } from '../../../lib/collection'
import { ScanResult } from '../../../lib/crudoptypes'
import { CollectionNotFoundError } from '../../../lib/errors'
import { MutationState, MutationToken } from '../../../lib/mutationstate'
import {
  KeyValueOp,
  OpAttributeName,
  SpanStatusCode,
} from '../../../lib/observabilitytypes'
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
  BASIC_TRACING,
  NO_OP_TRACING,
  THRESHOLD_TRACING,
  tracedCollection,
  tracedTarget,
} from '../../observability/tracing/target'
import type {
  NoOpTestTracer,
  TestSpan,
  TestTracer,
  ThresholdLoggingTestSpan,
  ThresholdLoggingTestTracer,
} from '../../observability/tracing/tracingtypes'

// RFC 73 gives a range scan one `range_scan` span, open until the stream ends,
// with a `range_scan_partition` span per partition scanned, and the create,
// continue and cancel requests under each partition. The core can close the
// last partition after the last item, so the span ends after the scan's
// promise settles and each test waits for it.
//
// Only the recording tracer is checked span by span. RFC 73 removed threshold
// logging for range scans, so under the threshold tracer the binding traces
// nothing and no span of the scan is judged. Under the no-op tracer the binding traces nothing, which the last
// test checks does not break the scan.

const DOC_COUNT = 20
const SAMPLE_LIMIT = 5
const CANCEL_AFTER = 1
const PARTITION_SPAN = 'range_scan_partition'
const GET_COLLECTION_ID_SPAN = 'get_collection_id'
const REQUEST_SPANS = [
  KeyValueOp.RangeScanCreate,
  KeyValueOp.RangeScanContinue,
  KeyValueOp.RangeScanCancel,
] as const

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

/** The scan's span under `parent`, once it has ended. */
async function endedScanSpan(parent: TestSpan): Promise<TestSpan> {
  return await vi.waitFor(() => {
    const scans = parent.children.filter(
      (span) => span.name === KeyValueOp.RangeScan
    )
    expect(scans, 'range_scan spans under the parent').toHaveLength(1)
    expect(scans[0].endTime, 'range_scan span has not ended').not.toBeNull()
    return scans[0]
  })
}

function descendants(span: TestSpan): TestSpan[] {
  return span.children.flatMap((child) => [child, ...descendants(child)])
}

function assertScanSpan(
  scan: TestSpan,
  lease: CollectionLease,
  kind: 'range' | 'sampling',
  idsOnly: boolean
): TestSpan[] {
  const attrs = scan.attributes
  expect(attrs[OpAttributeName.OperationName]).toBe(KeyValueOp.RangeScan)
  expect(attrs[OpAttributeName.Service]).toBe('kv')
  expect(attrs[OpAttributeName.BucketName]).toBe(lease.bucketName)
  expect(attrs[OpAttributeName.ScopeName]).toBe(lease.scopeName)
  expect(attrs[OpAttributeName.CollectionName]).toBe(lease.collectionName)

  expect(attrs.scan_type).toBe(kind)
  expect(attrs.without_content).toBe(idsOnly)
  if (kind === 'range') {
    expect(attrs.from_term).toBeTypeOf('string')
    expect(attrs.to_term).toBeTypeOf('string')
    expect(attrs.limit).toBeUndefined()
  } else {
    expect(attrs.limit).toBe(SAMPLE_LIMIT)
    // Chosen by the binding when the caller gives none, within 53 bits so
    // the attribute holds it exactly.
    expect(Number.isSafeInteger(attrs.seed)).toBe(true)
    expect(attrs.from_term).toBeUndefined()
  }
  const numPartitions = attrs.num_partitions
  expect(numPartitions).toBeTypeOf('number')
  expect(numPartitions as number).toBeGreaterThan(0)

  const partitions = scan.children.filter((c) => c.name === PARTITION_SPAN)
  const others = scan.children.filter((c) => c.name !== PARTITION_SPAN)
  // The collection ID is looked up once, and not at all once cached.
  expect(others.length).toBeLessThanOrEqual(1)
  for (const other of others) {
    expect(other.name).toBe(GET_COLLECTION_ID_SPAN)
  }
  expect(partitions.length).toBeGreaterThan(0)
  expect(partitions.length).toBeLessThanOrEqual(numPartitions as number)

  for (const partition of partitions) {
    expect(partition.endTime, 'partition span has not ended').not.toBeNull()
    expect(partition.attributes.partition_id).toBeTypeOf('number')
    const creates = partition.children.filter(
      (c) => c.name === KeyValueOp.RangeScanCreate
    )
    expect(creates, 'range_scan_create spans').toHaveLength(1)
    expect(creates[0].attributes.scan_type).toBe(kind)
    expect(creates[0].attributes.without_content).toBe(idsOnly)
    for (const request of partition.children) {
      expect(REQUEST_SPANS).toContain(request.name)
      expect(
        descendants(request).some(
          (s) => s.name === OpAttributeName.DispatchSpanName
        ),
        `${request.name} has no dispatch span`
      ).toBe(true)
    }
  }
  return partitions
}

defineSuite(
  '#range scan tracing',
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
    describe('#basic tracing', () => {
      async function traced(
        env: TestEnv,
        lease: CollectionLease
      ): Promise<{ collection: Collection; tracer: TestTracer }> {
        const target = await tracedTarget(env, BASIC_TRACING)
        return {
          collection: tracedCollection(target, lease),
          tracer: target.tracer as TestTracer,
        }
      }

      test('should trace a range scan', async ({ env, collectionLease }) => {
        const data = await writeDocs(env, collectionLease)
        const { collection, tracer } = await traced(env, collectionLease)
        const parent = tracer.requestSpan('range-scan-parent-span')

        const res = await collection.scan(
          new RangeScan(
            new ScanTerm(`${data.uid}::0`),
            new ScanTerm(`${data.uid}::9`)
          ),
          { consistentWith: data.mutationState, parentSpan: parent }
        )
        expect(res.length).toBeGreaterThan(0)

        const scan = await endedScanSpan(parent)
        expect(scan.status.code).not.toBe(SpanStatusCode.ERROR)
        const partitions = assertScanSpan(scan, collectionLease, 'range', false)
        // A range scan visits every partition.
        expect(partitions).toHaveLength(
          scan.attributes.num_partitions as number
        )
      })

      test('should trace a prefix scan', async ({ env, collectionLease }) => {
        const data = await writeDocs(env, collectionLease)
        const { collection, tracer } = await traced(env, collectionLease)
        const parent = tracer.requestSpan('prefix-scan-parent-span')

        const res = await collection.scan(new PrefixScan(data.uid), {
          idsOnly: true,
          consistentWith: data.mutationState,
          parentSpan: parent,
        })
        expect(res).toHaveLength(DOC_COUNT)

        const scan = await endedScanSpan(parent)
        expect(scan.status.code).not.toBe(SpanStatusCode.ERROR)
        // A prefix scan is sent as a range scan.
        assertScanSpan(scan, collectionLease, 'range', true)
      })

      test('should trace a sampling scan', async ({ env, collectionLease }) => {
        const data = await writeDocs(env, collectionLease)
        const { collection, tracer } = await traced(env, collectionLease)
        const parent = tracer.requestSpan('sampling-scan-parent-span')

        const res = await collection.scan(new SamplingScan(SAMPLE_LIMIT), {
          idsOnly: true,
          consistentWith: data.mutationState,
          parentSpan: parent,
        })
        expect(res).toHaveLength(SAMPLE_LIMIT)

        const scan = await endedScanSpan(parent)
        expect(scan.status.code).not.toBe(SpanStatusCode.ERROR)
        assertScanSpan(scan, collectionLease, 'sampling', true)
      })

      test('should trace a cancelled scan', async ({
        env,
        collectionLease,
      }) => {
        const data = await writeDocs(env, collectionLease)
        const { collection, tracer } = await traced(env, collectionLease)
        const parent = tracer.requestSpan('cancelled-scan-parent-span')

        const res = await streamScan(
          collection,
          new PrefixScan(data.uid),
          {
            idsOnly: true,
            consistentWith: data.mutationState,
            parentSpan: parent,
          },
          CANCEL_AFTER
        )
        expect(res).toHaveLength(CANCEL_AFTER)

        // Every partition span ends, whether its scan finished or was
        // cancelled, before the range_scan span does.
        const scan = await endedScanSpan(parent)
        expect(scan.status.code).not.toBe(SpanStatusCode.ERROR)
        assertScanSpan(scan, collectionLease, 'range', true)
      })

      test('should end the span with an error when the scan fails', async ({
        env,
        collectionLease,
      }) => {
        const { tracer } = await traced(env, collectionLease)
        const target = await tracedTarget(env, BASIC_TRACING)
        const missing = target.cluster
          .bucket(collectionLease.bucketName)
          .scope(collectionLease.scopeName)
          .collection('not-a-collection')
        const parent = tracer.requestSpan('failed-scan-parent-span')

        await expectThrows(
          () =>
            missing.scan(new PrefixScan('missing'), {
              timeout: 2_000,
              parentSpan: parent,
            }),
          CollectionNotFoundError
        )

        const scan = await endedScanSpan(parent)
        expect(scan.status.code).toBe(SpanStatusCode.ERROR)
        expect(scan.attributes[OpAttributeName.CollectionName]).toBe(
          'not-a-collection'
        )
      })
    })

    describe('#threshold tracing', () => {
      test('should not threshold log a scan', async ({
        env,
        collectionLease,
      }) => {
        const data = await writeDocs(env, collectionLease)
        const target = await tracedTarget(env, THRESHOLD_TRACING)
        const collection = tracedCollection(target, collectionLease)
        const tracer = target.tracer as ThresholdLoggingTestTracer

        // No parent span, so range_scan is a root span, which the tracer
        // would otherwise judge against the KV threshold.
        const res = await collection.scan(
          new RangeScan(
            new ScanTerm(`${data.uid}::0`),
            new ScanTerm(`${data.uid}::9`)
          ),
          { consistentWith: data.mutationState }
        )
        expect(res.length).toBeGreaterThan(0)

        const scan = await vi.waitFor(() => {
          const span = tracer.getSpanByName(KeyValueOp.RangeScan)
          expect(span, 'range_scan span').toBeDefined()
          expect(
            (span as ThresholdLoggingTestSpan).totalDuration,
            'range_scan span has not ended'
          ).toBeGreaterThan(0)
          return span as ThresholdLoggingTestSpan
        })
        // The binding skips the core's spans under the threshold tracer.
        expect(scan.children).toHaveLength(0)

        const judged = [
          ...tracer.overThresholdSpans,
          ...tracer.underThresholdSpans,
        ].map((snapshot) => snapshot.name)
        expect(
          judged.filter((name) => name.startsWith(KeyValueOp.RangeScan))
        ).toEqual([])
      })
    })

    describe('#no-op tracing', () => {
      test('should scan without tracing', async ({ env, collectionLease }) => {
        const data = await writeDocs(env, collectionLease)
        const target = await tracedTarget(env, NO_OP_TRACING)
        const collection = tracedCollection(target, collectionLease)
        const tracer = target.tracer as NoOpTestTracer
        const parent = tracer.requestSpan('no-op-scan-parent-span')

        const res = await collection.scan(new PrefixScan(data.uid), {
          idsOnly: true,
          consistentWith: data.mutationState,
          parentSpan: parent,
        })
        expect(res).toHaveLength(DOC_COUNT)
        expect(parent.children).toHaveLength(0)
      })
    })
  }
)
