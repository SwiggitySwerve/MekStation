// @spec openspec/changes/show-movement-consequences/specs/tactical-map-interface/spec.md
import {
  MovementType,
  type IHexCoordinate,
  type IMovementRangeHex,
} from '@/types/gameplay';
import { coordToKey, hexDistance } from '@/utils/gameplay/hexMath';

import {
  buildMovementBands,
  resolveMovementBandMode,
  type IMovementBandCell,
} from '../movementBands';

const origin: IHexCoordinate = { q: 0, r: 0 };

function disk(radius: number, center = origin): IHexCoordinate[] {
  const hexes: IHexCoordinate[] = [];
  for (let q = -radius; q <= radius; q++)
    for (let r = -radius; r <= radius; r++) {
      const hex = { q: center.q + q, r: center.r + r };
      if (hexDistance(center, hex) <= radius) hexes.push(hex);
    }
  return hexes;
}

function entry(
  hex: IHexCoordinate,
  movementType: MovementType,
  reachable = true,
  extra: Partial<IMovementRangeHex> = {},
): IMovementRangeHex {
  return { hex, mpCost: 1, reachable, movementType, ...extra };
}

/** Walk to 2, run to 4 from the origin, as the merged run overlay emits. */
function walkRunRange(): IMovementRangeHex[] {
  return disk(4)
    .filter((hex) => hexDistance(origin, hex) > 0)
    .map((hex) =>
      entry(
        hex,
        hexDistance(origin, hex) <= 2 ? MovementType.Walk : MovementType.Run,
      ),
    );
}

const byKey = (cells: readonly IMovementBandCell[]) =>
  new Map(cells.map((cell) => [coordToKey(cell.hex), cell]));
const edgesOf = (
  cells: readonly IMovementBandCell[],
  kind: 'walk' | 'run' | 'evasion',
) =>
  cells.flatMap((cell) =>
    cell.edges
      .filter((edge) => edge.kind === kind)
      .map((edge) => [coordToKey(cell.hex), coordToKey(edge.neighbor)]),
  );

describe('resolveMovementBandMode', () => {
  it('prefers the lowest legal mode across overlapping options and ignores blocked ones', () => {
    expect(
      resolveMovementBandMode(
        entry(origin, MovementType.Run, true, {
          movementModeOptions: [
            { movementType: MovementType.Run, reachable: true, mpCost: 3 },
            { movementType: MovementType.Walk, reachable: true, mpCost: 3 },
          ],
        }),
      ),
    ).toBe('walk');
    expect(
      resolveMovementBandMode(
        entry(origin, MovementType.Walk, false, {
          movementModeOptions: [
            { movementType: MovementType.Walk, reachable: false, mpCost: 9 },
            { movementType: MovementType.Run, reachable: true, mpCost: 5 },
          ],
        }),
      ),
    ).toBe('run');
    expect(resolveMovementBandMode(entry(origin, MovementType.Sprint))).toBe(
      'run',
    );
    expect(resolveMovementBandMode(entry(origin, MovementType.Jump))).toBe(
      'jump',
    );
    expect(
      resolveMovementBandMode(entry(origin, MovementType.Walk, false)),
    ).toBeNull();
  });
});

