/**
 * The Panther's forearm has no barrel cut out to measure, so its PPC takes the
 * length of the artist's print, as `muzzle` data on both forearm seats (source
 * beside `muzzles` in `../mounts/hardpoints.ts`). Without that data the PPC
 * falls back to the much shorter length of the size table.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ModuleStyle } from '@/components/gameplay/miniatureAssets/weapons';
import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { decodeSurfaces } from '@/components/gameplay/miniatureAssets/decode';
import { assetIdentity } from '@/components/gameplay/miniatureAssets/pack';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  transformByFrame,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { weaponModuleStyle } from '@/components/gameplay/miniatureAssets/weaponStyle';
import { invertFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { PREPARED_HARDPOINTS } from '@/components/gameplay/miniatureHierarchy/preparedHardpointRegistry';

import manifest from '../../../public/miniatures/manifest.json';

const PANTHER = 'panther-alley-cat-1';
const PRINTED_PPC = 21.452;
const sizing = { tonnage: 35, chassisId: PANTHER };

const forearmSeat = (id: string): ISeatHardpoint =>
  PREPARED_HARDPOINTS.table(PANTHER)!.hardpoints.find(
    (s) => s.id === id,
  ) as ISeatHardpoint;

const ppcStyle = (equipmentId: string, name: string): ModuleStyle =>
  weaponModuleStyle({ equipmentId, name })!;

/** How far in front of the seat origin the drawn gun ends. */
function muzzleOf(
  seat: ISeatHardpoint,
  style: ModuleStyle,
  level: (typeof LEVELS)[number],
): number {
  const { weapons } = seatHardware(seat, [style], level, sizing);
  const local = invertFrame({ ...seat.anchor.rest, scale: 1 });
  return groupBounds(transformByFrame(weapons[0], local), seat.group).hi[1];
}

const cases = ['right-forearm', 'right-forearm-turned'].flatMap((seat) =>
  (
    [
      ['ppc', 'PPC'],
      ['er-ppc', 'ER PPC'],
    ] as const
  ).flatMap(([id, name]) =>
    LEVELS.map((level) => [seat, name, level, ppcStyle(id, name)] as const),
  ),
);

describe("the Panther's PPC", () => {
  it.each(cases)(
    'on %s draws the %s to the printed length at level %s',
    (id, _name, level, style) => {
      const seat = forearmSeat(id);
      expect(muzzleOf(seat, style, level)).toBeCloseTo(PRINTED_PPC, 2);
      // The check above would notice the table's length in its place.
      const bare = { ...seat, muzzle: undefined };
      expect(muzzleOf(bare, style, level)).toBeLessThan(PRINTED_PPC - 10);
    },
  );
});

/** Extents of the connected shell that reaches furthest forward (+Y) beside
 * the right forearm of the released print. */
function printedShell(surfaces: readonly IMiniatureSurface[]) {
  const parent = new Map<string, string>();
  const root = (key: string): string => {
    let at = key;
    while (parent.get(at) !== at) at = parent.get(at)!;
    parent.set(key, at);
    return at;
  };
  const corners: (readonly [string, readonly number[]])[] = [];
  for (const { positions, indices } of surfaces)
    for (let i = 0; i < indices.length; i += 3) {
      const triangle = [0, 1, 2].map((v) => {
        const at = indices[i + v] * 3;
        const point = [positions[at], positions[at + 1], positions[at + 2]];
        const key = point.map((n) => n.toFixed(2)).join();
        if (!parent.has(key)) parent.set(key, key);
        return [key, point] as const;
      });
      for (const [key] of triangle) parent.set(root(key), root(triangle[0][0]));
      corners.push(...triangle);
    }
  const shells = new Map<string, { lo: number[]; hi: number[] }>();
  for (const [key, point] of corners) {
    const id = root(key);
    const shell = shells.get(id) ?? { lo: [...point], hi: [...point] };
    shells.set(id, shell);
    point.forEach((n, axis) => {
      shell.lo[axis] = Math.min(shell.lo[axis], n);
      shell.hi[axis] = Math.max(shell.hi[axis], n);
    });
  }
  return [...shells.values()]
    .filter(({ lo }) => lo[0] > 6 && lo[2] > 28)
    .sort((a, b) => b.hi[1] - a.hi[1])[0];
}

itWithModels.each(['studio', 'board'] as const)(
  'matches the printed PPC in the released %s model',
  (level) => {
    const asset = manifest.bodies
      .flatMap((body) => body.models)
      .find((model) => model.id === PANTHER)!;
    const file = join('public/miniatures', PANTHER + '.' + level + '.glb');
    const { lo, hi } = printedShell(
      decodeSurfaces(
        new Uint8Array(readFileSync(file)).buffer,
        assetIdentity(asset, level),
      ),
    );
    expect(Math.abs(hi[1] - lo[1] - PRINTED_PPC)).toBeLessThan(0.01);
    // Where the shell starts, as said beside `muzzles`: from the seat as it was
    // measured on the print, and from where it stands now.
    const seat = forearmSeat('right-forearm');
    expect(lo[1] - seat.moved!.from[1]).toBeCloseTo(5.07, 2);
    expect(lo[1] - seat.anchor.rest.origin[1]).toBeCloseTo(6.37, 2);
  },
);
