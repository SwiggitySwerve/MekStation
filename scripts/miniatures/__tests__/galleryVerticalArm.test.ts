/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { readGalleryJobs } from '../gallery/inputs';
import { pairPrint } from '../gallery/pairedPrint';
import { readGalleryRoster, rosterStatus } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh } from '../gallery/stripMesh';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const arms = [L.LEFT_ARM, L.RIGHT_ARM];

async function pick(id: string) {
  const {
    jobs: [job],
    recipes,
    directory,
  } = readGalleryJobs([id]);
  const roster = await readGalleryRoster(id, C.BIPED);
  return selectGalleryPrint(job, recipes, new Map([[id, roster]]), directory);
}
for (const [id, kind, paired, requested, depth, gap] of [
  ['marauder-mad-3r', 'shell', 5, 5, 5.518, 3.39],
  ['mad-cat-iii-x', 'trim', 6, 10, 7.806, 2.45],
] as const) {
  itWithModels(
    'finds four independent keyed forearm sockets on both ' + id + ' meshes',
    async () => {
      const print = await pick(id);
      expect(print.score).toMatchObject({
        identified: false,
        paired,
        requested,
      });
      for (const { original, strip, paired: roots } of [
        print.studio,
        print.board,
      ]) {
        const artist = stripMesh(original, G.Upper);
        const bare = stripMesh(strip.surfaces, G.Upper);
        expect(strip.warnings.filter((w) => w.includes('Arm'))).toEqual([]);
        for (const side of arms) {
          const local = roots
            .filter((r) => r.location === side)
            .sort((a, b) => b.center[2] - a.center[2]);
          expect(local).toHaveLength(2);
          const [upper, lower] = local;
          const dx = upper.center[0] - lower.center[0],
            dz = upper.center[2] - lower.center[2];
          expect(Math.hypot(dx, dz)).toBeCloseTo(gap, 1);
          expect(dz).toBeGreaterThan((upper.height + lower.height) / 2);
          for (const r of local) {
            expect(r).toMatchObject({ kind, rear: false });
            expect(r.removedTriangles).toBeGreaterThan(0);
            expect(r.capTriangles > 0).toBe(kind === 'trim');
            const [x, y, z] = r.center;
            const axis = r.axis!;
            expect(axis.frame.forward).toEqual([0, 1, 0]);
            expect(axis.frame.up[0]).toBeCloseTo(dx / gap, 1);
            expect(axis.frame.up[1]).toBe(0);
            expect(axis.frame.up[2]).toBeGreaterThan(0.96);
            expect(axis.width).toBeCloseTo(axis.height, 5);
            expect(axis.width).toBeGreaterThan(kind === 'shell' ? 2.4 : 1.9);
            expect(axis.width).toBeLessThan(kind === 'shell' ? 3.2 : 2.2);
            expect(y).toBeCloseTo(depth, 2);
            const contact = applyFrame(axis.frame, [0, -axis.reach, 0]);
            expect(
              Math.hypot(contact[0] - x, contact[1] - y, contact[2] - z),
            ).toBeLessThan(0.1);
            const front = frontFace(bare, undefined, x, z, 1);
            expect(front.depth).toBeCloseTo(depth, 2);
            const before = frontFace(artist, undefined, x, z, 1);
            if (kind === 'shell') {
              expect(before.depth - y).toBeCloseTo(r.reach!, 2);
              expect(axis.frame.origin[1]).toBeCloseTo(before.depth, 0);
            } else {
              expect(before.depth).toBeCloseTo(7.398, 2);
              expect(axis.frame.origin[1]).toBeCloseTo(9.033, 2);
            }
          }
        }
      }
    },
    60000,
  );
}
itWithModels(
  'keeps the original arm pair on a rear-facing or reversed stock row',
  async () => {
    const { studio, board, geometry, stock } = await pick('marauder-mad-3r');
    const input = stock[0].roster;
    const left = input.loadout.filter((m) => m.location === L.LEFT_ARM);
    for (const loadout of [
      input.loadout.map((m) =>
        m.location === L.LEFT_ARM ? { ...m, isRearMounted: true } : m,
      ),
      [
        ...input.loadout.filter((m) => m.location !== L.LEFT_ARM),
        ...left.reverse(),
      ],
    ]) {
      const roster = { ...input, loadout };
      const status = rosterStatus(roster, false);
      const result = pairPrint({
        studio: studio.original,
        board: board.original,
        geometry,
        roster,
        status,
        identified: false,
        variants: [status.weapons],
      });
      for (const level of [result.studio, result.board]) {
        expect(
          level.paired.filter((r) => arms.includes(r.location)),
        ).toHaveLength(0);
        expect(level.strip.warnings).toContain(
          'strip-unresolved:Right Arm:front:0/2',
        );
      }
    }
  },
  60000,
);

itWithModels(
  'refuses both pairs when a single board plug is no longer spherical',
  async () => {
    const { studio, board, geometry, stock } = await pick('marauder-mad-3r');
    const { roster, status } = stock[0];
    let displaced = 0;
    const damaged = board.original.map((s) => {
      if (s.group !== G.Upper || s.material !== M.Weapon) return s;
      const positions = s.positions.slice();
      for (let i = 0; i < positions.length; i += 3) {
        if (
          Math.hypot(positions[i] + 18.53, positions[i + 2] - 29.97) < 0.65 &&
          positions[i + 1] > 3 &&
          positions[i + 1] < 4
        ) {
          positions[i + 1] -= 0.35;
          displaced++;
        }
      }
      return { ...s, positions };
    });
    expect(displaced).toBeGreaterThan(0);
    const result = pairPrint({
      studio: studio.original,
      board: damaged,
      geometry,
      roster,
      status,
      identified: false,
      variants: [status.weapons],
    });
    for (const level of [result.studio, result.board]) {
      expect(
        level.strip.removals.filter((r) => arms.includes(r.location)),
      ).toEqual([]);
      expect(level.strip.warnings).toEqual(
        expect.arrayContaining(
          arms.map((s) => 'strip-unresolved:' + s + ':front:0/2'),
        ),
      );
    }
  },
  60000,
);