describe('buildMovementBands', () => {
  it('draws a walk perimeter, an outer run perimeter and evasion thresholds once each', () => {
    const cells = buildMovementBands(walkRunRange(), origin);
    expect(cells).toHaveLength(61);
    const walk = edgesOf(cells, 'walk');
    const run = edgesOf(cells, 'run');
    const evasion = edgesOf(cells, 'evasion');
    // Radius-2 disk perimeter: 6 corners * 3 + 6 sides * 2 outer edges.
    expect(walk).toHaveLength(30);
    expect(
      walk.every(([from]) => byKey(cells).get(from)!.mode === 'walk'),
    ).toBe(true);
    // Radius-4 disk perimeter: 12 * 4 + 6 edges.
    expect(run).toHaveLength(54);
    // Only the 2|3 threshold (+0 -> +1) lies inside the achievable area;
    // 4|5 is clipped away with the unreachable ring.
    expect(evasion).toHaveLength(30);
    for (const kind of ['walk', 'run', 'evasion'] as const) {
      const pairs = edgesOf(cells, kind).map((pair) =>
        [...pair].sort().join('|'),
      );
      expect(new Set(pairs).size).toBe(pairs.length);
    }
    // The origin is part of the walk area and owns no boundary.
    expect(byKey(cells).get('0,0')).toMatchObject({ mode: 'walk', evasion: 0 });
    expect(byKey(cells).get('0,0')!.edges).toEqual([]);
  });

  it('preserves the displayed movement cost for placing marks without inventing an origin chip', () => {
    const tile = entry({ q: 1, r: 0 }, MovementType.Run, true, { mpCost: 12 });
    const band = byKey(buildMovementBands([tile], origin));
    expect(band.get('1,0')?.movement).toBe(tile);
    expect(band.get('0,0')?.movement).toBeUndefined();
  });

  it('takes evasion from the shared TMM brackets by displacement and mode', () => {
    const range = [
      ...walkRunRange(),
      ...[5, 6, 7].map((q) => entry({ q, r: 0 }, MovementType.Run)),
      entry({ q: -5, r: 0 }, MovementType.Jump),
    ];
    const cells = byKey(buildMovementBands(range, origin));
    expect(cells.get('2,0')!.evasion).toBe(0);
    expect(cells.get('3,0')!.evasion).toBe(1);
    expect(cells.get('5,0')!.evasion).toBe(2);
    expect(cells.get('7,0')!.evasion).toBe(3);
    // Jumping adds one to the same displacement bracket.
    expect(cells.get('-5,0')!.evasion).toBe(3);
    expect(
      cells.get('4,0')!.edges.find((edge) => edge.kind === 'evasion'),
    ).toEqual({ neighbor: { q: 5, r: 0 }, kind: 'evasion' });
    expect(
      cells.get('6,0')!.edges.find((edge) => edge.kind === 'evasion'),
    ).toEqual({ neighbor: { q: 7, r: 0 }, kind: 'evasion' });
  });

  it('keeps holes and islands and ignores unreachable entries', () => {
    const hole = { q: 1, r: 0 };
    const island = { q: 6, r: -3 };
    const range = [
      ...disk(2)
        .filter((hex) => coordToKey(hex) !== '0,0')
        .map((hex) =>
          entry(hex, MovementType.Walk, coordToKey(hex) !== coordToKey(hole)),
        ),
      entry(island, MovementType.Walk),
      entry({ q: 9, r: 9 }, MovementType.Run, false),
    ];
    const cells = buildMovementBands(range, origin);
    const map = byKey(cells);
    expect(map.has('1,0')).toBe(false);
    expect(map.has('9,9')).toBe(false);
    expect(
      edgesOf(cells, 'walk').filter(([, to]) => to === '1,0'),
    ).toHaveLength(6);
    expect(map.get(coordToKey(island))!.edges).toHaveLength(6);
    // No run cells exist, so no run perimeter is invented.
    expect(edgesOf(cells, 'run')).toEqual([]);
  });

  it('does not open a hole at the origin whether it is absent or marked blocked', () => {
    const ring = disk(1)
      .filter((hex) => coordToKey(hex) !== '0,0')
      .map((hex) => entry(hex, MovementType.Walk));
    for (const range of [
      ring,
      [...ring, entry(origin, MovementType.Walk, false)],
    ]) {
      const cells = buildMovementBands(range, origin);
      expect(byKey(cells).get('0,0')).toMatchObject({
        mode: 'walk',
        edges: [],
      });
      expect(edgesOf(cells, 'walk')).toHaveLength(18);
    }
    expect(buildMovementBands([], origin)).toEqual([]);
  });

  it('keeps the jump bonus off both sides of a ground displacement line', () => {
    const mixed = walkRunRange().map((move) =>
      ['2,0', '-3,0'].includes(coordToKey(move.hex))
        ? entry(move.hex, MovementType.Jump)
        : move,
    );
    const bands = buildMovementBands(mixed, origin);
    const map = byKey(bands);
    const boundary = edgesOf(bands, 'evasion');
    expect(boundary).toContainEqual(['0,2', '0,3']);
    expect(boundary).not.toContainEqual(['2,0', '3,0']);
    expect(boundary).not.toContainEqual(['-2,0', '-3,0']);
    expect(new Set(boundary.map(([, to]) => map.get(to)?.evasion))).toEqual(
      new Set([1]),
    );
    expect(map.get('-3,0')?.evasion).toBe(2);
  });

  it('leaves jump cells outside the ground perimeters', () => {
    const cells = buildMovementBands(
      [
        entry({ q: 1, r: 0 }, MovementType.Walk),
        entry({ q: 2, r: 0 }, MovementType.Jump),
      ],
      origin,
    );
    const map = byKey(cells);
    expect(map.get('2,0')).toMatchObject({ mode: 'jump', evasion: 1 });
    expect(map.get('2,0')!.edges.some((edge) => edge.kind !== 'evasion')).toBe(
      false,
    );
    expect(
      map
        .get('1,0')!
        .edges.some(
          (edge) => edge.kind === 'walk' && coordToKey(edge.neighbor) === '2,0',
        ),
    ).toBe(true);
  });
});
