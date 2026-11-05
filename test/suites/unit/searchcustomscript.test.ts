import { describe, expect, it } from 'vitest'

import { InvalidArgumentError } from '../../../lib/errors'
import { SearchQuery } from '../../../lib/searchquery'
import type { CustomScoreSearchQuery } from '../../../lib/searchquery'
import { VectorQuery } from '../../../lib/vectorsearch'

// No server needed: these check the JSON custom score and filter queries
// encode to (SDK-RFC 52) and the arguments they reject.

/** The JSON the SDK sends, parsed back. */
function encoded(value: SearchQuery | VectorQuery): unknown {
  return JSON.parse(JSON.stringify(value))
}

const match = SearchQuery.match('hotel')
const matchJson = { match: 'hotel' }

describe('#searchcustomscript', () => {
  it('should encode a custom score query', () => {
    expect(encoded(SearchQuery.customScore(match, 'src'))).toEqual({
      custom_score: { query: matchJson, source: 'src' },
    })
  })

  it('should encode a custom filter query', () => {
    expect(encoded(SearchQuery.customFilter(match, 'src'))).toEqual({
      custom_filter: { query: matchJson, source: 'src' },
    })
  })

  it('should keep custom score and custom filter queries apart', () => {
    // @ts-expect-error a custom filter query is not a custom score query
    const score: CustomScoreSearchQuery = SearchQuery.customFilter(match, 'src')
    expect(score).toBeDefined()
  })

  it('should encode fields and parameters', () => {
    const params = { n: 2.5, nested: { a: [1, 'b'] }, none: null }
    const body = { query: matchJson, source: 'src', fields: ['a', '*'], params }
    expect(
      encoded(
        SearchQuery.customScore(match, 'src')
          .fields('a', '*')
          .parameters(params)
      )
    ).toEqual({ custom_score: body })
    expect(
      encoded(
        SearchQuery.customFilter(match, 'src')
          .fields('a', '*')
          .parameters(params)
      )
    ).toEqual({ custom_filter: body })
  })

  it('should replace fields and parameters, and leave out empty ones', () => {
    const score = SearchQuery.customScore(match, 'src')
    const filter = SearchQuery.customFilter(match, 'src')
    score.fields('a').fields('b').parameters({ x: 1 }).parameters({ y: 2 })
    filter.fields('a').fields('b').parameters({ x: 1 }).parameters({ y: 2 })
    const replaced = {
      query: matchJson,
      source: 'src',
      fields: ['b'],
      params: { y: 2 },
    }
    expect(encoded(score)).toEqual({ custom_score: replaced })
    expect(encoded(filter)).toEqual({ custom_filter: replaced })
    // Optional, omitted if not set.
    score.fields().parameters({})
    filter.fields().parameters({})
    const bare = { query: matchJson, source: 'src' }
    expect(encoded(score)).toEqual({ custom_score: bare })
    expect(encoded(filter)).toEqual({ custom_filter: bare })
  })

  it('should encode wherever another query nests it', () => {
    const custom = SearchQuery.customFilter(match, 'src')
    const json = { custom_filter: { query: matchJson, source: 'src' } }
    expect(encoded(SearchQuery.conjuncts(custom))).toEqual({
      conjuncts: [json],
    })
    expect(encoded(SearchQuery.disjuncts(custom))).toEqual({
      disjuncts: [json],
    })
    expect(
      encoded(
        SearchQuery.boolean()
          .must(SearchQuery.conjuncts(custom))
          .should(SearchQuery.disjuncts(custom))
          .mustNot(SearchQuery.disjuncts(custom))
      )
    ).toEqual({
      must: { conjuncts: [json] },
      should: { disjuncts: [json] },
      must_not: { disjuncts: [json] },
    })
    const prefiltered = encoded(
      new VectorQuery('vec', [0.1]).prefilter(custom)
    ) as { filter: unknown }
    expect(prefiltered.filter).toEqual(json)
    expect(encoded(SearchQuery.customScore(custom, 'outer'))).toEqual({
      custom_score: { query: json, source: 'outer' },
    })
  })

  it('should reject a missing query or source', () => {
    expect(() =>
      // @ts-expect-error undefined is not a SearchQuery
      SearchQuery.customScore(undefined, 'src')
    ).toThrow(InvalidArgumentError)
    expect(() =>
      // @ts-expect-error a plain object is not a SearchQuery
      SearchQuery.customFilter({ match: 'hotel' }, 'src')
    ).toThrow(InvalidArgumentError)
    expect(() =>
      // @ts-expect-error a VectorQuery is not a SearchQuery
      SearchQuery.customScore(new VectorQuery('vec', [0.1]), 'src')
    ).toThrow(InvalidArgumentError)
    expect(() => SearchQuery.customFilter(match, '')).toThrow(
      InvalidArgumentError
    )
    expect(() =>
      // @ts-expect-error undefined is not a string
      SearchQuery.customScore(match, undefined)
    ).toThrow(InvalidArgumentError)
  })

  it('should reject parameters that are not a plain object of JSON values', () => {
    class Params {
      a = 1
    }
    const circular: { [key: string]: any } = {}
    circular.self = { list: [circular] }
    const bad = [
      ...[[1], new Date(0), new Map(), new Params(), null],
      ...[{ m: new Map() }, { a: [undefined] }, { n: NaN }, { f: () => 1 }],
      circular,
    ]
    const shared = { a: 1 }
    for (const query of [
      SearchQuery.customScore(match, 'src'),
      SearchQuery.customFilter(match, 'src'),
    ]) {
      for (const params of bad) {
        // @ts-expect-error null is not an object
        expect(() => query.parameters(params)).toThrow(InvalidArgumentError)
      }
      // The same object twice is not a circular reference.
      expect(() => query.parameters({ x: shared, y: [shared] })).not.toThrow()
    }
  })
})
