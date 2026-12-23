/**
 * The tools cut the same body and draw the same gun hundreds of times while
 * they fit one mech. Keep those results for the length of one run, up to a
 * fixed size of mesh arrays. Shell lists and the search trees that other tools
 * hang on a kept strip come on top and are not counted. The game never loads
 * this file, so it keeps no mesh alive there.
 *
 * A result is reused only while its input and the result itself still hold
 * the bits they had. Anything written to since is worked out again.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { assembleCustomMount as assembleMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import {
  drawGun,
  seatHardware as drawSeat,
} from '@/components/gameplay/miniatureAssets/seatHardware';
import {
  applySectionCut,
  segmentBodySurfaces as segment,
} from '@/components/gameplay/miniatureHierarchy/bodySegmentation';

type Words = Float32Array | Uint32Array;

/** Bytes of mesh arrays, not of the whole process. */
const LIMIT = 256 * 2 ** 20;
const PRIME = 0x9e3779b1;

/** A short mark that any single changed word changes. */
function checksum({ buffer, byteOffset, length }: Words): number {
  const words = new Int32Array(buffer, byteOffset, length);
  const { imul } = Math;
  // Four lanes side by side, since each step waits for the one before it.
  let a = length,
    b = 1,
    c = 2,
    d = 3,
    i = 0;
  for (; i + 3 < length; i += 4) {
    a = imul(((a << 5) | (a >>> 27)) ^ words[i], PRIME);
    b = imul(((b << 5) | (b >>> 27)) ^ words[i + 1], PRIME);
    c = imul(((c << 5) | (c >>> 27)) ^ words[i + 2], PRIME);
    d = imul(((d << 5) | (d >>> 27)) ^ words[i + 3], PRIME);
  }
  for (; i < length; i++) a = imul(((a << 5) | (a >>> 27)) ^ words[i], PRIME);
  for (const lane of [b, c, d]) a = imul(((a << 5) | (a >>> 27)) ^ lane, PRIME);
  return a;
}

const ids = new WeakMap<object, number>();
let lastId = 0;
function idOf(value: object): number {
  let id = ids.get(value);
  if (id === undefined) ids.set(value, (id = ++lastId));
  return id;
}

/** Names these very surfaces with the bits they hold now. */
export const meshKey = (mesh: readonly IMiniatureSurface[]): string =>
  mesh
    .map((s) =>
      [
        idOf(s),
        checksum(s.positions),
        checksum(s.normals),
        checksum(s.indices),
      ].join(),
    )
    .join(';');

/** Names the painted faces alone, whatever surface objects carry them. */
export const facesKey = (mesh: readonly IMiniatureSurface[]): string =>
  mesh
    .map(({ material, positions, indices }) =>
      [
        material,
        idOf(positions),
        checksum(positions),
        idOf(indices),
        checksum(indices),
      ].join(),
    )
    .join(';');

const isPlain = (value: object) =>
  Array.isArray(value) ||
  [Object.prototype, null].includes(Object.getPrototypeOf(value) as object);

/** Equal text for equal plain values only. JSON alone would join 0 with -0,
 * an absent field with an undefined one, and any two maps. */
export const valueKey = (value: unknown): string =>
  JSON.stringify(value, (_, v: unknown) => {
    if (v === undefined) return '\0undefined';
    if (typeof v === 'function' || (typeof v === 'object' && v && !isPlain(v)))
      throw Error('Only plain values can name a kept result');
    if (typeof v !== 'number' || (v !== 0 && Number.isFinite(v))) return v;
    return Object.is(v, 0) ? 0 : '\0' + (v === 0 ? '-0' : String(v));
  });

/** Every mesh array in a result. Lists of numbers hold none. */
function arraysIn(value: unknown, found = new Set<object>()): Words[] {
  if (!value || typeof value !== 'object' || found.has(value)) return [];
  found.add(value);
  if (value instanceof Float32Array || value instanceof Uint32Array)
    return [value];
  if (Array.isArray(value) && typeof value[0] === 'number') return [];
  return Object.values(value).flatMap((v) => arraysIn(v, found));
}

interface IKept {
  readonly value: unknown;
  readonly arrays: readonly Words[];
  readonly marks: readonly number[];
  readonly bytes: number;
}

/** Results by key. The ones unused for longest leave first. */
export class MeshMemory {
  private readonly kept = new Map<string, IKept>();
  private bytes = 0;

  constructor(private readonly limit = LIMIT) {}

  /** The kept result for the key, or a new one. */
  recall<T>(key: string, make: () => T): T {
    const old = this.kept.get(key);
    if (old) {
      this.kept.delete(key);
      if (old.arrays.every((a, i) => checksum(a) === old.marks[i])) {
        this.kept.set(key, old);
        return old.value as T;
      }
      this.bytes -= old.bytes;
    }
    const value = make();
    const arrays = arraysIn(value);
    const bytes = arrays.reduce((n, a) => n + a.byteLength, 0);
    this.kept.set(key, { value, arrays, marks: arrays.map(checksum), bytes });
    this.bytes += bytes;
    for (const [oldest, { bytes: freed }] of this.kept) {
      if (this.bytes <= this.limit) break;
      this.kept.delete(oldest);
      this.bytes -= freed;
    }
    return value;
  }
}

export const memory = new MeshMemory();

const applyCut: typeof applySectionCut = (surfaces, cut, repair = false) =>
  memory.recall('cut:' + valueKey([cut, repair]) + meshKey(surfaces), () =>
    applySectionCut(surfaces, cut, repair),
  );

/** The app's cutter, with every step kept. */
export const segmentBodySurfaces = (
  ...[surfaces, omitted, cuts, options]: Parameters<typeof segment>
): ReturnType<typeof segment> =>
  segment(surfaces, omitted, cuts, options, applyCut);

/** The app's gun drawing. Seats that differ only in place share it. */
const drawing: typeof drawGun = (gun) =>
  memory.recall('gun:' + valueKey(gun), () => drawGun(gun));

/** The app's seat drawing, kept for each seat, gun, level and size. */
export const seatHardware: typeof drawSeat = (
  ...[seat, styles, level, sizing]
) => {
  const args = [seat, styles, level, sizing] as const;
  const { supports, weapons, ...rest } = memory.recall(
    'seat:' + valueKey(args),
    () => drawSeat(...args, drawing),
  );
  return {
    ...rest,
    supports: [...supports],
    weapons: weapons.map((mesh) => [...mesh]),
  };
};

/** The app's assembler on the two above. */
export const assembleCustomMount = (
  ...[input, resolveHardware = seatHardware]: Parameters<typeof assembleMount>
): ReturnType<typeof assembleMount> =>
  assembleMount(input, resolveHardware, segmentBodySurfaces);
