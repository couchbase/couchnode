'use strict'

const assert = require('assert')
const { SdUtils } = require('../lib/sdutils')

describe('#sdutils', function () {
  it('should handle base properties', function () {
    var res = SdUtils.insertByPath(null, 'foo', 'test')
    assert.deepEqual(res, { foo: 'test' })
  })

  it('should handle nested properties', function () {
    var res = SdUtils.insertByPath(null, 'foo.bar', 'test')
    assert.deepEqual(res, { foo: { bar: 'test' } })
  })

  it('should handle arrays', function () {
    var res = SdUtils.insertByPath(null, 'foo[0]', 'test')
    assert.deepEqual(res, { foo: ['test'] })
  })

  describe('prototype pollution (JSCBC-1513)', function () {
    afterEach(function () {
      delete Object.prototype.polluted
      delete Function.prototype.polluted
    })

    for (const path of [
      '__proto__.polluted',
      'constructor.prototype.polluted',
    ]) {
      it(`should not write ${path} to a prototype`, function () {
        const res = SdUtils.insertByPath({}, path, true)
        assert.strictEqual({}.polluted, undefined, 'Object.prototype')
        assert.ok(!('polluted' in (() => 0)), 'Function.prototype')
        assert.strictEqual(SdUtils.getByPath(res, path), true, 'own path')
      })
    }

    it('should build __proto__ as an own property', function () {
      const res = SdUtils.insertByPath({}, '__proto__.polluted', true)
      assert.strictEqual(Object.getPrototypeOf(res), Object.prototype)
      assert.deepStrictEqual(Object.keys(res), ['__proto__'])
      assert.strictEqual(JSON.stringify(res), '{"__proto__":{"polluted":true}}')
    })

    it('should not read inherited properties', function () {
      assert.strictEqual(SdUtils.getByPath({}, '__proto__'), undefined)
      assert.strictEqual(SdUtils.getByPath({}, 'constructor'), undefined)
      assert.strictEqual(
        SdUtils.getByPath(JSON.parse('{"__proto__":{"a":1}}'), '__proto__.a'),
        1
      )
    })
  })
})
