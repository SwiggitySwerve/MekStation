/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { pairedArmCradle } from '../gallery/armCradle';
import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { readGalleryRoster } from '../gallery/rosters';
import { seatContact } from '../gallery/seats';
import { selectGalleryPrint } from '../gallery/selection';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh } from '../gallery/stripMesh';
import { expectListedGaps, listedVariants } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

itWithModels(
  'closes all three real mouths and declines a shifted board cradle',
  async () => {
    const id = 'shadow-cat-prime';
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs([id]);
    const roster = await readGalleryRoster(id, C.BIPED);
    const print = selectGalleryPrint(
      job,
      recipes,
      new Map([[id, roster]]),
      directory,
    );
    const hashes = [print.studio, print.board].map((l) =>
      surfaceDigest(l.original),
    );
    const preview = pairedArmCradle(print)!;
    for (const [i, level] of [preview.studio, preview.board].entries()) {
      const capped = stripMesh(level.strip.surfaces, G.Upper);
      const before = stripMesh(level.original, G.Upper);
      expect(surfaceDigest(level.original)).toBe(hashes[i]);
      for (const [x, z, cut] of [
        [-16.88, 42.69, 15.66],
        [17.29, 45.06, 5.07],
        [19.2, 40.46, 5.07],
      ]) {
        const hit = frontFace(capped, undefined, x, z, 1);
        expect(capped.materialByTriangle[hit.triangle!]).toBe(M.Frame);
        expect(hit.depth).toBeCloseTo(cut, 1);
        expect(
          frontFace(before, undefined, x, z, 1).depth - hit.depth,
        ).toBeGreaterThan(0.08);
      }
    }
    const moved = print.board.original.map((s) => {
      if (s.group !== G.Upper) return s;
      const positions = s.positions.slice();
      for (let i = 0; i < positions.length; i += 3) {
        if (positions[i] > 14 && positions[i + 1] > 4) positions[i] += 0.4;
      }
      return { ...s, positions };
    });
    const altered = {
      ...print.board,
      original: moved,
      strip: { ...print.board.strip, surfaces: moved },
    };
    expect(pairedArmCradle({ ...print, board: altered })).toBeUndefined();
  },
  90000,
);

itWithModels(
  'replaces both Shadow Cat arm fronts without moving or crediting stock weapons',
  async () => {
    const id = 'shadow-cat-prime';
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs([id]);
    const { record, row } = await prepareBody(job, recipes, directory, false);
    expect(record.modelId).toBe(id);
    expect(record.approved).toBe(false);
    expect(record.review).toContain('strip-paired:0/3');
    for (const [level, result] of Object.entries(record.levels)) {
      const { armOptic, removals, stockPlacements, table, warnings } = result;
      expect(armOptic?.studioTips).toHaveLength(2);
      expect(armOptic?.location).toBe(L.RIGHT_ARM);
      expect(record.review).toContain(
        level + ':source-arm-count:Right Arm:2/1',
      );
      expect(warnings).toContain('strip-unresolved:Right Arm:front:0/1');
      expect(warnings).toContain('strip-unresolved:Right Torso:front:0/1');
      expect(removals).toHaveLength(2);
      for (const r of removals) {
        expect(r.capTriangles).toBeGreaterThan(0);
        expect(r.removedTriangles).toBeGreaterThan(r.capTriangles);
      }
      const left = table.hardpoints.find((s) => s.location === L.LEFT_ARM)!;
      const right = table.hardpoints.find((s) => s.location === L.RIGHT_ARM)!;
      expect(left.section).toBe(S.LEFT_HAND);
      expect(right.section).toBe(S.RIGHT_UPPER_ARM);
      expect(left.barrelFit?.estimated).toBeUndefined();
      expect(right.barrelFit?.estimated).toBe(true);
      expect(
        stockPlacements
          .filter((p) => p.hardpointId === left.id)
          .map((p) => p.style),
      ).toEqual(['laser.er.s2']);
      expect(
        stockPlacements
          .filter((p) => p.hardpointId === right.id)
          .map((p) => p.style),
      ).toEqual(['gauss.s2']);
      expect(
        stockPlacements.find((p) => p.section === S.RIGHT_TORSO)?.style,
      ).toBe('laser.er.s2');
      const [x, y, z] = seatContact(left);
      expect(x).toBeCloseTo(-16.88, 1);
      expect(y).toBeCloseTo(15.66, 1);
      expect(z).toBeCloseTo(42.69, 1);
      const [u, v, w] = seatContact(right);
      expect(u).toBeCloseTo(19.23, 1);
      expect(v).toBeCloseTo(5.07, 1);
      expect(w).toBeCloseTo(40.46, 1);
      expect(right.barrelFit!.width * right.anchor.rest.scale).toBeGreaterThan(
        3.9,
      );
      expect(result.registrationIssues).toEqual([]);
      expect(result.sectionIssues).toEqual([]);
    }
    await expectListedGaps(record);
    expect(row.clear).toBe(row.variants - listedVariants(record).length);
    expect(record.checks.custom).toBe(true);
  },
  90000,
);
