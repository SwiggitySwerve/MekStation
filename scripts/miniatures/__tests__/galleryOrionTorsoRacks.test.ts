/**
 * Launchers on the Orion's two printed left torso bays: a small one has a
 * framed face of its table size in the middle of the bay, and a full rack
 * keeps the artist's rows. The seats are the committed fits, so no model
 * file is needed.
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ModuleStyle } from '@/components/gameplay/miniatureAssets/weapons';
import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  MountLevel,
  transformByFrame,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { launcherOpenings } from '@/components/gameplay/miniatureAssets/weapons/layout';
import { CELL_END_RADIUS } from '@/components/gameplay/miniatureAssets/weapons/rackCells';
import {
  gunExtents,
  gunFactors,
} from '@/components/gameplay/miniatureAssets/weaponSize';
import {
  applyFrame,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { MechPartMaterial as M } from '@/components/gameplay/tabletop/mechKitParts';

import { stripMesh } from '../gallery/stripMesh';
import { readPointsFile } from '../mounts/points';
import { readRecords } from '../rackPlates';

const SIZING = { tonnage: 75 };
const [UPPER, LOWER] = ['lt-front', 'lt-front-2'];

const point = (id: string) =>
  readPointsFile('orion-on1-k')!.seats.find((s) => s.id === id);

function bay(id: string, level: MountLevel): ISeatHardpoint {
  const { seat } = readRecords().find(
    (r) => r.chassis === 'Orion' && r.level === level && r.seat.id === id,
  )!;
  return { ...seat, launcherFace: point(id)?.launcherFace };
}

/** The gun in the axes of its seat, in body units, turned by `degrees`. */
function facing(
  gun: readonly IMiniatureSurface[],
  seat: ISeatHardpoint,
  degrees = 0,
) {
  const turn = (degrees * Math.PI) / 180;
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  return transformByFrame(
    gun,
    invertFrame({ ...seat.anchor.rest, scale: 1 }),
  ).map((surface) => {
    const positions = surface.positions.slice();
    for (let i = 0; i < positions.length; i += 3) {
      const [x, z] = [positions[i], positions[i + 2]];
      positions[i] = x * c - z * s;
      positions[i + 2] = x * s + z * c;
    }
    return { ...surface, positions };
  });
}

/** The round dark ends of the drawn tubes, on the mech. */
function tubes(gun: readonly IMiniatureSurface[], seat: ISeatHardpoint) {
  const mesh = stripMesh(
    facing(gun, seat).filter((s) => s.material === M.Frame),
    seat.group,
  );
  return mesh.shells.flatMap(({ lo, hi }) => {
    const [width, height] = [hi[0] - lo[0], hi[2] - lo[2]];
    // The dark core of a frame is a box, and its round screws are tiny.
    if (width < 0.5 || Math.abs(width / height - 1) > 0.001) return [];
    const at = applyFrame({ ...seat.anchor.rest, scale: 1 }, [
      (lo[0] + hi[0]) / 2,
      0,
      (lo[2] + hi[2]) / 2,
    ]);
    return [{ at, mouth: height / CELL_END_RADIUS }];
  });
}
const mean = (values: readonly number[]) =>
  values.reduce((sum, v) => sum + v, 0) / values.length;
const middle = (values: readonly number[]) =>
  (Math.min(...values) + Math.max(...values)) / 2;

describe.each(LEVELS)('left torso bays on %s', (level) => {
  const draw = (seat: ISeatHardpoint, style: ModuleStyle) =>
    seatHardware(seat, [style], level, SIZING);

  it.each([
    ['missile.lrm.s1.r5', 1],
    ['missile.srm.s1.r2', 1],
    ['missile.srm.s1.r4', 2],
    ['missile.srm.s1.r6', 2],
    ['missile.lrm.s2.r10', 3],
  ] as const)(
    'centres %s on the upper plate, in %d level rows',
    (style, rows) => {
      const seat = bay(UPPER, level);
      const found = tubes(draw(seat, style).weapons[0], seat);
      expect(found).toHaveLength(launcherOpenings(style));
      const { mouth } = gunFactors(style, SIZING);
      for (const tube of found) expect(tube.mouth / mouth!).toBeCloseTo(1, 1.7);
      // The middle of the artist's fifteen tubes is the middle of the plate.
      const wells = seat.podFace!.profile!.wells!;
      const plate = applyFrame(seat.anchor.rest, [
        mean(wells.map((w) => w.x)),
        0,
        mean(wells.map((w) => w.z)),
      ]);
      const [x, z] = [0, 2].map((d) => found.map((t) => t.at[d]));
      expect(Math.abs(middle(x) - plate[0])).toBeLessThan(0.1);
      expect(Math.abs(middle(z) - plate[2])).toBeLessThan(0.1);
      // Tubes less than a fifth of a unit apart in height share a row.
      const levels: number[][] = [];
      for (const height of [...z].sort((a, b) => a - b)) {
        const row = levels.at(-1);
        if (row && height - row.at(-1)! <= 0.2) row.push(height);
        else levels.push([height]);
      }
      expect(levels).toHaveLength(rows);
      // Every tube of a row is level, though the shield slopes.
      for (const row of levels)
        expect(row.at(-1)! - row[0]).toBeLessThan(0.002);
    },
  );

  it.each([
    [UPPER, 'missile.srm.s1.r4'],
    [UPPER, 'missile.srm.s1.r6'],
    [LOWER, 'missile.srm.s1.r4'],
    [LOWER, 'streak.srm.s1.r4'],
    [LOWER, 'missile.lrm.s2.r15'],
  ] as const)('gives the rack on %s the table size of %s', (id, style) => {
    const seat = bay(id, level);
    const { weapons, supports } = draw(seat, style);
    const upright = facing(weapons[0], seat, seat.launcherFace?.roll);
    const { lo, hi } = groupBounds(upright, seat.group);
    const table = gunExtents(style, MountLevel.Studio, SIZING);
    expect(Math.abs((hi[0] - lo[0]) / table.width - 1)).toBeLessThan(0.02);
    expect(Math.abs((hi[2] - lo[2]) / table.height - 1)).toBeLessThan(0.02);
    // The bay behind it is closed with the artist's plate.
    expect(supports).toHaveLength(1);
  });

  it.each([
    'missile.lrm.s2.r15',
    'missile.lrm.s3.r20',
    'missile.extended.s2.r15',
    'missile.mrm.s3.r30',
  ] as const)('keeps the full rack of %s as the artist has it', (style) => {
    const seat = bay(UPPER, level);
    const plain = { ...seat, launcherFace: undefined };
    expect(seat.launcherFace).toBeDefined();
    expect(draw(seat, style)).toEqual(draw(plain, style));
  });
});
