/**
 * Exact, order-preserving codec for values read from browser IndexedDB.
 *
 * Structured clone keeps more than JSON does (-0, NaN, undefined fields,
 * Dates, property order). The codec keeps all of those, so a decoded value
 * clones back to the same bytes, and the encoded string is the content proof
 * input. Anything it cannot reproduce exactly (Blob, Map, typed arrays,
 * shared or cyclic references, sparse arrays, class instances, BigInt) is
 * refused with its path instead of being approximated.
 * @spec openspec/specs/campaign-persistence/spec.md
 */

type Tagged =
  | readonly ['s', string]
  | readonly ['n', number | string]
  | readonly ['b', boolean]
  | readonly ['z']
  | readonly ['u']
  | readonly ['d', number | string]
  | readonly ['a', readonly Tagged[]]
  | readonly ['o', readonly (readonly [string, Tagged])[]];

export type EncodeResult =
  | { readonly ok: true; readonly encoded: string }
  | { readonly ok: false; readonly reason: string; readonly path: string };

class UnsupportedValueError extends Error {
  constructor(
    readonly reason: string,
    readonly path: string,
  ) {
    super(`${reason} at ${path}`);
  }
}

function encodeNumber(value: number): number | string {
  if (Number.isNaN(value)) return 'NaN';
  if (value === Infinity) return 'Infinity';
  if (value === -Infinity) return '-Infinity';
  if (Object.is(value, -0)) return '-0';
  return value;
}

function decodeNumber(value: number | string): number {
  if (typeof value === 'number') return value;
  switch (value) {
    case 'NaN':
      return NaN;
    case 'Infinity':
      return Infinity;
    case '-Infinity':
      return -Infinity;
    case '-0':
      return -0;
    default:
      throw new Error(`Unknown encoded number ${value}`);
  }
}

/**
 * Realm-independent checks: IndexedDB can hand back objects created in
 * another realm (a worker, a test VM), whose prototypes are not this realm's.
 */
function isPlainPrototype(proto: unknown): boolean {
  if (proto === null) return true;
  if (typeof proto !== 'object' || Object.getPrototypeOf(proto) !== null) {
    return false;
  }
  const ctor = (proto as { constructor?: unknown }).constructor;
  return typeof ctor === 'function' && ctor.name === 'Object';
}

function isDate(value: object): value is Date {
  return Object.prototype.toString.call(value) === '[object Date]';
}

function describe(value: object): string {
  const tag = Object.prototype.toString.call(value).slice(8, -1);
  return tag === 'Object' ? (value.constructor?.name ?? 'Object') : tag;
}

function toTagged(value: unknown, path: string, seen: Set<object>): Tagged {
  switch (typeof value) {
    case 'string':
      return ['s', value];
    case 'number':
      return ['n', encodeNumber(value)];
    case 'boolean':
      return ['b', value];
    case 'undefined':
      return ['u'];
    case 'object':
      break;
    default:
      throw new UnsupportedValueError(`unsupported ${typeof value}`, path);
  }
  if (value === null) return ['z'];
  if (seen.has(value)) {
    throw new UnsupportedValueError('shared or cyclic reference', path);
  }
  seen.add(value);
  if (isDate(value)) {
    return ['d', encodeNumber(Date.prototype.getTime.call(value))];
  }
  if (Array.isArray(value)) {
    const keys = Object.keys(value);
    if (keys.length !== value.length) {
      throw new UnsupportedValueError(
        'sparse array or array with extra properties',
        path,
      );
    }
    return ['a', value.map((item, i) => toTagged(item, `${path}[${i}]`, seen))];
  }
  if (!isPlainPrototype(Object.getPrototypeOf(value))) {
    throw new UnsupportedValueError(`unsupported ${describe(value)}`, path);
  }
  return [
    'o',
    Object.keys(value).map((key) => [
      key,
      toTagged((value as Record<string, unknown>)[key], `${path}.${key}`, seen),
    ]),
  ];
}

function fromTagged(tagged: Tagged): unknown {
  switch (tagged[0]) {
    case 's':
    case 'b':
      return tagged[1];
    case 'n':
      return decodeNumber(tagged[1]);
    case 'z':
      return null;
    case 'u':
      return undefined;
    case 'd':
      return new Date(decodeNumber(tagged[1]));
    case 'a':
      return tagged[1].map(fromTagged);
    case 'o': {
      const out: Record<string, unknown> = {};
      for (const [key, item] of tagged[1]) {
        // defineProperty keeps an own "__proto__" key from becoming a prototype.
        Object.defineProperty(out, key, {
          value: fromTagged(item),
          enumerable: true,
          writable: true,
          configurable: true,
        });
      }
      return out;
    }
  }
}

export function encodeStructuredValue(
  value: unknown,
  path = '$',
): EncodeResult {
  try {
    return {
      ok: true,
      encoded: JSON.stringify(toTagged(value, path, new Set())),
    };
  } catch (error) {
    if (error instanceof UnsupportedValueError) {
      return { ok: false, reason: error.reason, path: error.path };
    }
    throw error;
  }
}

export function decodeStructuredValue(encoded: string): unknown {
  return fromTagged(JSON.parse(encoded) as Tagged);
}
