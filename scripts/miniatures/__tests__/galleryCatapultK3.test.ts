/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { describeWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { stockModel } from '@/components/gameplay/miniatureAssets/catalog';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { ICatapultCandidate } from '../gallery/catapultCarrier';

import { prepareCatapultK3 } from '../gallery/catapultK3';
import { detailComparison } from '../gallery/registration';
import { stripMesh } from '../gallery/stripMesh';
import { shellWitness, witnessedShell } from '../gallery/stripShellGeometry';
import { checkedGalleryUnit } from '../mounts/hardpoints';
import {
  expectDrumOnly,
  HIP_DRUMS,
  expectTorsoShells,
  expectWholeHipTops,
  printedHipTops,
  vertices,
} from './catapult.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const id = 'catapult-cplt-k3';
const art = stockModel(id)!;
/** The mech's tonnage sets every gun's size. */
const { tonnage: TONNAGE } = checkedGalleryUnit(id, C.BIPED);

it('rejects a substituted K3 print or mismatched stock identity', async () => {
  await expect(prepareCatapultK3(art, 'other')).rejects.toThrow(/identity/i);
  for (const level of ['board', 'studio'] as const) {
    const changed = {
      ...art,
      [level]: { ...art[level], sha256: '0'.repeat(64) },
    };
    await expect(prepareCatapultK3(changed, id)).rejects.toThrow(/identity/i);
  }
});

describeWithModels('K3 artist carrier', () => {
  let candidate: ICatapultCandidate;
  beforeAll(async () => {
    candidate = await prepareCatapultK3(art, id);
  }, 90000);

  it('restores the K3 print with level ER PPCs and removes each gun box with its own arm', () => {
    expect(candidate).toMatchObject({
      stockId: id,
      modelId: id,
      approved: false,
    });
    const { studio, board } = candidate.levels;
    const registration = detailComparison(
      studio.table.hardpoints,
      board.table.hardpoints,
    );
    expect(registration).toHaveLength(6);
    expect(registration.filter((c) => c.issue)).toEqual([]);
    for (const detail of LEVELS) {
      const level = candidate.levels[detail];
      const { original, stock, empty, body, pieces, assemble } = level;
      expect(level.stockIssues).toEqual([]);
      expect(level.sectionIssues).toEqual([]);
      expect(stock.placements).toHaveLength(6);
      expect(pieces).toHaveLength(6);
      expect(empty.placements).toEqual([]);
      expect(surfaceDigest(empty.surfaces)).toBe(surfaceDigest(body));
      const print = stripMesh(original, G.Upper);
      const bare = stripMesh(body, G.Upper);
      const hardware = pieces.map((p) => ({
        section: p.seat.section,
        shells: stripMesh(p.surfaces, G.Upper).shells.map(shellWitness),
      }));
      // The artist's gun shells: what the print has and the bare body lacks,
      // apart from the hip tops.
      const tops = printedHipTops(original).map((t) => t.id);
      const detached = print.shells.filter(
        (s) => !tops.includes(s.id) && !witnessedShell(bare, shellWitness(s)),
      );
      expect(detached).toHaveLength(10);
      expectTorsoShells(
        level,
        detail,
        detached.map((shell) => shell.id),
        TONNAGE,
      );
      const headless = vertices(
        stripMesh(assemble([S.HEAD]).surfaces, G.Upper),
      );
      for (const [side, arm, torso, box, other, collars] of [
        [-1, S.LEFT_UPPER_ARM, S.LEFT_TORSO, 7, 9, [2, 4]],
        [1, S.RIGHT_UPPER_ARM, S.RIGHT_TORSO, 9, 7, [1, 3]],
      ] as const) {
        const gun = pieces.find((p) => p.seat.section === arm)!;
        expect(gun.style).toBe('ppc.er.s2');
        const {
          anchor: { rest },
          barrelFit,
        } = gun.seat;
        const muzzle = applyFrame(rest, [0, barrelFit!.front, 0]);
        // K3 has long, level barrels. A K2 pitch or a C1 launcher face
        // would still be a valid frame but miss the printed muzzle.
        expect(rest.forward[2]).toBeCloseTo(0, 4);
        expect(rest.forward[0]).toBeCloseTo(-0.00898, 4);
        expect(barrelFit!.front).toBeCloseTo(12.28, 1);
        expect(barrelFit!.width).toBeCloseTo(5.24, 1);
        expect(barrelFit!.height).toBeCloseTo(3.94, 1);
        expect(muzzle[0]).toBeCloseTo(side < 0 ? -16.65 : 16.28, 1);
        expect(muzzle[1]).toBeCloseTo(side < 0 ? 20.6 : 20.9, 1);
        expect(muzzle[2]).toBeCloseTo(37.36, 1);
        const housing = shellWitness(print.shells[box]);
        const opposite = shellWitness(print.shells[other]);
        expect(witnessedShell(bare, housing)).toBeDefined();
        const armLoss = assemble([arm]);
        const torsoLoss = assemble([torso]);
        expect(armLoss.placements).toHaveLength(5);
        expect(torsoLoss.placements).toHaveLength(3);
        const armMesh = stripMesh(armLoss.surfaces, G.Upper);
        const torsoMesh = stripMesh(torsoLoss.surfaces, G.Upper);
        for (const damaged of [armMesh, torsoMesh]) {
          expect(witnessedShell(damaged, housing)).toBeUndefined();
          expect(witnessedShell(damaged, opposite)).toBeDefined();
          for (const p of hardware) {
            const kept =
              p.section !== arm && (damaged === armMesh || p.section !== torso);
            for (const marker of p.shells)
              expect(!!witnessedShell(damaged, marker)).toBe(kept);
          }
        }
        const armPoints = vertices(armMesh);
        const torsoPoints = vertices(torsoMesh);
        for (const n of collars) {
          const rim = [...vertices(print, print.shells[n].triangles)];
          expect(rim.every((p) => headless.has(p) && armPoints.has(p))).toBe(
            true,
          );
          expect(rim.some((p) => torsoPoints.has(p))).toBe(false);
        }
      }
    }
  }, 90000);

  it('keeps the K3 hip tops whole when a side torso or an arm is lost', () => {
    // Board simplification leaves the right hip top in one more piece.
    // Two right tops stand on a thigh casting and go with it.
    const leaving = { [S.RIGHT_THIGH]: 2 };
    const { studio, board } = candidate.levels;
    expectWholeHipTops(studio, MountLevel.Studio, TONNAGE, 4, leaving);
    expectWholeHipTops(board, MountLevel.Board, TONNAGE, 5, leaving);
  }, 240000);

  it('leaves only the hip drum on the side of a lost K3 leg', () => {
    const { levels } = candidate;
    for (const level of LEVELS)
      expectDrumOnly(levels[level], HIP_DRUMS['catapult-cplt-k3'][level]);
  }, 240000);
});
