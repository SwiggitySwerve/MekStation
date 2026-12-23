/**
 * @spec packages/server/src/services/persistence/cutover/RULES.md (Phase 5: rehearse conversion on copies)
 * @spec openspec/specs/campaign-persistence/spec.md
 */
import {
  decodeStructuredValue,
  encodeStructuredValue,
} from '../browserSnapshotCodec';

function roundTrip(value: unknown): unknown {
  const encoded = encodeStructuredValue(value);
  if (!encoded.ok) throw new Error(encoded.reason);
  return decodeStructuredValue(encoded.encoded);
}

describe('browser snapshot codec', () => {
  it('keeps what JSON would lose: -0, NaN, Infinity, undefined fields, Dates', () => {
    const value = {
      negativeZero: -0,
      notANumber: NaN,
      up: Infinity,
      down: -Infinity,
      missing: undefined,
      at: new Date(Date.UTC(2026, 11, 14, 1, 2, 3, 4)),
      invalidAt: new Date(NaN),
      nested: [1, 'two', null, false, { deep: [undefined] }],
    };
    const back = roundTrip(value) as typeof value;
    expect(Object.is(back.negativeZero, -0)).toBe(true);
    expect(Number.isNaN(back.notANumber)).toBe(true);
    expect(back.up).toBe(Infinity);
    expect(back.down).toBe(-Infinity);
    expect('missing' in back).toBe(true);
    expect(back.missing).toBeUndefined();
    expect(Object.prototype.toString.call(back.at)).toBe('[object Date]');
    expect(back.at.getTime()).toBe(value.at.getTime());
    expect(Number.isNaN(back.invalidAt.getTime())).toBe(true);
    expect(back.nested).toEqual(value.nested);
  });

  it('keeps property order, so a reordered record has a different proof input', () => {
    const a = encodeStructuredValue({ x: 1, y: 2 });
    const b = encodeStructuredValue({ y: 2, x: 1 });
    expect(a.ok && b.ok && a.encoded !== b.encoded).toBe(true);
    expect(Object.keys(roundTrip({ y: 2, x: 1 }) as object)).toEqual([
      'y',
      'x',
    ]);
  });

  it('keeps an own "__proto__" key as data, not as a prototype', () => {
    const value = JSON.parse('{"__proto__": {"polluted": true}, "a": 1}');
    const back = roundTrip(value) as Record<string, unknown>;
    expect(Object.getPrototypeOf(back)).toBe(Object.prototype);
    expect(Object.keys(back)).toEqual(['__proto__', 'a']);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it.each([
    ['Map', new Map([[1, 2]]), 'unsupported Map'],
    ['Set', new Set([1]), 'unsupported Set'],
    ['Uint8Array', new Uint8Array([1]), 'unsupported Uint8Array'],
    ['ArrayBuffer', new ArrayBuffer(2), 'unsupported ArrayBuffer'],
    ['RegExp', /x/g, 'unsupported RegExp'],
    ['class instance', new (class Pilot {})(), 'unsupported Pilot'],
    ['bigint', BigInt(1), 'unsupported bigint'],
  ])(
    'refuses a %s with its path instead of approximating it',
    (_label, bad, reason) => {
      const result = encodeStructuredValue({ ok: 1, inner: { bad } });
      expect(result).toEqual({ ok: false, reason, path: '$.inner.bad' });
    },
  );

  it('refuses sparse arrays and shared references, which would not clone back identically', () => {
    // eslint-disable-next-line no-sparse-arrays
    expect(encodeStructuredValue([1, , 3])).toMatchObject({
      ok: false,
      reason: 'sparse array or array with extra properties',
    });
    const shared = { id: 'u1' };
    expect(encodeStructuredValue({ a: shared, b: shared })).toEqual({
      ok: false,
      reason: 'shared or cyclic reference',
      path: '$.b',
    });
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    expect(encodeStructuredValue(cyclic)).toMatchObject({
      ok: false,
      path: '$.self',
    });
  });
});
